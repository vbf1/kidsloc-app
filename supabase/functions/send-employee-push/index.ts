import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2";

type PushAdminClient = SupabaseClient<any>;
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

async function fetchAllRows<T>(query: any, pageSize = 500): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await query.range(offset, offset + pageSize - 1);
    if (error) throw error;
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < pageSize) return rows;
  }
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
function base64UrlToBytes(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4);
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

async function getPushConfig(admin: PushAdminClient) {
  const read = async (name: string) => {
    const { data, error } = await admin.rpc("get_brq_push_secret", { p_name: name });
    if (error) throw error;
    return typeof data === "string" ? data : null;
  };
  let [privateKey, publicKey, webhookSecret] = await Promise.all([
    read("brinque_push_vapid_private"),
    read("brinque_push_vapid_public"),
    read("brinque_push_webhook_secret"),
  ]);

  if (!privateKey || !publicKey || !webhookSecret) {
    const pair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    if (!jwk.d || !jwk.x || !jwk.y) throw new Error("Não foi possível gerar as chaves de notificação.");
    const publicBytes = new Uint8Array([
      4,
      ...base64UrlToBytes(jwk.x),
      ...base64UrlToBytes(jwk.y),
    ]);
    const generatedPrivate = jwk.d;
    const generatedPublic = bytesToBase64Url(publicBytes);
    const generatedWebhook = bytesToBase64Url(crypto.getRandomValues(new Uint8Array(32)));
    const { error } = await admin.rpc("initialize_brq_push_secrets", {
      p_vapid_private: generatedPrivate,
      p_vapid_public: generatedPublic,
      p_webhook_secret: generatedWebhook,
    });
    if (error) throw error;
    [privateKey, publicKey, webhookSecret] = await Promise.all([
      read("brinque_push_vapid_private"),
      read("brinque_push_vapid_public"),
      read("brinque_push_webhook_secret"),
    ]);
  }
  if (!privateKey || !publicKey || !webhookSecret) {
    throw new Error("As chaves seguras de notificação não foram inicializadas.");
  }
  return { privateKey, publicKey, webhookSecret };
}

let firebaseAccessTokenCache: { token: string; expiresAt: number } | null = null;

const APP_URL = "https://vbf1.github.io/kidsloc-app/";
const DEFAULT_LOGO_URL = APP_URL + "kidsloc-logo.jpg";
const DEFAULT_BADGE_URL = APP_URL + "kidsloc-notification-badge.svg";

async function getCompanyBranding(admin: PushAdminClient, companyId: string) {
  const { data: company, error } = await admin.from("companies")
    .select("name,contract_logo_url").eq("id", companyId).maybeSingle();
  if (error) throw error;
  const candidate = String(company?.contract_logo_url || "").trim();
  let logoUrl = DEFAULT_LOGO_URL;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:") logoUrl = parsed.href;
  } catch {
    // Use the KidsLoc brand image when no public HTTPS company logo is configured.
  }
  return { name: String(company?.name || "Sua empresa"), logoUrl };
}

function base64UrlEncode(value: Uint8Array | string): string {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function getFirebaseAccessToken(): Promise<{ token: string; projectId: string } | null> {
  const raw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
  if (!raw) return null;
  const account = JSON.parse(raw);
  if (!account.project_id || !account.client_email || !account.private_key) {
    throw new Error("A credencial de serviço do Firebase está incompleta.");
  }
  if (firebaseAccessTokenCache && firebaseAccessTokenCache.expiresAt > Date.now() + 60000) {
    return { token: firebaseAccessTokenCache.token, projectId: account.project_id };
  }
  const tokenUri = account.token_uri || "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = base64UrlEncode(JSON.stringify({
    iss: account.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: tokenUri,
    iat: now,
    exp: now + 3600,
  }));
  const unsigned = header + "." + claim;
  const pem = String(account.private_key).replaceAll("-----BEGIN PRIVATE KEY-----", "").replaceAll("-----END PRIVATE KEY-----", "").replaceAll(String.fromCharCode(10), "").replaceAll(String.fromCharCode(13), "").replaceAll(String.fromCharCode(9), "").replaceAll(" ", "");
  const keyBytes = Uint8Array.from(atob(pem), (character) => character.charCodeAt(0));
  const privateKey = await crypto.subtle.importKey(
    "pkcs8",
    keyBytes,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(unsigned));
  const assertion = unsigned + "." + base64UrlEncode(new Uint8Array(signature));
  const response = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  const tokenData = await response.json();
  if (!response.ok || !tokenData.access_token) {
    throw new Error("Não foi possível autenticar no Firebase para enviar notificações.");
  }
  firebaseAccessTokenCache = {
    token: tokenData.access_token,
    expiresAt: Date.now() + Number(tokenData.expires_in || 3600) * 1000,
  };
  return { token: tokenData.access_token, projectId: account.project_id };
}

