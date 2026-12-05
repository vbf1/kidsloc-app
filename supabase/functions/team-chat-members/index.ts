import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply({ error: "Método não permitido." }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const publishableKeys = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}");
    const secretKeys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const publishableKey = publishableKeys.default || Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !publishableKey || !serviceKey) {
      return reply({ error: "Configuração segura do servidor incompleta." }, 500);
    }

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Sessão não identificada. Entre novamente." }, 401);

    const authClient = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) {
      return reply({ error: "Sua sessão expirou. Entre novamente." }, 401);
    }

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const body = await req.json();
    const companyId = String(body.company_id || "");
    if (!companyId) return reply({ error: "Empresa não identificada." }, 400);

    const { data: caller, error: callerError } = await admin.from("company_members")
      .select("user_id")
      .eq("company_id", companyId)
      .eq("user_id", authData.user.id)
      .maybeSingle();
    if (callerError) throw callerError;
    if (!caller) return reply({ error: "Você não faz parte desta equipe." }, 403);

    const rows = await fetchAllRows<any>(admin.from("company_members")
      .select("user_id, role")
      .eq("company_id", companyId)
      .order("created_at", { ascending: true })
      .order("user_id", { ascending: true }));
    const userIds = [...new Set(rows.map((member) => member.user_id))];
    const profileBatches = Array.from({ length: Math.ceil(userIds.length / 300) }, (_, index) => userIds.slice(index * 300, (index + 1) * 300));
    const profileParts = await Promise.all(profileBatches.map((ids) => admin.from("profiles")
      .select("id,full_name").in("id", ids).order("id")));
    const profileError = profileParts.find((result) => result.error)?.error;
    if (profileError) throw profileError;
    const profileById = new Map(profileParts.flatMap((result) => result.data || []).map((profile) => [profile.id, profile.full_name]));
    const members = rows.map((member) => ({
      user_id: member.user_id,
      role: member.role,
      // Do not expose Auth email addresses or private user metadata to peers.
      name: String(profileById.get(member.user_id) || "").trim() || "Membro da equipe",
    }));

    return reply({ members });
  } catch (error) {
    console.error("team-chat-members:", error);
    return reply({ error: "Não foi possível carregar os participantes da equipe." }, 500);
  }
});
