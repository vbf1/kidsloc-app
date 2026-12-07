import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store, max-age=0" },
});
const safeString = (value: unknown, max = 500) =>
  typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "";
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function consumeRateLimit(admin: any, bucket: string, limit: number, windowSeconds = 60) {
  const { data, error } = await admin.rpc("consume_edge_rate_limit", {
    p_bucket: bucket, p_limit: limit, p_window_seconds: windowSeconds,
  });
  if (error) {
    console.error("Rate limit backend unavailable:", error.message);
    return false;
  }
  return data === true;
}

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function notifyPortalAccess(
  admin: any,
  input: { companyId: string; rentalId: string; rentalNumber: number; customerName: string },
) {
  try {
    const [admins, assigned] = await Promise.all([
      admin.from("company_members").select("user_id")
        .eq("company_id", input.companyId).in("role", ["owner", "admin"]),
      admin.from("rental_responsibles").select("user_id")
        .eq("company_id", input.companyId).eq("rental_id", input.rentalId),
    ]);
    if (admins.error || assigned.error) throw admins.error || assigned.error;
    const recipients = [...new Set([
      ...(admins.data ?? []).map((row: any) => String(row.user_id)),
      ...(assigned.data ?? []).map((row: any) => String(row.user_id)),
    ])].filter((id) => /^[0-9a-f-]{36}$/i.test(id));
    if (!recipients.length) return;

    // Avoid repeated alerts when the customer refreshes the portal several
    // times in one day; the visit is still served normally.
    const dayKey = new Date().toISOString().slice(0, 10);
    const rows = recipients.map((userId) => ({
      company_id: input.companyId,
      user_id: userId,
      rental_id: input.rentalId,
      contract_id: null,
      event_type: "customer_portal_accessed",
      title: "Área do cliente acessada",
      body: "O cliente " + input.customerName.slice(0, 100) + " acessou o portal da locação #" + input.rentalNumber + ".",
      dedupe_key: "portal-access:" + input.rentalId + ":" + dayKey,
    }));
    const { data: inserted, error: insertError } = await admin.from("company_notifications")
      .upsert(rows, { onConflict: "company_id,user_id,dedupe_key", ignoreDuplicates: true })
      .select("user_id");
    if (insertError) throw insertError;
    const newlyNotified = [...new Set((inserted ?? []).map((row: any) => String(row.user_id)))];
    if (!newlyNotified.length) return;

    const { data: webhookSecret, error: secretError } = await admin.rpc("get_brq_push_secret", {
      p_name: "brinque_push_webhook_secret",
    });
    if (secretError || !webhookSecret) return;
    const baseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!baseUrl || !serviceKey) return;
    const response = await fetch(baseUrl + "/functions/v1/send-employee-push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": serviceKey,
        "Authorization": "Bearer " + serviceKey,
        "x-brinque-webhook-secret": webhookSecret,
      },
      body: JSON.stringify({
        action: "customer_activity",
        company_id: input.companyId,
        recipient_user_ids: newlyNotified,
        title: "Área do cliente acessada",
        message: "Um cliente acessou o portal da locação #" + input.rentalNumber + ". Abra o KidsLoc para consultar.",
      }),
    });
    if (!response.ok) console.error("Falha no envio do push de acesso ao portal:", response.status);
  } catch (error) {
    console.error("Falha ao registrar acesso ao portal do cliente:", error);
  }
}

