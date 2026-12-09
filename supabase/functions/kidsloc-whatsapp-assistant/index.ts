import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const encoder = new TextEncoder();

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verifySignature(rawBody: string, signature: string | null, appSecret: string) {
  if (!signature?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
  const expected = "sha256=" + [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return constantTimeEqual(expected, signature);
}

function normalizePhone(value: string) {
  return value.replace(/[^0-9]/g, "");
}

function adminPhones() {
  return (Deno.env.get("KIDSLOC_SUPPORT_ADMIN_PHONES") || "")
    .split(",").map(normalizePhone).filter(Boolean);
}

async function sendWhatsApp(admin: any, to: string, body: string) {
  const token = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
  const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  const version = Deno.env.get("WHATSAPP_GRAPH_API_VERSION");
  if (!token || !phoneNumberId || !version) throw new Error("WhatsApp Cloud API não configurada.");

  // Conservative local cap: stop at 800 outbound replies/month, leaving a
  // safety margin below Meta's published monthly free service-message allowance.
  // Failed sends are counted too, which is intentionally conservative.
  const { data: quota, error: quotaError } = await admin.rpc("consume_kidsloc_whatsapp_reply_credit");
  if (quotaError) throw quotaError;
  if (!quota?.allowed) {
    console.warn("WhatsApp outbound safety cap reached; reply suppressed.");
    return false;
  }
  const warning = Number(quota.remaining) <= 80
    ? "\n\nAviso: o limite interno de segurança do WhatsApp está próximo."
    : "";
  body = (body + warning).slice(0, 4000);
  const response = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to,
      type: "text",
      text: { preview_url: false, body: body.slice(0, 4000) },
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Falha ao enviar mensagem WhatsApp (${response.status}): ${detail.slice(0, 500)}`);
  }
  await response.json();
  return true;
}

async function getStatus(admin: any) {
  const { data, error } = await admin.rpc("get_kidsloc_whatsapp_assistant_status");
  if (error) throw error;
  return data as {
    enabled: boolean; monthly_limit: number; used: number; remaining: number;
    usage_month: string; paused_reason: string | null;
    whatsapp_replies_limit: number; whatsapp_replies_used: number; whatsapp_replies_remaining: number;
  };
}

async function setState(admin: any, enabled: boolean, limit: number | null, reason: string | null) {
  const { data, error } = await admin.rpc("set_kidsloc_whatsapp_assistant_state", {
    p_enabled: enabled,
    p_monthly_free_ai_requests: limit,
    p_reason: reason,
  });
  if (error) throw error;
  return data;
}

async function processAdminCommand(admin: any, text: string) {
  const command = text.trim();
  const lower = command.toLocaleLowerCase("pt-BR");

  if (lower === "!ajuda" || lower === "!help") {
    return [
      "Assistente técnico KidsLoc — comandos disponíveis:",
      "!status — consultar o estado e os créditos gratuitos configurados.",
      "!pausar — pausar o processamento de IA.",
      "!retomar — retomar se o motor de IA e a cota gratuita estiverem configurados.",
      "!ultimas — ver as últimas mensagens recebidas de clientes.",
      "!ver +55DDDNUMERO — consultar mensagens recentes desse telefone.",
      "",
      "Mensagens comuns serão encaminhadas ao agente somente quando ele estiver configurado e houver créditos disponíveis.",
    ].join("\n");
  }

  if (lower === "!status") {
    const status = await getStatus(admin);
    return [
      "Status do Assistente KidsLoc",
      `Estado: ${status.enabled ? "ATIVO" : "PAUSADO"}`,
      `Cota mensal configurada: ${status.monthly_limit} solicitações`,
      `Utilizadas: ${status.used}`,
      `Restantes: ${status.remaining}`,
      `Mês de referência: ${status.usage_month}`,
      `Respostas WhatsApp usadas: ${status.whatsapp_replies_used}/${status.whatsapp_replies_limit}`,
      `Respostas WhatsApp restantes no limite interno: ${status.whatsapp_replies_remaining}`,
      status.paused_reason ? `Motivo: ${status.paused_reason}` : "",
      Deno.env.get("KIDSLOC_AI_AGENT_URL") ? "Motor de IA: endpoint configurado" : "Motor de IA: ainda não configurado",
    ].filter(Boolean).join("\n");
  }

  if (lower === "!pausar") {
    await setState(admin, false, null, "Pausado pelo administrador via WhatsApp");
    return "Assistente pausado. Nenhuma nova solicitação será enviada ao motor de IA.";
  }

  if (lower === "!retomar") {
    const agentUrl = Deno.env.get("KIDSLOC_AI_AGENT_URL");
    const agentSecret = Deno.env.get("KIDSLOC_AI_AGENT_SECRET");
    const configuredLimit = Number(Deno.env.get("KIDSLOC_AI_MONTHLY_FREE_REQUESTS") || 0);
    if (!agentUrl || !agentSecret || !Number.isInteger(configuredLimit) || configuredLimit <= 0) {
      return "Não foi possível retomar: o motor de IA ou a cota gratuita mensal ainda não estão configurados. Nenhum serviço pago será ativado automaticamente.";
    }
    const status = await getStatus(admin);
    if (status.usage_month === new Date().toISOString().slice(0, 7) + "-01" && status.used >= configuredLimit) {
      return "A cota gratuita deste mês já foi consumida. O assistente continuará pausado até a renovação da cota ou uma nova configuração autorizada.";
    }
    await setState(admin, true, configuredLimit, null);
    return "Assistente retomado. A trava de créditos está ativa e bloqueará novas chamadas ao atingir a cota configurada.";
  }

  if (lower === "!ultimas") {
    const { data, error } = await admin.from("kidsloc_whatsapp_messages")
      .select("sender_phone,message_text,received_at")
      .eq("sender_is_admin", false).order("received_at", { ascending: false }).limit(10);
    if (error) throw error;
    if (!data?.length) return "Ainda não há mensagens de clientes registradas.";
    return "Últimas mensagens recebidas:\n" + data.map((item: any, index: number) =>
      `${index + 1}. +${item.sender_phone} — ${new Date(item.received_at).toLocaleString("pt-BR")}\n${String(item.message_text || "[mensagem sem texto]").slice(0, 220)}`
    ).join("\n\n");
  }

  const viewMatch = command.match(/^!ver\s+([+\d\s().-]{10,24})$/i);
  if (viewMatch) {
    const target = normalizePhone(viewMatch[1]);
    const { data, error } = await admin.from("kidsloc_whatsapp_messages")
      .select("sender_phone,sender_is_admin,message_text,received_at")
      .eq("sender_phone", target).order("received_at", { ascending: false }).limit(15);
    if (error) throw error;
    if (!data?.length) return `Não encontrei mensagens recentes do número +${target}.`;
    return `Mensagens recentes de +${target}:\n\n` + data.reverse().map((item: any) =>
      `[${new Date(item.received_at).toLocaleString("pt-BR")}] ${item.sender_is_admin ? "ADMIN" : "CLIENTE"}: ${String(item.message_text || "[mensagem sem texto]").slice(0, 500)}`
    ).join("\n\n");
  }

  return null;
}

Deno.serve(async (req) => {
  const verifyToken = Deno.env.get("WHATSAPP_VERIFY_TOKEN");
  const appSecret = Deno.env.get("WHATSAPP_APP_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const configuredPhoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");

  if (req.method === "GET") {
    const url = new URL(req.url);
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token") || "";
    const challenge = url.searchParams.get("hub.challenge") || "";
    if (mode === "subscribe" && verifyToken && constantTimeEqual(token, verifyToken) && challenge) {
      return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    return json({ error: "Verificação do webhook recusada." }, 403);
  }

  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  if (!verifyToken || !appSecret || !supabaseUrl || !serviceRoleKey || !configuredPhoneNumberId) {
    return json({ error: "Configuração segura do webhook incompleta." }, 503);
  }

  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (declaredLength > 1_000_000) return json({ error: "Evento muito grande." }, 413);
  const rawBody = await req.text();
  if (encoder.encode(rawBody).byteLength > 1_000_000) return json({ error: "Evento muito grande." }, 413);
  if (!await verifySignature(rawBody, req.headers.get("x-hub-signature-256"), appSecret)) {
    return json({ error: "Assinatura do webhook inválida." }, 401);
  }

  try {
    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const payload = JSON.parse(rawBody);
    if (payload.object !== "whatsapp_business_account") return json({ received: true });

    const allowedAdmins = adminPhones();
    const messages = (payload.entry || []).flatMap((entry: any) =>
      (entry.changes || []).flatMap((change: any) => {
        const eventPhoneNumberId = String(change.value?.metadata?.phone_number_id || "");
        if (eventPhoneNumberId !== configuredPhoneNumberId) return [];
        if (change.field === "messages") return (change.value?.messages || []).map((message: any) => ({ ...message, is_echo: false }));
        if (change.field === "smb_message_echoes") {
          return (change.value?.message_echoes || []).map((message: any) => ({
            ...message,
            // Store the customer as the conversation key; the business sent this message.
            from: message.to,
            is_echo: true,
          }));
        }
        return [];
      })
    );

    for (const message of messages) {
      const from = normalizePhone(String(message.from || ""));
      const messageId = String(message.id || "");
      if (!from || !messageId) continue;
      const isEcho = message.is_echo === true;
      const isAdmin = isEcho || allowedAdmins.includes(from);
      const messageType = String(message.type || "unknown");
      const messageText = messageType === "text" ? String(message.text?.body || "") : null;

      const { error: insertError } = await admin.from("kidsloc_whatsapp_messages").insert({
        wa_message_id: messageId,
        sender_phone: from,
        sender_is_admin: isAdmin,
        message_type: messageType,
        message_text: messageText,
      });
      if (insertError?.code === "23505") continue;
      if (insertError) throw insertError;

      // Customer messages are archived for authorized support review. The bot
      // deliberately does not auto-reply to customers in this first release.
      if (isEcho || !isAdmin || !messageText) continue;

      const commandReply = await processAdminCommand(admin, messageText);
      if (commandReply) {
        await sendWhatsApp(admin, from, commandReply);
        continue;
      }

      const agentUrl = Deno.env.get("KIDSLOC_AI_AGENT_URL");
      const agentSecret = Deno.env.get("KIDSLOC_AI_AGENT_SECRET");
      if (!agentUrl || !agentSecret) {
        await sendWhatsApp(admin, from, "Recebi seu comando. O canal WhatsApp está conectado, mas o motor de IA ainda não foi configurado. Nenhum crédito foi consumido e nenhuma cobrança foi iniciada. Envie !ajuda para ver os comandos disponíveis.");
        continue;
      }

      const { data: credit, error: creditError } = await admin.rpc("consume_kidsloc_whatsapp_ai_credit");
      if (creditError) throw creditError;
      if (!credit?.allowed) {
        const status = await getStatus(admin);
        await sendWhatsApp(admin, from, [
          "Assistente KidsLoc pausado automaticamente.",
          "A cota gratuita configurada foi esgotada ou está indisponível.",
          `Utilizadas: ${status.used}/${status.monthly_limit} solicitações neste mês.`,
          "Nenhuma nova chamada de IA será realizada até a renovação ou configuração autorizada de uma nova cota.",
        ].join("\n"));
        continue;
      }

      const phoneMatch = messageText.match(/\+?55[\s().-]*\d{2}[\s().-]*\d{4,5}[\s.-]*\d{4}/);
      let customerConversation: Array<{ sender_is_admin: boolean; message_text: string | null; received_at: string }> = [];
      if (phoneMatch) {
        const customerPhone = normalizePhone(phoneMatch[0]);
        if (customerPhone.length === 12 || customerPhone.length === 13) {
          const { data: conversation, error: conversationError } = await admin.from("kidsloc_whatsapp_messages")
            .select("sender_is_admin,message_text,received_at")
            .eq("sender_phone", customerPhone)
            .order("received_at", { ascending: false })
            .limit(30);
          if (conversationError) throw conversationError;
          customerConversation = (conversation || []).reverse();
        }
      }

      const response = await fetch(agentUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${agentSecret}`,
        },
        body: JSON.stringify({
          source: "whatsapp",
          admin_phone: from,
          message: messageText,
          customer_conversation: customerConversation,
          received_at: message.timestamp || null,
        }),
      });
      if (!response.ok) {
        await sendWhatsApp(admin, from, "A solicitação foi registrada, mas o agente técnico não conseguiu processá-la agora. A tentativa foi contabilizada para proteger a cota gratuita. Consulte !status antes de tentar novamente.");
        continue;
      }
      const result = await response.json();
      const answer = typeof result.answer === "string"
        ? result.answer
        : "A solicitação foi processada, mas o agente não retornou uma resposta em texto.";
      const quotaNotice = Number(credit.remaining) === 0
        ? "\n\nA cota gratuita de IA deste mês foi consumida. O assistente foi pausado automaticamente para evitar novas chamadas."
        : "";
      await sendWhatsApp(admin, from, answer + quotaNotice);
    }

    return json({ received: true });
  } catch (error) {
    console.error("kidsloc-whatsapp-assistant:", error);
    return json({ error: "Não foi possível processar o evento recebido." }, 500);
  }
});
