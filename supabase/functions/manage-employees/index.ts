import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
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
    const anonKey = publishableKeys.default || Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = secretKeys.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return reply({ error: "Configuração segura do servidor incompleta. Verifique as chaves do Supabase." }, 500);

    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return reply({ error: "Sessão não identificada. Entre novamente." }, 401);
    const authClient = createClient(url, anonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Sua sessão expirou. Entre novamente." }, 401);

    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json();
    const action = String(body.action || "");
    const companyId = String(body.company_id || "");
    if (!companyId && action !== "list_users") return reply({ error: "Empresa não identificada." }, 400);

    const { data: isPlatformOwner, error: ownerCheckError } = await authClient.rpc("is_platform_owner");
    if (ownerCheckError) throw ownerCheckError;
    let callerRole: string | null = isPlatformOwner ? "platform_owner" : null;
    if (!isPlatformOwner) {
      const { data: caller, error: callerError } = await admin.from("company_members")
        .select("role").eq("company_id", companyId).eq("user_id", authData.user.id).maybeSingle();
      if (callerError) throw callerError;
      callerRole = caller?.role || null;
    }
    if (!callerRole || !["platform_owner", "admin"].includes(callerRole)) {
      return reply({ error: "Você não tem permissão para gerenciar funcionários." }, 403);
    }

    if (action === "list_users") {
      let membershipQuery = admin.from("company_members")
        .select("user_id,role,company_id,created_at");
      if (!isPlatformOwner) membershipQuery = membershipQuery.eq("company_id", companyId);
      const memberships = await fetchAllRows<any>(membershipQuery.order("company_id").order("user_id"));

      const authUsers: Array<any> = [];
      for (let page = 1; ; page += 1) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        const batch = data.users || [];
        authUsers.push(...batch);
        if (batch.length < 1000) break;
      }
      const users = isPlatformOwner
        ? authUsers
        : authUsers.filter(user => memberships.some(member => member.user_id === user.id));
      const userIds = users.map(user => user.id);
      const companyIds = [...new Set(memberships.map(member => member.company_id))];
      const userBatches = Array.from({ length: Math.ceil(userIds.length / 300) }, (_, index) => userIds.slice(index * 300, (index + 1) * 300));
      const companyBatches = Array.from({ length: Math.ceil(companyIds.length / 300) }, (_, index) => companyIds.slice(index * 300, (index + 1) * 300));
      const [profileParts, companyParts] = await Promise.all([
        Promise.all(userBatches.map(ids => ids.length
          ? admin.from("profiles").select("id,full_name,phone").in("id", ids).order("id")
          : Promise.resolve({ data: [], error: null }))),
        Promise.all(companyBatches.map(ids => ids.length
          ? admin.from("companies").select("id,name").in("id", ids).order("id")
          : Promise.resolve({ data: [], error: null }))),
      ]);
      const profileError = profileParts.find(result => result.error)?.error;
      const companyError = companyParts.find(result => result.error)?.error;
      if (profileError) throw profileError;
      if (companyError) throw companyError;
      const profileById = new Map(profileParts.flatMap(result => result.data || []).map(profile => [profile.id, profile]));
      const companyById = new Map(companyParts.flatMap(result => result.data || []).map(company => [company.id, company.name]));
      return reply({ users: users.map(user => {
        const userMemberships = (memberships || []).filter(member => member.user_id === user.id);
        const selectedMembership = userMemberships.find(member => member.company_id === companyId);
        const profile = profileById.get(user.id);
        const isCurrentPlatformOwner = isPlatformOwner && user.id === authData.user.id;
        return {
          id: user.id,
          name: profile?.full_name || user.user_metadata?.full_name || "",
          email: user.email || "",
          phone: profile?.phone || user.phone || "",
          role: isCurrentPlatformOwner ? "platform_owner" : selectedMembership?.role || "none",
          company: isCurrentPlatformOwner
            ? "Proprietário global"
            : userMemberships.map(member => companyById.get(member.company_id) || "Empresa").join(", "),
          registered_at: user.created_at,
          last_sign_in_at: user.last_sign_in_at || null,
          email_confirmed_at: user.email_confirmed_at || null,
          phone_confirmed_at: user.phone_confirmed_at || null,
          memberships: userMemberships.map(member => ({
            company: companyById.get(member.company_id) || "Empresa",
            role: member.role,
          })),
        };
      }) });
    }

    if (action === "list") {
      const members = await fetchAllRows<any>(admin.from("company_members")
        .select("id,user_id,role,created_at").eq("company_id", companyId)
        .order("created_at", { ascending: true }).order("id", { ascending: true }));
      const rows: Array<any> = [];
      for (let offset = 0; offset < members.length; offset += 50) {
        const batch = members.slice(offset, offset + 50);
        const batchRows = await Promise.all(batch.map(async (member) => {
          const [userResult, profileResult] = await Promise.all([
            admin.auth.admin.getUserById(member.user_id),
            admin.from("profiles").select("full_name,phone").eq("id", member.user_id).maybeSingle(),
          ]);
          if (userResult.error) throw userResult.error;
          if (profileResult.error) throw profileResult.error;
          return {
            id: member.id, user_id: member.user_id, role: member.role, created_at: member.created_at,
            email: userResult.data.user?.email || "",
            full_name: profileResult.data?.full_name || userResult.data.user?.user_metadata?.full_name || "",
          };
        }));
        rows.push(...batchRows);
      }
      return reply({ members: rows });
    }

    if (action === "invite") {
      const email = String(body.email || "").trim().toLowerCase();
      const role = String(body.role || "staff");
      const name = String(body.name || email.split("@")[0] || "Funcionário").trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply({ error: "Informe um e-mail válido." }, 400);
      if (name.length < 1 || name.length > 100) return reply({ error: "Informe um nome entre 2 e 100 caracteres." }, 400);
      if (!["staff", "admin"].includes(role)) return reply({ error: "Perfil solicitado inválido." }, 400);
      if (role !== "staff" && callerRole !== "platform_owner") return reply({ error: "Somente o proprietário da plataforma pode cadastrar administradores." }, 403);
      if (authData.user.email?.trim().toLowerCase() === email) return reply({ error: "Você não pode convidar sua própria conta." }, 409);

      // Reuse one invitation flow for both existing and new Auth accounts.
      // Existing users are linked to the company; new users receive an email invitation.
      let targetUser: { id: string } | null = null;
      for (let page = 1; page <= 100; page += 1) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        const match = (data.users || []).find((user) => user.email?.trim().toLowerCase() === email);
        if (match) { targetUser = { id: match.id }; break; }
        if ((data.users || []).length < 1000) break;
      }

      let invited = false;
      if (!targetUser) {
        const [{ data: company, error: companyError }, { data: inviterProfile }] = await Promise.all([
          admin.from("companies").select("name").eq("id", companyId).maybeSingle(),
          admin.from("profiles").select("full_name").eq("id", authData.user.id).maybeSingle(),
        ]);
        if (companyError) throw companyError;
        const companyName = String(company?.name || "Sua empresa").trim();
        const inviterName = String(
          inviterProfile?.full_name ||
          authData.user.user_metadata?.full_name ||
          authData.user.email ||
          "Equipe da empresa"
        ).trim();
        const roleLabel = role === "admin" ? "Administrador" : "Funcionário";
        const { data, error } = await admin.auth.admin.inviteUserByEmail(email, {
          data: {
            full_name: name,
            company_name: companyName,
            invited_by_name: inviterName,
            invited_by_email: authData.user.email || "",
            invited_role: roleLabel,
            app_name: "KidsLoc App",
          },
          redirectTo: "https://vbf1.github.io/kidsloc-app/",
        });
        if (error) {
          const lower = error.message.toLowerCase();
          let message = "Falha no envio do convite: " + error.message;
          if (lower.includes("already") || lower.includes("registered")) {
            message = "Este e-mail já possui uma conta no Supabase. Atualize a página e tente novamente.";
          } else if (lower.includes("rate limit") || lower.includes("too many")) {
            message = "O Supabase limitou o envio de e-mails. Aguarde alguns minutos e tente novamente.";
          } else if (lower.includes("smtp") || lower.includes("email provider") || lower.includes("email rate")) {
            message = "O serviço de e-mail do Supabase recusou o convite. Verifique a configuração SMTP e os limites de envio em Authentication > SMTP Settings.";
          }
          console.error("manage-employees inviteUserByEmail:", error);
          return reply({ error: message }, 400);
        }
        if (!data.user) return reply({ error: "O convite não retornou um usuário válido." }, 500);
        targetUser = { id: data.user.id };
        invited = true;
        const { error: profileError } = await admin.from("profiles").upsert({
          id: data.user.id, full_name: name, updated_at: new Date().toISOString(),
        }, { onConflict: "id" });
        if (profileError) return reply({ error: "Convite enviado, mas não foi possível salvar o perfil. Verifique a equipe antes de reenviar." }, 500);
      }

      if (targetUser.id === authData.user.id) return reply({ error: "Você não pode convidar sua própria conta." }, 409);
      const { error: memberError } = await authClient.rpc("invite_company_member", {
        p_company_id: companyId,
        p_user_id: targetUser.id,
        p_role: role,
      });
      if (memberError) {
        console.error("manage-employees invite_company_member:", memberError);
        if (memberError.code === "23505") return reply({ error: "Este e-mail já está vinculado à equipe desta empresa." }, 409);
        const status = memberError.code === "42501" ? 403 : 400;
        return reply({ error: memberError.message || "Não foi possível vincular o usuário à empresa." }, status);
      }
      if (role === "staff") {
        const { error: permissionsError } = await admin.from("company_member_permissions").upsert({
          company_id: companyId,
          user_id: targetUser.id,
          permissions: {},
          updated_by: authData.user.id,
          updated_at: new Date().toISOString(),
        }, { onConflict: "company_id,user_id" });
        if (permissionsError) {
          console.error("manage-employees default permissions:", permissionsError);
          return reply({ error: "Funcionário vinculado, mas não foi possível inicializar as permissões. O acesso permanecerá bloqueado até a configuração ser concluída." }, 500);
        }
      }
      return reply({
        invited,
        message: invited ? "Convite enviado com sucesso." : "Usuário vinculado à empresa.",
      });
    }

    if (action === "change_role") {
      const targetId = String(body.user_id || "");
      const newRole = String(body.role || "");
      if (!targetId || !["staff", "admin"].includes(newRole)) return reply({ error: "Dados de alteração inválidos." }, 400);
      const { error: updateError } = await authClient.rpc("manage_company_member", {
        p_company_id: companyId,
        p_user_id: targetId,
        p_action: "change_role",
        p_role: newRole,
      });
      if (updateError) {
        const status = updateError.code === "42501" ? 403 : updateError.code === "P0002" ? 404 : 400;
        return reply({ error: updateError.message }, status);
      }
      return reply({ message: "Permissão atualizada." });
    }

    if (action === "remove") {
      const targetId = String(body.user_id || "");
      if (!targetId) return reply({ error: "Funcionário não identificado." }, 400);
      const { error: deleteError } = await authClient.rpc("manage_company_member", {
        p_company_id: companyId,
        p_user_id: targetId,
        p_action: "remove",
        p_role: null,
      });
      if (deleteError) {
        const status = deleteError.code === "42501" ? 403 : deleteError.code === "P0002" ? 404 : 400;
        return reply({ error: deleteError.message }, status);
      }
      return reply({ message: "Acesso removido desta empresa." });
    }
    return reply({ error: "Ação não reconhecida." }, 400);
  } catch (error) {
    console.error("manage-employees:", error);
    const detail = error instanceof Error ? error.message : String(error);
    return reply({ error: "Falha ao processar a solicitação: " + detail });
  }
});