function validStoragePath(path: unknown, prefix: string): path is string {
  return typeof path === "string" && path.startsWith(prefix) &&
    !path.includes("..") && !path.includes("\\") && path.length <= 700;
}
function money(value: unknown) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Serviço indisponível." }, 500);

  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const body = await req.json();
    const action = safeString(body.action, 20);
    // If the trusted ingress IP header is absent, keep token/user limits
    // active without throttling every visitor through one shared bucket.
    const clientIp = req.headers.get("cf-connecting-ip");
    const rateAction = action === "view" ? "view" : "manage";
    if (clientIp) {
      const ipHash = await sha256(clientIp);
      const ipAllowed = await consumeRateLimit(admin, "portal:" + rateAction + ":ip:" + ipHash, action === "view" ? 45 : 12);
      if (!ipAllowed) return json({ error: "Muitas solicitações. Aguarde um minuto e tente novamente." }, 429);
    }

    if (action === "revoke") {
      const authorization = req.headers.get("authorization") ?? "";
      const accessToken = authorization.replace(/^Bearer\s+/i, "");
      if (!accessToken || accessToken === authorization) {
        return json({ error: "Faça login novamente para desativar o link." }, 401);
      }
      const { data: authData, error: authError } = await admin.auth.getUser(accessToken);
      if (authError || !authData.user) return json({ error: "Sua sessão expirou. Entre novamente." }, 401);
      const userAllowed = await consumeRateLimit(admin, "portal:user:" + authData.user.id, 10);
      if (!userAllowed) return json({ error: "Muitas operações nesta conta. Aguarde um minuto e tente novamente." }, 429);

      const rentalId = safeString(body.rental_id, 80);
      if (!/^[0-9a-f-]{36}$/i.test(rentalId)) return json({ error: "Locação inválida." }, 400);
      const { data: rental, error: rentalError } = await admin.from("rentals")
        .select("id,company_id").eq("id", rentalId).maybeSingle();
      if (rentalError || !rental) return json({ error: "Locação não encontrada." }, 404);
      const { data: membership, error: membershipError } = await admin.from("company_members")
        .select("role").eq("company_id", rental.company_id).eq("user_id", authData.user.id).maybeSingle();
      if (membershipError || !membership || !["owner", "admin"].includes(membership.role)) {
        return json({ error: "Somente o proprietário ou administrador da empresa pode desativar o link." }, 403);
      }
      const { error: revokeError } = await admin.from("rental_customer_portal_tokens")
        .update({ revoked_at: new Date().toISOString() })
        .eq("company_id", rental.company_id).eq("rental_id", rental.id).is("revoked_at", null);
      if (revokeError) return json({ error: "Não foi possível desativar o link. Tente novamente." }, 500);
      return json({ revoked: true });
    }

    if (action === "create") {
      const authorization = req.headers.get("authorization") ?? "";
      const accessToken = authorization.replace(/^Bearer\s+/i, "");
      if (!accessToken || accessToken === authorization) {
        return json({ error: "Faça login novamente para gerar o link." }, 401);
      }
      const { data: authData, error: authError } = await admin.auth.getUser(accessToken);
      if (authError || !authData.user) return json({ error: "Sua sessão expirou. Entre novamente." }, 401);
      const userAllowed = await consumeRateLimit(admin, "portal:user:" + authData.user.id, 10);
      if (!userAllowed) return json({ error: "Muitas operações nesta conta. Aguarde um minuto e tente novamente." }, 429);

      const rentalId = safeString(body.rental_id, 80);
      if (!/^[0-9a-f-]{36}$/i.test(rentalId)) return json({ error: "Locação inválida." }, 400);

      const { data: rental, error: rentalError } = await admin.from("rentals")
        .select("id,company_id").eq("id", rentalId).maybeSingle();
      if (rentalError || !rental) return json({ error: "Locação não encontrada." }, 404);

      const { data: membership, error: membershipError } = await admin.from("company_members")
        .select("role").eq("company_id", rental.company_id).eq("user_id", authData.user.id).maybeSingle();
      if (membershipError || !membership || !["owner", "admin"].includes(membership.role)) {
        return json({ error: "Somente o proprietário ou administrador pode gerar o link do portal." }, 403);
      }

      // Premium access is always checked server-side. Manual Pix activation is
      // performed by the platform owner through the audited admin RPC.
      const { data: subscription, error: subscriptionError } = await admin
        .from("company_subscriptions")
        .select("plan,status,current_period_end,grace_period_ends_at")
        .eq("company_id", rental.company_id)
        .maybeSingle();
      const periodEnd = subscription?.current_period_end;
      const gracePeriodEnd = subscription?.grace_period_ends_at;
      const periodValid = typeof periodEnd === "string" &&
        new Date(periodEnd).getTime() > Date.now();
      const gracePeriodValid = subscription?.status === "past_due" &&
        typeof gracePeriodEnd === "string" &&
        new Date(gracePeriodEnd).getTime() > Date.now();
      const entitled = subscription?.plan === "premium" &&
        ((["active", "trialing"].includes(subscription.status) && periodValid) || gracePeriodValid);
      if (subscriptionError || !entitled) {
        return json({ error: "O Portal do Cliente é um recurso do KidsLoc Premium. Solicite a ativação ao administrador da plataforma após a confirmação do Pix." }, 402);
      }

      const token = randomToken();
      const tokenHash = await sha256(token);
      const expiresAt = new Date(Date.now() + 180 * 24 * 60 * 60 * 1000).toISOString();

      const { error: rotationError } = await admin.rpc("rotate_rental_customer_portal_token", {
        p_company_id: rental.company_id,
        p_rental_id: rental.id,
        p_token_hash: tokenHash,
        p_expires_at: expiresAt,
        p_created_by: authData.user.id,
      });
      if (rotationError) {
        console.error("Falha ao rotacionar link do portal:", rotationError.message);
        return json({ error: "Não foi possível gerar o link do portal. Tente novamente." }, 500);
      }

      return json({ token, expires_at: expiresAt });
    }

    if (action !== "view") return json({ error: "Ação inválida." }, 400);
    const token = safeString(body.token, 200);
    if (token.length !== 64 || !/^[0-9a-f]{64}$/i.test(token)) {
      return json({ error: "Este link é inválido ou está incompleto." }, 400);
    }
    const tokenHash = await sha256(token);
    const tokenAllowed = await consumeRateLimit(admin, "portal:token:" + tokenHash, 20);
    if (!tokenAllowed) return json({ error: "Muitas consultas neste link. Aguarde um minuto e tente novamente." }, 429);
    const { data: access, error: accessError } = await admin.from("rental_customer_portal_tokens")
      .select("company_id,rental_id,expires_at")
      .eq("token_hash", tokenHash).is("revoked_at", null).gt("expires_at", new Date().toISOString())
      .maybeSingle();
    if (accessError || !access) return json({ error: "Este link expirou ou foi desativado. Solicite um novo link à empresa." }, 404);

    // Revalidate the company entitlement on every public portal view. A link
    // generated during an active Premium period must stop working when the
    // subscription expires or is manually deactivated.
    const { data: currentSubscription, error: currentSubscriptionError } = await admin
      .from("company_subscriptions")
      .select("plan,status,current_period_end,grace_period_ends_at")
      .eq("company_id", access.company_id)
      .maybeSingle();
    const currentPeriodValid = typeof currentSubscription?.current_period_end === "string" &&
      new Date(currentSubscription.current_period_end).getTime() > Date.now();
    const currentGracePeriodValid = currentSubscription?.status === "past_due" &&
      typeof currentSubscription.grace_period_ends_at === "string" &&
      new Date(currentSubscription.grace_period_ends_at).getTime() > Date.now();
    const currentPremiumAccess = currentSubscription?.plan === "premium" &&
      ((["active", "trialing"].includes(currentSubscription.status) && currentPeriodValid) ||
        currentGracePeriodValid);
    if (currentSubscriptionError || !currentPremiumAccess) {
      return json({ error: "O acesso ao Portal do Cliente foi suspenso porque o Premium desta empresa não está ativo. Entre em contato com a empresa." }, 402);
    }

    const { data: rental, error: rentalError } = await admin.from("rentals")
      .select("id,company_id,customer_id,rental_number,start_date,end_date,start_time,end_time,status,delivery_method,delivery_address,delivery_fee,discount,total_amount,deposit_amount,deposit_percentage")
      .eq("id", access.rental_id).eq("company_id", access.company_id).maybeSingle();
    if (rentalError || !rental) return json({ error: "Esta locação não está mais disponível." }, 404);

    const [companyResult, customerResult, itemResult, companySettingsResult, contractResult] = await Promise.all([
      admin.from("companies").select("name,contract_settings,contract_logo_url").eq("id", access.company_id).maybeSingle(),
      rental.customer_id
        ? admin.from("customers").select("name").eq("id", rental.customer_id).eq("company_id", access.company_id).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      admin.from("rental_items").select("id,product_id,quantity,unit_price,subtotal")
        .eq("rental_id", rental.id).eq("company_id", access.company_id).order("id"),
      admin.from("company_settings").select("default_deposit_percentage").eq("company_id", access.company_id).maybeSingle(),
      admin.from("rental_contracts").select("id,contract_number,status,original_pdf_path,signed_pdf_path")
        .eq("company_id", access.company_id).eq("rental_id", rental.id).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (companyResult.error || !companyResult.data || itemResult.error) {
      return json({ error: "Não foi possível carregar os dados desta locação." }, 500);
    }
    const company = companyResult.data;
    const items = itemResult.data ?? [];
    const productIds = [...new Set(items.map((item) => item.product_id))];
    const { data: products, error: productsError } = productIds.length
      ? await admin.from("products").select("id,name,description,image_path")
          .eq("company_id", access.company_id).in("id", productIds)
      : { data: [], error: null };
    if (productsError) return json({ error: "Não foi possível carregar os itens da locação." }, 500);

    const productById = new Map((products ?? []).map((product) => [product.id, product]));
    const portalItems = await Promise.all(items.map(async (item) => {
      const product = productById.get(item.product_id);
      let imageUrl: string | null = null;
      const imagePath = product?.image_path;
      if (validStoragePath(imagePath, access.company_id + "/")) {
        const { data } = await admin.storage.from("product-images").createSignedUrl(imagePath, 3600);
        imageUrl = data?.signedUrl ?? null;
      }
      return {
        name: safeString(product?.name, 180) || "Item contratado",
        description: safeString(product?.description, 500),
        quantity: Number(item.quantity),
        subtotal: money(item.subtotal),
        image_url: imageUrl,
      };
    }));

    const { data: transaction, error: transactionError } = await admin.from("financial_transactions")
      .select("id,amount,status").eq("company_id", access.company_id).eq("rental_id", rental.id)
      .eq("transaction_type", "income").eq("category", "locacao").order("created_at").limit(1).maybeSingle();
    if (transactionError) return json({ error: "Não foi possível carregar os pagamentos desta locação." }, 500);
    let paidTotal = 0;
    let paymentRows: Array<{ amount: unknown; payment_method: string | null; paid_at: string | null; reversed_at: string | null }> = [];
    if (transaction?.id) {
      const { data: payments, error: paymentsError } = await admin.from("payments")
        .select("amount,payment_method,paid_at,reversed_at")
        .eq("company_id", access.company_id).eq("transaction_id", transaction.id).order("paid_at");
      if (paymentsError) return json({ error: "Não foi possível carregar os pagamentos desta locação." }, 500);
      paymentRows = (payments ?? []).filter((payment) => !payment.reversed_at);
      paidTotal = paymentRows.reduce((sum, payment) => sum + money(payment.amount), 0);
      if (paidTotal === 0 && transaction.status === "paid" && (payments ?? []).length === 0) {
        paidTotal = money(transaction.amount);
      }
    } else {
      const { data: payments, error: paymentsError } = await admin.from("payments")
        .select("amount,payment_method,paid_at,reversed_at")
        .eq("company_id", access.company_id).eq("rental_id", rental.id).is("transaction_id", null)
        .order("paid_at");
      if (paymentsError) return json({ error: "Não foi possível carregar os pagamentos desta locação." }, 500);
      paymentRows = (payments ?? []).filter((payment) => !payment.reversed_at);
      paidTotal = paymentRows.reduce((sum, payment) => sum + money(payment.amount), 0);
    }

    const total = money(rental.total_amount);
    const configuredDeposit = rental.deposit_percentage === null
      ? total * money(companySettingsResult.data?.default_deposit_percentage ?? 30) / 100
      : money(rental.deposit_amount);
    const depositTarget = Math.min(total, configuredDeposit);
    const receivedTotal = Math.min(total, paidTotal);
    const settings = (company.contract_settings ?? {}) as Record<string, unknown>;
    const safeBrandColor = (value: unknown, fallback: string) =>
      typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
    const portalBranding = {
      primary_color: safeBrandColor(settings.portal_primary_color, "#6840bd"),
      accent_color: safeBrandColor(settings.portal_accent_color, "#9b79e8"),
      welcome_message: safeString(settings.portal_welcome_message, 160) ||
        "Aqui você pode consultar os detalhes da sua locação, conferir os brinquedos contratados e acompanhar os valores.",
    };
    const rawLogo = safeString(company.contract_logo_url, 1000);
    let logoUrl: string | null = rawLogo.startsWith("https://") ? rawLogo : null;
    const logoPath = settings.logo_path;
    if (!logoUrl && validStoragePath(logoPath, access.company_id + "/")) {
      const { data: logoFile } = await admin.storage.from("company-branding")
        .createSignedUrl(logoPath, 3600);
      logoUrl = logoFile?.signedUrl ?? null;
    }

    let contract: { number: number; status: string; pdf_url: string | null } | null = null;
    const contractRow = contractResult.data;
    if (contractRow) {
      const path = contractRow.status === "signed"
        ? contractRow.signed_pdf_path
        : contractRow.original_pdf_path;
      let pdfUrl: string | null = null;
      if (path && validStoragePath(path, access.company_id + "/" + contractRow.id + "/")) {
        const { data } = await admin.storage.from("rental-contracts").createSignedUrl(path, 3600);
        pdfUrl = data?.signedUrl ?? null;
      }
      contract = { number: Number(contractRow.contract_number), status: safeString(contractRow.status, 30), pdf_url: pdfUrl };
    }

    await notifyPortalAccess(admin, {
      companyId: access.company_id,
      rentalId: rental.id,
      rentalNumber: Number(rental.rental_number),
      customerName: safeString(customerResult.data?.name, 100) || "Cliente",
    });

    return json({
      company: {
        name: safeString(company.name, 180) || "Empresa",
        phone: safeString(settings.phone, 40),
        logo_url: logoUrl,
        primary_color: portalBranding.primary_color,
        accent_color: portalBranding.accent_color,
        welcome_message: portalBranding.welcome_message,
      },
      customer: { name: safeString(customerResult.data?.name, 180) || "Cliente" },
      rental: {
        number: Number(rental.rental_number),
        start_date: rental.start_date,
        end_date: rental.end_date,
        start_time: rental.start_time,
        end_time: rental.end_time,
        status: safeString(rental.status, 30),
        delivery_method: rental.delivery_method,
        delivery_address: safeString(rental.delivery_address, 500),
        delivery_fee: money(rental.delivery_fee),
        discount: money(rental.discount),
        total: total,
        deposit_target: depositTarget,
        deposit_paid: Math.min(depositTarget, receivedTotal),
        paid: receivedTotal,
        balance: Math.max(0, total - receivedTotal),
      },
      items: portalItems,
      payments: paymentRows.map((payment) => ({
        amount: money(payment.amount),
        payment_method: safeString(payment.payment_method, 60),
        paid_at: payment.paid_at,
      })),
      contract,
      link_expires_at: access.expires_at,
    });
  } catch (error) {
    console.error("Falha no portal público da locação:", error instanceof Error ? error.message : "erro desconhecido");
    return json({ error: "Não foi possível abrir o portal desta locação. Tente novamente mais tarde." }, 500);
  }
});
