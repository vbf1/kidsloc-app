import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

// Backward-compatible endpoint. Invitation and membership logic lives in manage-employees.
Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método não permitido.' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const authorization = req.headers.get('Authorization');
  if (!url || !anonKey || !authorization) return json({ error: 'Configuração ou autenticação ausente.' }, 401);

  let input: { companyId?: string; email?: string; role?: string };
  try { input = await req.json(); } catch { return json({ error: 'Corpo da requisição inválido.' }, 400); }
  const companyId = String(input.companyId || '');
  const email = String(input.email || '').trim().toLowerCase();
  const role = input.role ?? 'staff';
  if (!companyId || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || !['admin', 'staff'].includes(role)) {
    return json({ error: 'Informe empresa, e-mail válido e cargo permitido.' }, 400);
  }

  const response = await fetch(`${url}/functions/v1/manage-employees`, {
    method: 'POST',
    headers: {
      Authorization: authorization,
      apikey: anonKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action: 'invite',
      company_id: companyId,
      email,
      role,
      name: email.split('@')[0],
    }),
  });

  let payload: Record<string, unknown>;
  try { payload = await response.json(); } catch { return json({ error: 'Não foi possível processar a resposta do serviço de equipe.' }, 502); }
  if (!response.ok || payload.error) return json({ error: payload.error || 'Não foi possível concluir o convite.' }, response.status);
  const invited = payload.invited === true;
  return json({
    ok: true,
    invited,
    message: invited ? 'Convite enviado.' : 'Usuário vinculado à empresa.',
  });
});