async function sendFcmNotifications(
  admin: PushAdminClient,
  companyId: string,
  title: string,
  body: string,
  targetUserId?: string,
  targetUrl = APP_URL,
) {
  let listQuery = admin.from("fcm_device_tokens").select("id,token").eq("company_id", companyId);
  if (targetUserId) listQuery = listQuery.eq("user_id", targetUserId);
  const deviceList = await fetchAllRows<any>(listQuery.order("id", { ascending: true }));
  const service = await getFirebaseAccessToken();
  if (!service) {
    return { sent: 0, total: deviceList?.length || 0, configured: false };
  }
  if (!deviceList?.length) return { sent: 0, total: 0, configured: true };
  const branding = await getCompanyBranding(admin, companyId);
  const results = await Promise.all(deviceList.map(async (device) => {
    try {
      const response = await fetch(
        `https://fcm.googleapis.com/v1/projects/${service.projectId}/messages:send`,
        {
          method: "POST",
          headers: {
            "Authorization": "Bearer " + service.token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: {
              token: device.token,
              notification: { title, body, image: branding.logoUrl },
              data: {
                url: targetUrl,
                tag: "kidsloc-notification",
                company_name: branding.name,
                company_logo: branding.logoUrl,
              },
              android: {
                priority: "HIGH",
                notification: {
                  channel_id: "kidsloc_notifications",
                  icon: "ic_stat_kidsloc",
                  color: "#8054D8",
                  sound: "default",
                  image: branding.logoUrl,
                },
              },
            },
          }),
        },
      );
      if (response.ok) return true;
      const failure = await response.text();
      if (response.status === 404 || failure.includes("UNREGISTERED") || failure.includes("registration-token-not-registered")) {
        await admin.from("fcm_device_tokens").delete().eq("id", device.id);
      }
      console.error("Falha FCM:", response.status, failure.slice(0, 400));
      return false;
    } catch (error) {
      console.error("Erro ao enviar FCM:", error);
      return false;
    }
  }));
  return { sent: results.filter(Boolean).length, total: deviceList.length, configured: true };
}


