'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import { SelectField } from '@/components/ui/select-field';
import { AppShell } from '@/components/app-shell';
import { WorkspaceModal } from '@/components/workspace-modal';
import { getWorkspaceSessionCache } from '@/lib/workspace-session-cache';
import { getModuleData, setModuleData } from '@/lib/module-data-cache';

type Role = 'admin' | 'staff';
type Company = { id: string; name: string; role: Role };
type Member = { id: string; user_id: string; role: Role; created_at: string; name: string; email: string; phone: string | null };
type PermissionAction = 'view' | 'create' | 'update' | 'delete';
type PermissionModule = 'customers' | 'inventory' | 'rentals' | 'quotes' | 'finance' | 'maintenance';
type MemberPermissions = Record<PermissionModule, Record<PermissionAction, boolean>>;
const permissionModules: { key: PermissionModule; label: string }[] = [
  { key: 'customers', label: 'Clientes' }, { key: 'inventory', label: 'Estoque e brinquedos' },
  { key: 'rentals', label: 'Locações e agenda' }, { key: 'quotes', label: 'Orçamentos e documentos' },
  { key: 'finance', label: 'Financeiro' }, { key: 'maintenance', label: 'Manutenção' },
];
const permissionActions: { key: PermissionAction; label: string }[] = [
  { key: 'view', label: 'Visualizar' }, { key: 'create', label: 'Cadastrar' },
  { key: 'update', label: 'Editar' }, { key: 'delete', label: 'Excluir' },
];
const defaultMemberPermissions = (): MemberPermissions => Object.fromEntries(
  permissionModules.map(({ key }) => [key, key === 'finance' ? { view: false, create: false, update: false, delete: false } : { view: true, create: true, update: true, delete: true }]),
) as MemberPermissions;

const roleLabels: Record<Role, string> = {
  admin: 'Administrador', staff: 'Funcionário',
};