async function sendWebPushNotifications(
  admin: PushAdminClient,
  companyId: string,
  title: string,
  body: string,
  targetUserId?: string,
  targetUrl = APP_URL,
) {
  let query = admin.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("company_id", companyId);
  if (targetUserId) query = query.eq("user_id", targetUserId);
  const subscriptions = await fetchAllRows<any>(query.order("id", { ascending: true }));
  if (!subscriptions?.length) return { sent: 0, total: 0 };
  const config = await getPushConfig(admin);
  const branding = await getCompanyBranding(admin, companyId);
  webpush.setVapidDetails(APP_URL, config.publicKey, config.privateKey);
  const payload = JSON.stringify({
    title,
    body,
    companyName: branding.name,
    // Notification identity belongs to the KidsLoc app; company branding may
    // still be shown as the expanded image, but never replaces the app icon.
    icon: DEFAULT_LOGO_URL,
    badge: DEFAULT_BADGE_URL,
    image: branding.logoUrl,
    url: targetUrl,
    tag: "kidsloc-notification",
  });
  const results = await Promise.all(subscriptions.map(async (subscription) => {
    try {
      await webpush.sendNotification({
        endpoint: subscription.endpoint,
        keys: { p256dh: subscription.p256dh, auth: subscription.auth },
      }, payload);
      return true;
    } catch (error) {
      const statusCode = Number((error as { statusCode?: number })?.statusCode || 0);
      if (statusCode === 404 || statusCode === 410) {
        await admin.from("push_subscriptions").delete().eq("id", subscription.id);
      }
      console.error("Falha ao enviar Web Push:", statusCode || String(error));
      return false;
    }
  }));
  return { sent: results.filter(Boolean).length, total: subscriptions.length };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Método não permitido." }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const anonKey = publishableKeys.default || Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return reply({ error: "Configuração do servidor incompleta." }, 500);

    const admin = createClient<any>(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json();

    if (body?.action === "diagnostics") {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      if (!token) return reply({ error: "Entre novamente no aplicativo." }, 401);
      const authClient = createClient<any>(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: authData, error: authError } = await authClient.auth.getUser(token);
      if (authError || !authData.user) return reply({ error: "Sua sessão expirou. Entre novamente." }, 401);
      const companyId = String(body.company_id || "");
      if (!companyId) return reply({ error: "Empresa não identificada." }, 400);
      const { data: member, error: memberError } = await admin.from("company_members")
        .select("role").eq("company_id", companyId).eq("user_id", authData.user.id).maybeSingle();
      if (memberError || !member || !["admin"].includes(member.role)) {
        return reply({ error: "Somente proprietário e administradores podem diagnosticar notificações." }, 403);
      }

      const { count: deviceTokens, error: countError } = await admin.from("fcm_device_tokens")
        .select("id", { count: "exact", head: true }).eq("company_id", companyId);
      if (countError) throw countError;

      const rawServiceAccount = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON") || "";
      if (!rawServiceAccount) {
        return reply({
          firebaseConfigured: false,
          firebaseAuthenticated: false,
          projectMatches: false,
          projectId: null,
          deviceTokens: deviceTokens || 0,
          serverError: "FIREBASE_SERVICE_ACCOUNT_JSON não está configurado nos secrets do Supabase.",
        });
      }

      try {
        const service = await getFirebaseAccessToken();
        if (!service) throw new Error("A credencial de serviço do Firebase não foi carregada.");
        const expectedProject = "kidsloc-app";
        const projectMatches = service.projectId === expectedProject;
        return reply({
          firebaseConfigured: true,
          firebaseAuthenticated: true,
          projectMatches,
          projectId: service.projectId,
          deviceTokens: deviceTokens || 0,
          serverError: projectMatches ? null : "A credencial de serviço pertence a outro projeto Firebase.",
        });
      } catch (diagnosticError) {
        console.error("Diagnóstico Firebase:", diagnosticError);
        return reply({
          firebaseConfigured: true,
          firebaseAuthenticated: false,
          projectMatches: false,
          projectId: null,
          deviceTokens: deviceTokens || 0,
          serverError: diagnosticError instanceof Error ? diagnosticError.message : "Não foi possível autenticar no Firebase.",
        });
      }
    }

    if (body?.action === "subscribe" || body?.action === "unsubscribe") {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      if (!token) return reply({ error: "Entre novamente no aplicativo." }, 401);
      const authClient = createClient<any>(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: authData, error: authError } = await authClient.auth.getUser(token);
      if (authError || !authData.user) return reply({ error: "Sua sessão expirou. Entre novamente." }, 401);
      const companyId = String(body.company_id || "");
      if (!companyId) return reply({ error: "Empresa não identificada." }, 400);
      const { data: member, error: memberError } = await admin.from("company_members")
        .select("user_id").eq("company_id", companyId).eq("user_id", authData.user.id).maybeSingle();
      if (memberError || !member) return reply({ error: "Você não pertence a esta empresa." }, 403);

      const endpoint = String(body.subscription?.endpoint || body.endpoint || "");
      if (!endpoint || endpoint.length > 4096) return reply({ error: "Assinatura de notificação inválida." }, 400);
      let parsedEndpoint: URL;
      try { parsedEndpoint = new URL(endpoint); } catch { return reply({ error: "Endereço da assinatura inválido." }, 400); }
      if (parsedEndpoint.protocol !== "https:") return reply({ error: "A assinatura precisa usar HTTPS." }, 400);

      if (body.action === "unsubscribe") {
        const { error } = await admin.from("push_subscriptions").delete()
          .eq("company_id", companyId).eq("user_id", authData.user.id).eq("endpoint", endpoint);
        if (error) throw error;
        return reply({ ok: true, subscribed: false });
      }

      const p256dh = String(body.subscription?.keys?.p256dh || "");
      const auth = String(body.subscription?.keys?.auth || "");
      if (!p256dh || !auth) return reply({ error: "As chaves da assinatura estão incompletas." }, 400);
      const { error } = await admin.from("push_subscriptions").upsert({
        company_id: companyId,
        user_id: authData.user.id,
        endpoint,
        p256dh,
        auth,
        updated_at: new Date().toISOString(),
      }, { onConflict: "endpoint" });
      if (error) throw error;
      return reply({ ok: true, subscribed: true });
    }

    if (body?.action === "public_key") {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      if (!token) return reply({ error: "Entre novamente no aplicativo." }, 401);
      const authClient = createClient<any>(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: authData, error: authError } = await authClient.auth.getUser(token);
      if (authError || !authData.user) return reply({ error: "Sua sessão expirou. Entre novamente." }, 401);

      const companyId = String(body.company_id || "");
      if (!companyId) return reply({ error: "Empresa não identificada." }, 400);
      const { data: member, error: memberError } = await admin.from("company_members")
        .select("role").eq("company_id", companyId).eq("user_id", authData.user.id).maybeSingle();
      if (memberError || !member) {
        return reply({ error: "Você não pertence a esta empresa." }, 403);
      }
      const config = await getPushConfig(admin);
      return reply({ publicKey: config.publicKey });
    }

    if (body?.action === "test") {
      const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      if (!token) return reply({ error: "Entre novamente no aplicativo." }, 401);
      const authClient = createClient<any>(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: authData, error: authError } = await authClient.auth.getUser(token);
      if (authError || !authData.user) return reply({ error: "Sua sessão expirou. Entre novamente." }, 401);
      const companyId = String(body.company_id || "");
      if (!companyId) return reply({ error: "Empresa não identificada." }, 400);
      const { data: member, error: memberError } = await admin.from("company_members")
        .select("role").eq("company_id", companyId).eq("user_id", authData.user.id).maybeSingle();
      if (memberError || !member || !["owner", "admin"].includes(member.role)) {
        return reply({ error: "Somente proprietário e administradores podem testar notificações." }, 403);
      }
      const config = await getPushConfig(admin);
      const branding = await getCompanyBranding(admin, companyId);
      const subscriptions = await fetchAllRows<any>(admin.from("push_subscriptions")
        .select("id,endpoint,p256dh,auth").eq("company_id", companyId).eq("user_id", authData.user.id)
        .order("id", { ascending: true }));
      const fcmResult = await sendFcmNotifications(
        admin, companyId, "Teste • " + branding.name,
        "As notificações de " + branding.name + " estão configuradas neste aparelho.",
        authData.user.id,
      );
      if (!subscriptions?.length && !fcmResult.total) return reply({ sent: 0, error: "Este aparelho ainda não está inscrito." }, 404);
      if (!fcmResult.configured && fcmResult.total) {
        return reply({ sent: 0, error: "O Firebase ainda não foi conectado ao servidor. Configure FIREBASE_SERVICE_ACCOUNT_JSON nos secrets do Supabase." }, 503);
      }
      webpush.setVapidDetails("https://vbf1.github.io/kidsloc-app/", config.publicKey, config.privateKey);
      const payload = JSON.stringify({
        title: "Teste • " + branding.name,
        body: "As notificações de " + branding.name + " estão configuradas neste aparelho.",
        companyName: branding.name,
        icon: DEFAULT_LOGO_URL,
        badge: DEFAULT_BADGE_URL,
        image: branding.logoUrl,
        url: APP_URL,
        tag: "kidsloc-push-test",
      });
      let sent = 0;
      for (const subscription of subscriptions) {
        try {
          await webpush.sendNotification({
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth },
          }, payload);
          sent++;
        } catch (error) {
          const statusCode = Number((error as { statusCode?: number })?.statusCode || 0);
          if (statusCode === 404 || statusCode === 410) {
            await admin.from("push_subscriptions").delete().eq("id", subscription.id);
          }
          console.error("Falha no teste de push:", statusCode || String(error));
        }
      }
      return reply({ sent: sent + fcmResult.sent, webSent: sent, fcmSent: fcmResult.sent, total: subscriptions.length + fcmResult.total, fcmConfigured: fcmResult.configured });
    }

    const suppliedSecret = req.headers.get("x-brinque-webhook-secret") || "";
    const { data: expectedSecret, error: secretError } = await admin.rpc("get_brq_push_secret", {
      p_name: "brinque_push_webhook_secret",
    });
    if (secretError) throw secretError;
    if (!suppliedSecret || !expectedSecret || suppliedSecret !== expectedSecret) {
      return reply({ error: "Webhook não autorizado." }, 401);
    }
    if (body?.action === "customer_activity") {
      const companyId = String(body.company_id || "");
      const recipientIds: string[] = Array.isArray(body.recipient_user_ids)
        ? Array.from(new Set<string>((body.recipient_user_ids as unknown[])
            .map((value: unknown) => String(value))
            .filter((value: string) => /^[0-9a-f-]{36}$/i.test(value))))
        : [];
      const title = String(body.title || "Atividade do cliente").slice(0, 140);
      const message = String(body.message || "Um cliente realizou uma atividade. Abra o KidsLoc para consultar.").slice(0, 500);
      if (!/^[0-9a-f-]{36}$/i.test(companyId) || !recipientIds.length) {
        return reply({ sent: 0, total: 0, ignored: true });
      }
      let sent = 0;
      let total = 0;
      for (const userId of recipientIds) {
        const { data: member, error: memberError } = await admin.from("company_members")
          .select("user_id").eq("company_id", companyId).eq("user_id", userId).maybeSingle();
        if (memberError) throw memberError;
        if (!member?.user_id) continue;
        const [fcm, web] = await Promise.all([
          sendFcmNotifications(admin, companyId, title, message, userId, APP_URL + "app/notifications/"),
          sendWebPushNotifications(admin, companyId, title, message, userId, APP_URL + "app/notifications/"),
        ]);
        sent += fcm.sent + web.sent;
        total += fcm.total + web.total;
      }
      return reply({ sent, total });
    }

    if (body?.action === "customer_message_reminders") {
      // Notify only the employee who scheduled the contact. The push contains no
      // customer name, phone number, address, or message text.
      const nowIso = new Date().toISOString();
      const dueSchedules = await fetchAllRows<any>(admin.from("customer_message_schedules")
        .select("id,company_id,created_by,scheduled_at")
        .eq("status", "pending")
        .is("reminder_attempted_at", null)
        .lte("scheduled_at", nowIso)
        .order("scheduled_at", { ascending: true })
        .limit(200));
      let notified = 0;
      let skipped = 0;
      for (const schedule of dueSchedules) {
        const { data: subscription, error: subscriptionError } = await admin.from("company_subscriptions")
          .select("plan,status,current_period_end,grace_period_ends_at")
          .eq("company_id", schedule.company_id).maybeSingle();
        if (subscriptionError) throw subscriptionError;
        const nowMs = Date.now();
        const periodEnd = subscription?.current_period_end ? new Date(subscription.current_period_end).getTime() : 0;
        const graceEnd = subscription?.grace_period_ends_at ? new Date(subscription.grace_period_ends_at).getTime() : 0;
        const premiumAccess = subscription?.plan === "premium" && (
          (["active", "trialing"].includes(subscription.status) && periodEnd > nowMs) ||
          (subscription.status === "past_due" && graceEnd > nowMs)
        );
        if (!premiumAccess) {
          const { error: skipError } = await admin.from("customer_message_schedules")
            .update({ reminder_attempted_at: nowIso })
            .eq("id", schedule.id).eq("status", "pending")
            .is("reminder_attempted_at", null);
          if (skipError) throw skipError;
          skipped++;
          continue;
        }

        let recipients: string[] = [];
        if (schedule.created_by) {
          const { data: activeCreator, error: creatorError } = await admin.from("company_members")
            .select("user_id").eq("company_id", schedule.company_id)
            .eq("user_id", schedule.created_by).maybeSingle();
          if (creatorError) throw creatorError;
          if (activeCreator?.user_id) recipients = [String(activeCreator.user_id)];
        }
        if (!recipients.length) {
          const admins = await fetchAllRows<any>(admin.from("company_members")
            .select("user_id").eq("company_id", schedule.company_id)
            .in("role", ["owner", "admin"]).order("user_id"));
          recipients = admins.map((member) => String(member.user_id));
        }
        const branding = await getCompanyBranding(admin, schedule.company_id);
        let sentForSchedule = 0;
        for (const userId of recipients) {
          const title = "Contato agendado • " + branding.name;
          const message = "Você tem um retorno de cliente programado. Abra o KidsLoc para consultar a mensagem.";
          const [fcm, web] = await Promise.all([
            sendFcmNotifications(admin, schedule.company_id, title, message, userId),
            sendWebPushNotifications(admin, schedule.company_id, title, message, userId),
          ]);
          sentForSchedule += fcm.sent + web.sent;
        }
        const attemptPayload: { reminder_attempted_at: string; reminder_notified_at?: string } = {
          reminder_attempted_at: nowIso,
        };
        if (sentForSchedule > 0) attemptPayload.reminder_notified_at = nowIso;
        const { error: updateError } = await admin.from("customer_message_schedules")
          .update(attemptPayload)
          .eq("id", schedule.id).eq("status", "pending")
          .is("reminder_attempted_at", null);
        if (updateError) throw updateError;
        if (sentForSchedule > 0) notified += sentForSchedule;
        else skipped++;
      }
      const dueQuoteFollowups = await fetchAllRows<any>(admin.from("quote_followups")
        .select("id,company_id,created_by,follow_up_at")
        .eq("status", "pending")
        .is("reminder_attempted_at", null)
        .lte("follow_up_at", nowIso)
        .order("follow_up_at", { ascending: true })
        .limit(200));
      let quoteNotifications = 0;
      for (const followup of dueQuoteFollowups) {
        const { data: subscription, error: subscriptionError } = await admin.from("company_subscriptions")
          .select("plan,status,current_period_end,grace_period_ends_at")
          .eq("company_id", followup.company_id).maybeSingle();
        if (subscriptionError) throw subscriptionError;
        const periodEnd = subscription?.current_period_end ? new Date(subscription.current_period_end).getTime() : 0;
        const graceEnd = subscription?.grace_period_ends_at ? new Date(subscription.grace_period_ends_at).getTime() : 0;
        const premiumAccess = subscription?.plan === "premium" && (
          (["active", "trialing"].includes(subscription.status) && periodEnd > Date.now()) ||
          (subscription.status === "past_due" && graceEnd > Date.now())
        );
        if (!premiumAccess) {
          const { error: skipError } = await admin.from("quote_followups")
            .update({ reminder_attempted_at: nowIso })
            .eq("id", followup.id).eq("status", "pending")
            .is("reminder_attempted_at", null);
          if (skipError) throw skipError;
          skipped++;
          continue;
        }

        let recipients: string[] = [];
        if (followup.created_by) {
          const { data: activeCreator, error: creatorError } = await admin.from("company_members")
            .select("user_id").eq("company_id", followup.company_id)
            .eq("user_id", followup.created_by).maybeSingle();
          if (creatorError) throw creatorError;
          if (activeCreator?.user_id) recipients = [String(activeCreator.user_id)];
        }
        if (!recipients.length) {
          const admins = await fetchAllRows<any>(admin.from("company_members")
            .select("user_id").eq("company_id", followup.company_id)
            .in("role", ["owner", "admin"]).order("user_id"));
          recipients = admins.map((member) => String(member.user_id));
        }
        const branding = await getCompanyBranding(admin, followup.company_id);
        let sentForFollowup = 0;
        for (const userId of recipients) {
          const title = "Retorno de orçamento • " + branding.name;
          const message = "Você tem um retorno de orçamento agendado. Abra o KidsLoc para consultar a oportunidade.";
          const [fcm, web] = await Promise.all([
            sendFcmNotifications(admin, followup.company_id, title, message, userId),
            sendWebPushNotifications(admin, followup.company_id, title, message, userId),
          ]);
          sentForFollowup += fcm.sent + web.sent;
        }
        const attemptPayload: { reminder_attempted_at: string; reminder_notified_at?: string } = {
          reminder_attempted_at: nowIso,
        };
        if (sentForFollowup > 0) attemptPayload.reminder_notified_at = nowIso;
        const { error: updateError } = await admin.from("quote_followups")
          .update(attemptPayload)
          .eq("id", followup.id).eq("status", "pending")
          .is("reminder_attempted_at", null);
        if (updateError) throw updateError;
        if (sentForFollowup > 0) quoteNotifications += sentForFollowup;
        else skipped++;
      }

      return reply({
        ok: true,
        message_schedules_evaluated: dueSchedules.length,
        message_notifications_sent: notified,
        quote_followups_evaluated: dueQuoteFollowups.length,
        quote_followup_notifications_sent: quoteNotifications,
        skipped,
      });
    }

    if (body?.action === "event_reminders") {
      // Cron is authenticated with the same Vault-backed secret as the existing
      // database webhook. No user session or paid notification provider is used.
      const now = new Date();
      const dateParts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).formatToParts(now);
      const datePart = (type: string) => dateParts.find((part) => part.type === type)?.value || "";
      const today = datePart("year") + "-" + datePart("month") + "-" + datePart("day");
      const timeParts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "America/Sao_Paulo",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(now);
      const timePart = (type: string) => Number(timeParts.find((part) => part.type === type)?.value || 0);
      const currentMinutes = timePart("hour") * 60 + timePart("minute");
      const dateAtUtc = (value: string) => {
        const [year, month, day] = value.split("-").map(Number);
        return Date.UTC(year, month - 1, day);
      };
      const maxDateObject = new Date(dateAtUtc(today) + 30 * 86400000);
      const maxDate = maxDateObject.toISOString().slice(0, 10);

      // Recover a processing reservation left behind by a terminated invocation.
      await admin.from("rental_event_reminder_deliveries")
        .delete().eq("status", "processing")
        .lt("created_at", new Date(Date.now() - 10 * 60 * 1000).toISOString());

      const [globalSettings, overrides, rentals] = await Promise.all([
        fetchAllRows<any>(admin.from("company_event_reminder_settings")
          .select("company_id,enabled,days_before,notifications_per_day").order("company_id")),
        fetchAllRows<any>(admin.from("rental_event_reminder_settings")
          .select("rental_id,company_id,enabled,days_before,notifications_per_day").order("rental_id")),
        fetchAllRows<any>(admin.from("rentals")
          .select("id,company_id,start_date,status,customers!rentals_company_customer_fkey(name)")
          .in("status", ["confirmed", "ongoing"])
          .gte("start_date", today).lte("start_date", maxDate)
          .order("start_date").order("id")),
      ]);

      const rentalIds = rentals.map((rental) => rental.id);
      const companyIds = [...new Set(rentals.map((rental) => rental.company_id))];
      const companyBatches = Array.from({ length: Math.ceil(companyIds.length / 300) }, (_, index) => companyIds.slice(index * 300, (index + 1) * 300));
      const rentalBatches = Array.from({ length: Math.ceil(rentalIds.length / 300) }, (_, index) => rentalIds.slice(index * 300, (index + 1) * 300));
      const [adminMemberParts, responsibleParts] = await Promise.all([
        Promise.all(companyBatches.map((ids) => fetchAllRows<any>(admin.from("company_members")
          .select("company_id,user_id").in("company_id", ids).in("role", ["admin"])
          .order("company_id").order("user_id")))),
        Promise.all(rentalBatches.map((ids) => fetchAllRows<any>(admin.from("rental_responsibles")
          .select("rental_id,user_id").in("rental_id", ids).not("user_id", "is", null)
          .order("rental_id").order("user_id")))),
      ]);
      const adminMembers = adminMemberParts.flat();
      const responsibleRows = responsibleParts.flat();
      const adminsByCompany = new Map<string, Set<string>>();
      for (const member of adminMembers || []) {
        if (!adminsByCompany.has(member.company_id)) adminsByCompany.set(member.company_id, new Set());
        adminsByCompany.get(member.company_id)?.add(member.user_id);
      }
      const responsiblesByRental = new Map<string, Set<string>>();
      for (const responsible of responsibleRows || []) {
        if (!responsiblesByRental.has(responsible.rental_id)) responsiblesByRental.set(responsible.rental_id, new Set());
        responsiblesByRental.get(responsible.rental_id)?.add(responsible.user_id);
      }

      const globalByCompany = new Map((globalSettings || []).map((item) => [item.company_id, item]));
      const overrideByRental = new Map((overrides || []).map((item) => [item.rental_id, item]));
      const slotHoursByFrequency: Record<number, number[]> = {
        1: [9],
        2: [9, 19],
        3: [9, 14, 19],
        4: [9, 12, 16, 19],
      };
      let sent = 0;
      let evaluated = 0;
      let skipped = 0;

      for (const rental of rentals || []) {
        const override = overrideByRental.get(rental.id);
        const global = globalByCompany.get(rental.company_id);
        const reminder = override
          ? (override.enabled ? override : null)
          : (global?.enabled ? global : null);
        if (!reminder) {
          skipped++;
          continue;
        }

        const daysUntilEvent = Math.round((dateAtUtc(rental.start_date) - dateAtUtc(today)) / 86400000);
        if (daysUntilEvent < 1 || daysUntilEvent > Number(reminder.days_before)) continue;
        evaluated++;

        const slots = slotHoursByFrequency[Number(reminder.notifications_per_day)] || [9];
        for (let index = 0; index < slots.length; index++) {
          const slotMinute = slots[index] * 60;
          // Each slot has a one-hour retry window. The delivery ledger ensures
          // only one successful notification per event and slot.
          if (currentMinutes < slotMinute || currentMinutes >= slotMinute + 60) continue;

          const reservation = await admin.from("rental_event_reminder_deliveries")
            .upsert({
              company_id: rental.company_id,
              rental_id: rental.id,
              reminder_date: today,
              slot_index: index + 1,
              status: "processing",
            }, {
              onConflict: "rental_id,reminder_date,slot_index",
              ignoreDuplicates: true,
            })
            .select("id")
            .maybeSingle();
          if (reservation.error) throw reservation.error;
          if (!reservation.data?.id) continue;

          const customerRelation = rental.customers as { name?: string } | { name?: string }[] | null;
          const customerName = String(
            (Array.isArray(customerRelation) ? customerRelation[0]?.name : customerRelation?.name) || "Cliente",
          );
          const dayText = daysUntilEvent === 1 ? "amanhã" : "daqui a " + daysUntilEvent + " dias";
          const branding = await getCompanyBranding(admin, rental.company_id);
          const eventDateText = new Date(rental.start_date + "T12:00:00").toLocaleDateString("pt-BR", {
            timeZone: "America/Sao_Paulo",
          });
          // Send only to company administrators and staff explicitly assigned
          // to this rental, so private event details are never broadcast to all staff.
          const recipients = new Set([
            ...(adminsByCompany.get(rental.company_id) || []),
            ...(responsiblesByRental.get(rental.id) || []),
          ]);
          let sentForEvent = 0;
          for (const userId of recipients) {
            const notificationTitle = "Evento próximo • " + branding.name;
            const notificationBody = "Cliente: " + customerName + " • Locação " + dayText + " (" + eventDateText + "). Toque para ver horário e endereço.";
            const [fcmResult, webResult] = await Promise.all([
              sendFcmNotifications(admin, rental.company_id, notificationTitle, notificationBody, userId),
              sendWebPushNotifications(admin, rental.company_id, notificationTitle, notificationBody, userId),
            ]);
            sentForEvent += fcmResult.sent + webResult.sent;
          }

          if (sentForEvent > 0) {
            const { error: deliveryError } = await admin.from("rental_event_reminder_deliveries")
              .update({
                status: "sent",
                device_count: sentForEvent,
                sent_at: new Date().toISOString(),
              })
              .eq("id", reservation.data.id);
            if (deliveryError) throw deliveryError;
            sent += sentForEvent;
          } else {
            // Keep the slot eligible for retry if Firebase or the device is unavailable.
            await admin.from("rental_event_reminder_deliveries")
              .delete().eq("id", reservation.data.id);
          }
        }
      }

      return reply({ ok: true, date: today, evaluated, sent, skipped });
    }

    if (body?.action === "preparation_reminders") {
      const suppliedSecret = req.headers.get("x-brinque-webhook-secret") || "";
      const { data: expectedSecret, error: secretError } = await admin.rpc("get_brq_push_secret", { p_name: "brinque_push_webhook_secret" });
      if (secretError) throw secretError;
      if (!expectedSecret || suppliedSecret !== expectedSecret) return reply({ error: "Não autorizado." }, 401);

      const now = new Date();
      const dateParts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
      const datePart = (type: string) => dateParts.find((part) => part.type === type)?.value || "";
      const today = datePart("year") + "-" + datePart("month") + "-" + datePart("day");
      const timeParts = new Intl.DateTimeFormat("en-GB", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
      const timePart = (type: string) => Number(timeParts.find((part) => part.type === type)?.value || 0);
      const currentMinutes = timePart("hour") * 60 + timePart("minute");
      const dateAtUtc = (value: string) => { const [year, month, day] = value.split("-").map(Number); return Date.UTC(year, month - 1, day); };
      const maxDate = new Date(dateAtUtc(today) + 30 * 86400000).toISOString().slice(0, 10);

      await admin.from("rental_preparation_reminder_deliveries").delete().eq("status", "processing")
        .lt("created_at", new Date(Date.now() - 10 * 60 * 1000).toISOString());
      const [rentals, preparationItems] = await Promise.all([
        fetchAllRows<any>(admin.from("rentals").select("id,company_id,start_date,status")
          .in("status", ["pending", "confirmed", "ongoing"]).gte("start_date", today).lte("start_date", maxDate)
          .order("start_date").order("id")),
        fetchAllRows<any>(admin.from("rental_preparation_items")
          .select("id,company_id,rental_id,item_name,quantity,unit,days_before,notifications_per_day")
          .eq("status", "pending").order("rental_id").order("id")),
      ]);
      const rentalById = new Map((rentals || []).map((rental) => [rental.id, rental]));
      const companyIds = [...new Set((rentals || []).map((rental) => rental.company_id))];
      const companyBatches = Array.from({ length: Math.ceil(companyIds.length / 300) }, (_, index) => companyIds.slice(index * 300, (index + 1) * 300));
      const adminParts = await Promise.all(companyBatches.map((ids) => fetchAllRows<any>(
        admin.from("company_members").select("company_id,user_id").in("company_id", ids).eq("role", "admin").order("company_id").order("user_id"),
      )));
      const adminsByCompany = new Map<string, Set<string>>();
      for (const member of adminParts.flat()) {
        if (!adminsByCompany.has(member.company_id)) adminsByCompany.set(member.company_id, new Set());
        adminsByCompany.get(member.company_id)?.add(member.user_id);
      }
      const slotsByFrequency: Record<number, number[]> = { 1: [9], 2: [9, 19], 3: [9, 14, 19], 4: [9, 12, 16, 19] };
      let evaluated = 0;
      let sent = 0;
      let skipped = 0;
      for (const item of preparationItems || []) {
        const rental = rentalById.get(item.rental_id);
        if (!rental || rental.company_id !== item.company_id) continue;
        const daysUntilEvent = Math.round((dateAtUtc(rental.start_date) - dateAtUtc(today)) / 86400000);
        if (daysUntilEvent < 1 || daysUntilEvent > Number(item.days_before)) continue;
        evaluated++;
        const slots = slotsByFrequency[Number(item.notifications_per_day)] || [9];
        for (let index = 0; index < slots.length; index++) {
          const slotMinute = slots[index] * 60;
          if (currentMinutes < slotMinute || currentMinutes >= slotMinute + 60) continue;
          const reservation = await admin.from("rental_preparation_reminder_deliveries").upsert({
            company_id: item.company_id, rental_id: item.rental_id, item_id: item.id,
            reminder_date: today, slot_index: index + 1, status: "processing",
          }, { onConflict: "item_id,reminder_date,slot_index", ignoreDuplicates: true }).select("id").maybeSingle();
          if (reservation.error) throw reservation.error;
          if (!reservation.data?.id) continue;
          const recipients = adminsByCompany.get(item.company_id) || new Set<string>();
          const branding = await getCompanyBranding(admin, item.company_id);
          const dayText = daysUntilEvent === 1 ? "amanhã" : "daqui a " + daysUntilEvent + " dias";
          const title = "Compra ou providência • " + branding.name;
          const message = "Evento " + dayText + ": " + String(item.quantity) + " " + item.unit + " de " + item.item_name + ". Confira a lista no KidsLoc.";
          let sentForItem = 0;
          for (const userId of recipients) {
            const [fcm, web] = await Promise.all([
              sendFcmNotifications(admin, item.company_id, title, message, userId, APP_URL + "app/preparation/"),
              sendWebPushNotifications(admin, item.company_id, title, message, userId, APP_URL + "app/preparation/"),
            ]);
            sentForItem += fcm.sent + web.sent;
          }
          if (sentForItem > 0) {
            const { error: deliveryError } = await admin.from("rental_preparation_reminder_deliveries")
              .update({ status: "sent", device_count: sentForItem, sent_at: new Date().toISOString() })
              .eq("id", reservation.data.id);
            if (deliveryError) throw deliveryError;
            sent += sentForItem;
          } else {
            await admin.from("rental_preparation_reminder_deliveries").delete().eq("id", reservation.data.id);
            skipped++;
          }
        }
      }
      return reply({ ok: true, date: today, evaluated, sent, skipped });
    }

    const config = await getPushConfig(admin);

    const record = body?.record;
    if (body?.type !== "INSERT" || body?.table !== "company_members" ||
        body?.schema !== "public" || !record?.company_id || !record?.role) {
      return reply({ received: true, ignored: true });
    }
    if (!["staff", "admin"].includes(record.role)) return reply({ received: true, ignored: true });

    const subscriptions = await fetchAllRows<any>(admin.from("push_subscriptions")
      .select("id,endpoint,p256dh,auth").eq("company_id", record.company_id)
      .order("id", { ascending: true }));
    const branding = await getCompanyBranding(admin, record.company_id);
    const title = "Equipe • " + branding.name;
    const bodyText = "Um novo colaborador foi adicionado à equipe de " + branding.name + ".";
    const fcmResult = await sendFcmNotifications(admin, record.company_id, title, bodyText);
    if (!subscriptions?.length && !fcmResult.total) return reply({ sent: 0, message: "Nenhum aparelho inscrito." });
    webpush.setVapidDetails("https://vbf1.github.io/kidsloc-app/", config.publicKey, config.privateKey);
    const notification = JSON.stringify({
      title,
      body: bodyText,
      companyName: branding.name,
      icon: DEFAULT_LOGO_URL,
        badge: DEFAULT_BADGE_URL,
      image: branding.logoUrl,
      url: APP_URL,
      tag: "kidsloc-new-team-member",
    });

    const results = await Promise.all((subscriptions || []).map(async (subscription) => {
      try {
        await webpush.sendNotification({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        }, notification);
        return { ok: true };
      } catch (error) {
        const statusCode = Number((error as { statusCode?: number })?.statusCode || 0);
        if (statusCode === 404 || statusCode === 410) {
          await admin.from("push_subscriptions").delete().eq("id", subscription.id);
        }
        console.error("Falha ao enviar push:", statusCode || String(error));
        return { ok: false };
      }
    }));
    const webSent = results.filter((result) => result.ok).length;
    return reply({ sent: webSent + fcmResult.sent, webSent, fcmSent: fcmResult.sent, total: results.length + fcmResult.total, fcmConfigured: fcmResult.configured });
  } catch (error) {
    console.error("send-employee-push:", error);
    return reply({ error: error instanceof Error ? error.message : "Falha no envio da notificação." }, 500);
  }
});