export default function TeamManagement() {
  const cachedWorkspace = getWorkspaceSessionCache();
  const cacheScope = cachedWorkspace ? `${cachedWorkspace.userId}:${cachedWorkspace.companyId}` : '';
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || '';
  const [sessionReady, setSessionReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [userEmail, setUserEmail] = useState('');
  const [companies, setCompanies] = useState<Company[]>(() => getModuleData<Company[]>('team', 'companies', cacheScope, []));
  const [companyId, setCompanyId] = useState(cachedWorkspace?.companyId ?? '');
  const [members, setMembers] = useState<Member[]>(() => getModuleData<Member[]>('team', 'members', cacheScope, []));
  const [memberSearch, setMemberSearch] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [memberToRemove, setMemberToRemove] = useState<Member | null>(null);
  const [premiumAccess, setPremiumAccess] = useState(false);
  const [permissionRows, setPermissionRows] = useState<Record<string, MemberPermissions>>({});
  const [permissionMember, setPermissionMember] = useState<Member | null>(null);
  const [editingPermissions, setEditingPermissions] = useState<MemberPermissions>(defaultMemberPermissions());
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const activeCompany = useMemo(() => companies.find((company) => company.id === companyId) ?? null, [companies, companyId]);
  const canManage = activeCompany?.role === 'admin';
  const normalizedMemberSearch = memberSearch.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR').trim();
  const filteredMembers = useMemo(() => members.filter((member) => [member.name, member.email, member.role].some((value) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR').includes(normalizedMemberSearch))), [members, normalizedMemberSearch]);

  const loadCompanies = useCallback(async () => {
    if (!supabase) return;
    const { data: auth } = await supabase.auth.getUser();
    if (!auth.user) { setCompanies([]); setMembers([]); setUserEmail(''); return; }
    setUserEmail(auth.user.email ?? '');
    const { data, error: membershipError } = await supabase
      .from('company_members').select('company_id, role').eq('user_id', auth.user.id);
    if (membershipError) throw membershipError;
    const ids = (data ?? []).map((item) => item.company_id);
    if (!ids.length) { setCompanies([]); setMembers([]); setCompanyId(''); return; }
    const { data: companyRows, error: companyError } = await supabase
      .from('companies').select('id, name').in('id', ids).order('name');
    if (companyError) throw companyError;
    const next = (companyRows ?? []).map((company) => ({
      id: company.id, name: company.name,
      role: (data ?? []).find((item) => item.company_id === company.id)?.role as Role,
    }));
    setCompanies(next);
    const currentWorkspace = getWorkspaceSessionCache();
    if (currentWorkspace?.userId === auth.user.id) setModuleData('team', 'companies', `${auth.user.id}:${currentWorkspace.companyId}`, next);
    setCompanyId((current) => next.some((item) => item.id === current) ? current : next[0]?.id ?? '');
  }, []);

  const loadMembers = useCallback(async () => {
    if (!supabase || !companyId) { setMembers([]); return; }
    const { data, error: invokeError } = await supabase.functions.invoke('manage-employees', {
      body: { action: 'list', company_id: companyId },
    });
    if (invokeError || data?.error) {
      const response = (invokeError as typeof invokeError & { context?: Response } | null)?.context;
      if (response) {
        try {
          const payload = await response.clone().json() as { error?: string };
          if (payload.error) throw new Error(payload.error);
        } catch (error) {
          if (error instanceof Error && error.message !== 'Unexpected end of JSON input') throw error;
        }
      }
      throw new Error(data?.error || invokeError?.message || 'Não foi possível carregar os membros.');
    }
    const nextMembers: Member[] = (data?.members ?? []).map((item: { id: string; user_id: string; role: Role; created_at: string; email?: string; full_name?: string }) => ({
      id: item.id,
      user_id: item.user_id,
      role: item.role,
      created_at: item.created_at,
      name: item.full_name || 'Usuário sem nome',
      email: item.email || 'E-mail não informado',
      phone: null,
    }));
    setMembers(nextMembers);
    const currentWorkspace = getWorkspaceSessionCache();
    if (currentWorkspace) setModuleData('team', 'members', `${currentWorkspace.userId}:${companyId}`, nextMembers);
  }, [companyId]);

  useEffect(() => {
    if (!supabase) {
      queueMicrotask(() => setSessionReady(true));
      return;
    }
    let mounted = true;
    void (async () => {
      try {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        if (mounted) setSessionReady(true);
        if (data.session && mounted) {
          // Resolve the screen gate as soon as the session is known.
          // Company queries continue in the background and must not keep
          // the whole page on the initial loading screen.
          void loadCompanies().catch((e) => {
            if (mounted) setError(e instanceof Error ? e.message : 'Não foi possível carregar as empresas.');
          });
        }
      } catch (e) {
        if (mounted) setError(e instanceof Error ? e.message : 'Não foi possível verificar sua sessão. Tente atualizar a página.');
      } finally {
        // Never leave the entire screen stuck on the initial loading state
        // when session restoration fails.
        if (mounted) setSessionReady(true);
      }
    })();
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!mounted) return;
      if (!session) { setCompanies([]); setMembers([]); setUserEmail(''); }
      else { queueMicrotask(() => loadCompanies().catch((e) => setError(e instanceof Error ? e.message : 'Falha ao carregar empresas.'))); }
    });
    return () => { mounted = false; listener.subscription.unsubscribe(); };
  }, [loadCompanies]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadMembers().catch((e) => setError(e instanceof Error ? e.message : 'Falha ao carregar a equipe.'));
    });
  }, [loadMembers]);

  useEffect(() => {
    let mounted = true;
    if (!supabase || !companyId || !canManage) return;
    void (async () => {
      try {
        const { data: subscriptionData, error: subscriptionError } = await supabase.rpc('get_company_subscription_status', { p_company_id: companyId });
        if (subscriptionError) throw subscriptionError;
        const subscription = Array.isArray(subscriptionData) ? subscriptionData[0] : subscriptionData;
        const active = subscription?.premium_access === true;
        if (!mounted) return;
        setPremiumAccess(active);
        if (!active) { setPermissionRows({}); return; }
        const { data, error: permissionsError } = await supabase.rpc('admin_list_company_member_permissions', { p_company_id: companyId });
        if (permissionsError) throw permissionsError;
        const next: Record<string, MemberPermissions> = {};
        for (const row of data ?? []) next[row.user_id] = row.permissions ? { ...defaultMemberPermissions(), ...row.permissions } as MemberPermissions : defaultMemberPermissions();
        if (mounted) setPermissionRows(next);
      } catch (e) {
        if (mounted) setError(e instanceof Error ? e.message : 'Não foi possível carregar as permissões avançadas.');
      }
    })();
    return () => { mounted = false; };
  }, [companyId, canManage]);

  function openMemberPermissions(member: Member) {
    setPermissionMember(member);
    setEditingPermissions(permissionRows[member.user_id] ?? defaultMemberPermissions());
  }

  async function saveMemberPermissions() {
    if (!supabase || !companyId || !permissionMember) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { error: saveError } = await supabase.rpc('admin_set_company_member_permissions', {
        p_company_id: companyId, p_user_id: permissionMember.user_id, p_permissions: editingPermissions,
      });
      if (saveError) throw saveError;
      setPermissionRows((current) => ({ ...current, [permissionMember.user_id]: editingPermissions }));
      setMessage('Permissões do funcionário atualizadas e aplicadas pelo banco de dados.');
      setPermissionMember(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar as permissões.');
    } finally { setBusy(false); }
  }

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
      if (signInError) setError(signInError.message);
      else {
        setPassword('');
        setMessage('Login realizado.');
        await loadCompanies();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Falha ao entrar ou carregar empresas.');
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    setSigningOut(true); setError('');
    try {
      const { error: signOutError } = await supabase.auth.signOut();
      if (signOutError) throw signOutError;
      setCompanies([]); setMembers([]); setUserEmail('');
      setMessage('Você saiu da sua conta.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível sair da conta.');
    } finally {
      setSigningOut(false);
    }
  }

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !companyId) return;
    const normalizedInviteEmail = inviteEmail.trim().toLowerCase();
    if (normalizedInviteEmail === userEmail.trim().toLowerCase()) {
      setError('Você não pode convidar sua própria conta.');
      return;
    }
    setBusy(true); setError(''); setMessage('');
    try {
      const { data, error: inviteError } = await supabase.functions.invoke('manage-employees', {
        body: { action: 'invite', company_id: companyId, email: normalizedInviteEmail, role: 'staff' },
      });
      if (inviteError || data?.error) {
        let detail = data?.error || inviteError?.message || 'Não foi possível concluir o convite.';
        const response = (inviteError as typeof inviteError & { context?: Response }).context;
        if (response) {
          try {
            const payload = await response.clone().json() as { error?: string };
            if (payload.error) detail = payload.error;
          } catch { /* Keep the SDK error when the response has no JSON body. */ }
        }
        throw new Error(detail);
      }
      setMessage(data?.invited ? 'Convite enviado por e-mail.' : 'Usuário adicionado à equipe.');
      setInviteEmail('');
      setInviteOpen(false);
      await loadMembers();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível concluir o convite.');
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(member: Member) {
    if (!supabase || !activeCompany || member.role === 'admin') return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { error: deleteError } = await supabase.rpc('manage_company_member', {
        p_company_id: companyId, p_user_id: member.user_id, p_action: 'remove', p_role: null,
      });
      if (deleteError) throw deleteError;
      setMessage('Funcionário removido. O acesso aos dados da empresa foi revogado.');
      setMemberToRemove(null);
      await loadMembers();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível remover o funcionário.');
    } finally {
      setBusy(false);
    }
  }

  if (!supabase) return <main className="mx-auto max-w-xl p-8"><h1 className="text-2xl font-bold">Configuração necessária</h1><p className="mt-3 text-gray-600">Configure NEXT_PUBLIC_SUPABASE_URL e NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY para conectar o KidsLoc.</p></main>;
  if (!sessionReady) return <main className="grid min-h-screen place-items-center text-gray-500">Carregando…</main>;

  if (!userEmail) {
    return (
      <main className="kl-page">
        <div className="mx-auto max-w-md">
          {error && <div role="alert" className="kl-notice kl-notice-error mb-5"><span>{error}</span><button type="button" className="kl-notice-dismiss" aria-label="Fechar aviso" onClick={() => setError('')}>×</button></div>}
          {message && <div role="status" className="kl-notice kl-notice-success mb-5"><span>{message}</span><button type="button" className="kl-notice-dismiss" aria-label="Fechar aviso" onClick={() => setMessage('')}>×</button></div>}
          <section className="kl-card mt-12">
            <h1 className="text-2xl font-bold">Entrar no KidsLoc</h1><p className="mt-2 text-sm text-gray-500">Acesse sua conta para gerenciar os funcionários da empresa.</p>
            <form onSubmit={signIn} className="mt-6 space-y-4">
              <label className="block text-sm font-medium">E-mail<input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-3" /></label>
              <label className="block text-sm font-medium">Senha<input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-xl border px-3 py-3" /></label>
              <button disabled={busy} className="w-full rounded-xl bg-[#8054d8] px-4 py-3 font-semibold text-white disabled:opacity-60">{busy ? 'Entrando…' : 'Entrar'}</button>
            </form>
          </section>
        </div>
      </main>
    );
  }

  return (
    <AppShell companyName={activeCompany?.name ?? 'KidsLoc'} email={userEmail} role={activeCompany?.role} basePath={basePath} signingOut={signingOut} onSignOut={signOut}>
      {error && <div role="alert" className="kl-notice kl-notice-error mb-5"><span>{error}</span><button type="button" className="kl-notice-dismiss" aria-label="Fechar aviso" onClick={() => setError('')}>×</button></div>}
      {message && <div role="status" className="kl-notice kl-notice-success mb-5"><span>{message}</span><button type="button" className="kl-notice-dismiss" aria-label="Fechar aviso" onClick={() => setMessage('')}>×</button></div>}
      {companies.length === 0 ? (
        <section className="kl-card"><h1 className="text-xl font-bold">Nenhuma empresa vinculada</h1><p className="mt-2 text-gray-600">Esta conta ainda não possui vínculo com uma empresa do KidsLoc.</p></section>
      ) : (
        <>
          <section className="kl-page-heading"><div><p className="kl-eyebrow">Administração</p><h1 className="kl-title">Equipe da empresa</h1><p className="kl-subtitle">Gerencie os acessos e os cargos dos colaboradores.</p></div><div className="w-full sm:w-64"><label className="kl-field-label">Empresa</label><SelectField ariaLabel="Empresa" value={companyId} onChange={(nextCompanyId) => { setPremiumAccess(false); setPermissionRows({}); setCompanyId(nextCompanyId); }} options={companies.map((company) => ({ value: company.id, label: company.name }))} /></div></section>
          <section className="kl-card mb-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-semibold">Seu acesso</h2><p className="mt-1 text-sm text-gray-500">Cargo: {activeCompany ? roleLabels[activeCompany.role] : '—'}</p></div><span className="rounded-full bg-purple-50 px-3 py-1 text-xs font-semibold text-purple-800">{members.length} membro(s)</span></div></section>
          {canManage && <section className="kl-card mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Adicionar funcionário</h2><p className="mt-1 text-sm text-gray-500">Convide alguém para acessar esta empresa.</p></div><button type="button" onClick={() => setInviteOpen(true)} className="kl-button-primary">Adicionar funcionário</button></section>}
          <WorkspaceModal open={inviteOpen} title="Adicionar funcionário" description="Enviaremos um convite para o e-mail informado. Se a pessoa já tiver conta, ela será vinculada à empresa." onClose={() => { if (!busy) setInviteOpen(false); }} size="md">
            <form onSubmit={invite} className="space-y-4"><label className="block text-sm font-semibold text-gray-700">E-mail do funcionário<input required type="email" autoComplete="email" placeholder="nome@empresa.com" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} className="kl-input mt-2" /></label><div className="flex justify-end gap-2 border-t border-gray-100 pt-4"><button type="button" disabled={busy} onClick={() => setInviteOpen(false)} className="rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold text-gray-700">Cancelar</button><button disabled={busy} className="kl-button-primary">{busy ? 'Enviando…' : 'Enviar convite'}</button></div></form>
          </WorkspaceModal>
          {canManage && !premiumAccess && <section className="kl-card mb-4 border border-violet-200 bg-violet-50/60"><h2 className="font-semibold text-violet-900">Gestão avançada da equipe · Premium</h2><p className="mt-1 text-sm text-violet-800">Com o Premium ativo, você poderá definir permissões individuais por funcionário e módulo.</p></section>}
          <WorkspaceModal open={Boolean(permissionMember)} title="Permissões do funcionário" description={permissionMember ? 'Defina o que ' + permissionMember.name + ' pode fazer em cada módulo.' : ''} onClose={() => { if (!busy) setPermissionMember(null); }} size="lg">
            {permissionMember && <div className="space-y-4">
              <p className="text-xs leading-5 text-gray-500">Desmarque as ações que deseja bloquear. As regras atuais de segurança continuam valendo; estas permissões não concedem acesso a funções exclusivas de administradores. No financeiro, somente a visualização pode ser delegada; alterações continuam exclusivas dos administradores.</p>
              <div className="max-h-[55vh] space-y-3 overflow-y-auto pr-1">
                {permissionModules.map((module) => <fieldset key={module.key} className="rounded-xl border border-gray-200 p-3">
                  <legend className="px-1 text-sm font-bold text-gray-800">{module.label}</legend>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                    {permissionActions.map((action) => <label key={action.key} className="flex items-center gap-2 text-xs font-medium text-gray-700">
                      <input type="checkbox" checked={editingPermissions[module.key][action.key]} disabled={module.key === 'finance' && action.key !== 'view'} onChange={(event) => setEditingPermissions((current) => ({ ...current, [module.key]: { ...current[module.key], [action.key]: event.target.checked } }))} className="h-4 w-4 rounded border-gray-300 text-violet-600 focus:ring-violet-500 disabled:opacity-40" />
                      {action.label}
                    </label>)}
                  </div>
                </fieldset>)}
              </div>
              <div className="flex justify-end gap-2 border-t border-gray-100 pt-4">
                <button type="button" disabled={busy} onClick={() => setPermissionMember(null)} className="rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold text-gray-700">Cancelar</button>
                <button type="button" disabled={busy || !premiumAccess} onClick={() => void saveMemberPermissions()} className="kl-button-primary">{busy ? 'Salvando…' : 'Salvar permissões'}</button>
              </div>
            </div>}
          </WorkspaceModal>
          <WorkspaceModal open={Boolean(memberToRemove)} title="Remover funcionário?" description={memberToRemove ? 'Confirme a remoção de ' + memberToRemove.name + ' da empresa.' : ''} onClose={() => { if (!busy) setMemberToRemove(null); }} size="md">
            {memberToRemove && <div className="space-y-5"><div className="rounded-2xl border border-red-100 bg-red-50 p-4"><p className="text-sm font-semibold text-red-800">O acesso aos dados desta empresa será encerrado imediatamente.</p><p className="mt-1 text-xs text-red-700">Essa ação não exclui a conta da pessoa no KidsLoc.</p></div><div className="flex justify-end gap-2"><button type="button" disabled={busy} onClick={() => setMemberToRemove(null)} className="rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold text-gray-700">Cancelar</button><button type="button" disabled={busy} onClick={() => void removeMember(memberToRemove)} className="rounded-xl bg-red-600 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60">{busy ? 'Removendo…' : 'Confirmar remoção'}</button></div></div>}
          </WorkspaceModal>
          <section className="kl-card overflow-visible !p-0"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0edf4] px-5 py-4"><div><h2 className="kl-card-title">Membros cadastrados</h2><p className="mt-1 text-xs text-gray-500">{members.length} pessoa(s) com acesso à empresa</p></div><label className="w-full text-xs font-semibold text-gray-500 sm:w-72">Buscar membro<input value={memberSearch} onChange={(event) => setMemberSearch(event.target.value)} placeholder="Nome ou e-mail..." className="kl-input mt-1" /></label></div>
            {members.length === 0 ? <p className="p-6 text-sm text-gray-500">Nenhum membro encontrado.</p> : filteredMembers.length === 0 ? <p className="p-6 text-sm text-gray-500">Nenhum membro corresponde à busca.</p> : <div className="divide-y">{filteredMembers.map((member) => <div key={member.id} className="kl-member-row"><div className="min-w-0"><p className="font-medium">{member.name}</p><p className="mt-1 break-all text-xs text-gray-500">{member.email}</p><p className="mt-1 text-xs text-gray-400">{member.phone ? member.phone + ' · ' : ''}Desde {new Date(member.created_at).toLocaleDateString('pt-BR')}</p></div>
              <div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-gray-100 px-3 py-2 text-sm">{roleLabels[member.role]}</span>{canManage && member.role === 'staff' && <><button type="button" disabled={busy || !premiumAccess} onClick={() => openMemberPermissions(member)} className="rounded-xl border border-violet-200 px-3 py-2 text-sm font-medium text-violet-700 hover:bg-violet-50 disabled:opacity-50">Permissões</button><button type="button" disabled={busy} onClick={() => setMemberToRemove(member)} className="rounded-xl border border-red-200 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">Remover</button></>}</div>
            </div>)}</div>}
          </section>
          <p className="mt-4 px-1 text-xs leading-5 text-gray-400">A remoção é aplicada no banco de dados; as políticas de segurança bloqueiam o acesso do membro removido aos dados da empresa.</p>
        </>
      )}
    </AppShell>
  );
}
