'use client';
import { hasModuleData, setModuleData, useModuleData } from '../../../lib/module-data-cache';
import { useCompanyRealtimeRefresh } from '../../../lib/use-company-realtime';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '../../../components/app-shell';
import { CustomerForm } from '../../../components/customer-form';
import { CustomerList } from '../../../components/customer-list';
import { CustomerHistory } from '../../../components/customer-history';
import { CompactListActions } from '../../../components/compact-list-actions';
import { WorkspaceModal } from '../../../components/workspace-modal';
import { matchesCustomerSearch, normalizeCustomer, type CustomerFormValues, type CustomerRecord } from '../../../lib/customers';
import { useResponsivePageSize } from '../../../lib/use-responsive-page-size';
import { formatPhoneDisplay } from '../../../lib/formatting';
import { supabase } from '../../../lib/supabase';
import { clearWorkspaceSessionCache, getWorkspaceSessionCache, setWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type CompanyRole = 'admin' | 'staff';

const CUSTOMER_COLUMNS = 'id,company_id,name,phone,email,address,notes,created_at,updated_at,cpf,cnpj,rg,zip,neighborhood,city_state';
type CustomerPayload = {
  company_id: string; name: string; phone: string | null; email: string | null; address: string | null;
  notes: string | null; cpf: string | null; cnpj: string | null; rg: string | null; zip: string | null;
  neighborhood: string | null; city_state: string | null; updated_at: string;
};
function toPayload(companyId: string, values: CustomerFormValues): CustomerPayload {
  const normalized = normalizeCustomer(values);
  return {
    company_id: companyId, name: normalized.name, phone: normalized.phone || null,
    email: normalized.email || null, address: normalized.address || null, notes: normalized.notes || null,
    cpf: normalized.cpf || null, cnpj: normalized.cnpj || null, rg: normalized.rg || null, zip: normalized.zip || null,
    neighborhood: normalized.neighborhood || null, city_state: normalized.city_state || null,
    updated_at: new Date().toISOString(),
  };
}
export default function CustomersPage() {
  const router = useRouter();
  const cachedWorkspace = getWorkspaceSessionCache();
  const workspaceScope = cachedWorkspace ? `${cachedWorkspace.userId}:${cachedWorkspace.companyId}` : '';
  const [email, setEmail] = useState(cachedWorkspace?.email ?? '');
  const [companyName, setCompanyName] = useState(cachedWorkspace?.companyName ?? '');
  const [role, setRole] = useState<CompanyRole | undefined>(cachedWorkspace?.role === 'admin' || cachedWorkspace?.role === 'staff' ? cachedWorkspace.role : undefined);
  const [companyId, setCompanyId] = useState<string | null>(cachedWorkspace?.companyId ?? null);
  const [accessLoading, setAccessLoading] = useState(!cachedWorkspace);
  const [accessError, setAccessError] = useState('');
  const [customers, setCustomers] = useModuleData<CustomerRecord[]>('customers','records',workspaceScope,[]);
  const [listLoading, setListLoading] = useState(!hasModuleData('customers', workspaceScope));
  const [listError, setListError] = useState('');
  const [notice, setNotice] = useState('');
  const [totalCount, setTotalCount] = useModuleData<number>('customers','totalCount',workspaceScope,0);
  const pageSize = useResponsivePageSize();
  const [pagination, setPagination] = useState({ page: 0, pageSize: 6 });
  const page = pagination.pageSize === pageSize ? pagination.page : 0;
  function setPage(nextPage: number | ((current: number) => number)) {
    const resolvedPage = typeof nextPage === 'function' ? nextPage(page) : nextPage;
    setPagination({ page: resolvedPage, pageSize });
  }
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [refreshIndex, setRefreshIndex] = useState(0);
  useCompanyRealtimeRefresh(companyId, ['customers'], () => setRefreshIndex((value) => value + 1));
  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerRecord | null>(null);
  const [formRestoreReady, setFormRestoreReady] = useState(false);
  const [viewingCustomer, setViewingCustomer] = useState<CustomerRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadAccess() {
      await Promise.resolve();
      try {
        if (!supabase) {
          if (active) setAccessError('O acesso ainda não está configurado. Tente novamente mais tarde.');
          return;
        }
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (!active) return;
        if (authError) { setAccessError('Não foi possível validar sua sessão agora. Confira sua conexão e tente novamente.'); return; }
        if (!user) { clearWorkspaceSessionCache(); router.replace('/login/'); return; }
        setEmail(user.email ?? 'E-mail não informado');
        const { data: membership, error: membershipError } = await supabase
          .from('company_members').select('company_id, role, companies(name)').eq('user_id', user.id).limit(1).maybeSingle();
        if (!active) return;
        if (membershipError) { setAccessError('Não foi possível confirmar o vínculo com a empresa. Tente novamente.'); return; }
        if (!membership?.company_id) { router.replace('/app/company/'); return; }
        const relatedCompany = Array.isArray(membership.companies) ? membership.companies[0] : membership.companies;
        const name = relatedCompany && typeof relatedCompany === 'object' && 'name' in relatedCompany ? relatedCompany.name : null;
        if (typeof name !== 'string' || !name.trim()) { setAccessError('Não foi possível identificar a empresa vinculada à sua conta.'); return; }
        setCompanyName(name.trim());
        setRole(membership.role as CompanyRole);
        setCompanyId(membership.company_id);
        setWorkspaceSessionCache({ userId: user.id, email: user.email ?? 'E-mail não informado', companyName: name.trim(), companyId: membership.company_id, role: membership.role as CompanyRole });
      } catch {
        if (active) setAccessError('Ocorreu um erro ao verificar seu acesso. Confira sua conexão.');
      } finally {
        if (active) setAccessLoading(false);
      }
    }
    void loadAccess();
    return () => { active = false; };
  }, [router]);

  useEffect(() => {
    if (!companyId || listLoading || formRestoreReady) return;
    let active = true;
    const timer = window.setTimeout(() => {
      try {
        const key = `kidsloc:customer-form-state:${companyId}`;
        const raw = window.localStorage.getItem(key);
        if (raw) {
          const saved = JSON.parse(raw) as { open?: boolean; editingCustomerId?: string | null };
          if (saved.open) {
            const customer = saved.editingCustomerId
              ? customers.find((item) => item.id === saved.editingCustomerId) ?? null
              : null;
            // Reopen create forms immediately. For edit forms, wait until the
            // customer record is available so an edit can never become a new record.
            if (!saved.editingCustomerId || customer) {
              setEditingCustomer(customer);
              setFormOpen(true);
            }
          }
        }
      } catch {
        window.localStorage.removeItem(`kidsloc:customer-form-state:${companyId}`);
      } finally {
        if (active) setFormRestoreReady(true);
      }
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [companyId, customers, listLoading, formRestoreReady]);

  useEffect(() => {
    if (!companyId || !formRestoreReady) return;
    const key = `kidsloc:customer-form-state:${companyId}`;
    if (formOpen) {
      window.localStorage.setItem(key, JSON.stringify({
        open: true,
        editingCustomerId: editingCustomer?.id ?? null,
      }));
    } else {
      window.localStorage.removeItem(key);
    }
  }, [companyId, editingCustomer, formOpen, formRestoreReady]);

  useEffect(() => {
    if (!companyId || !supabase) return;
    const supabaseClient = supabase!;
    let active = true;
    async function loadCustomers() {
      await Promise.resolve();
      if (!active) return;
      setListError('');
      try {
        let records: CustomerRecord[] = [];
        let total = 0;
        if (searchTerm) {
          // Accent-insensitive matching is performed locally; paginate the
          // complete company result so searches do not stop at row 1,000.
          const allRows: CustomerRecord[] = [];
          for (let offset = 0; ; offset += 500) {
            const { data, error } = await supabaseClient.from('customers')
              .select(CUSTOMER_COLUMNS).eq('company_id', companyId)
              .order('name', { ascending: true }).order('id', { ascending: true })
              .range(offset, offset + 499);
            if (error) { setListError('Não foi possível carregar os clientes. Tente novamente.'); return; }
            const batch = (data ?? []) as CustomerRecord[];
            allRows.push(...batch);
            if (batch.length < 500) break;
          }
          const matches = allRows.filter((customer) => matchesCustomerSearch(customer, searchTerm));
          total = matches.length;
          records = matches.slice(page * pageSize, (page + 1) * pageSize);
        } else {
          const { data, error, count } = await supabaseClient.from('customers')
            .select(CUSTOMER_COLUMNS, { count: 'exact' }).eq('company_id', companyId)
            .order('name', { ascending: true })
            .range(page * pageSize, (page + 1) * pageSize - 1);
          if (error) { setListError('Não foi possível carregar os clientes. Tente novamente.'); return; }
          records = (data ?? []) as CustomerRecord[];
          total = count ?? 0;
        }
        if (!active) return;
        const cached = getWorkspaceSessionCache();
        const scope = cached?.companyId === companyId ? `${cached.userId}:${cached.companyId}` : '';
        setModuleData('customers','records',scope,records);
        setModuleData('customers','totalCount',scope,total);
        setTotalCount(total);
        setCustomers(records);
      } catch {
        if (active) setListError('Ocorreu um erro ao carregar os clientes. Confira sua conexão.');
      } finally {
        if (active) setListLoading(false);
      }
    }
    void loadCustomers();
    return () => { active = false; };
  }, [companyId, page, pageSize, searchTerm, refreshIndex]);


  function openNewCustomer() { setEditingCustomer(null); setFormError(''); setFormOpen(true); setNotice(''); }
  function openEditCustomer(customer: CustomerRecord) { setEditingCustomer(customer); setFormError(''); setFormOpen(true);  setNotice(''); }
  function customerDraftKey(customerId = editingCustomer?.id ?? 'new') {
    return `kidsloc:customer-form-draft:${companyId}:${customerId}`;
  }
  function clearCustomerDraft(customerId = editingCustomer?.id ?? 'new') {
    try { window.localStorage.removeItem(customerDraftKey(customerId)); } catch { /* storage may be unavailable */ }
  }
  function closeForm() {
    if (saving) return;
    clearCustomerDraft();
    setFormOpen(false); setEditingCustomer(null); setFormError('');
  }

  async function saveCustomer(values: CustomerFormValues) {
    if (!supabase || !companyId || saving) return;
    setSaving(true); setFormError(''); setNotice('');
    try {
      const payload = toPayload(companyId, values);
      if (editingCustomer) {
        const { error } = await supabase.from('customers').update(payload)
          .eq('id', editingCustomer.id).eq('company_id', companyId).select('id').single();
        if (error) { setFormError('Não foi possível atualizar o cliente. Confira os dados e tente novamente.'); return; }
        setNotice('Cliente atualizado com sucesso.');
      } else {
        const { error } = await supabase.from('customers').insert(payload).select('id').single();
        if (error) { setFormError('Não foi possível cadastrar o cliente. Confira os dados e tente novamente.'); return; }
        setNotice('Cliente cadastrado com sucesso.');
      }
      clearCustomerDraft();
      setFormOpen(false); setEditingCustomer(null); setPage(0); 
      setRefreshIndex((current) => current + 1);
    } catch {
      setFormError('Ocorreu um erro ao salvar o cliente. Confira sua conexão e tente novamente.');
    } finally { setSaving(false); }
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPage(0); setSearchTerm(searchDraft.trim());  setNotice('');
    setRefreshIndex((current) => current + 1);
  }
  function clearSearch() {
    setSearchDraft(''); setSearchTerm(''); setSearchOpen(false); setPage(0); 
    setRefreshIndex((current) => current + 1);
  }
  function changePage(nextPage: number) { setPage(nextPage);  }
  async function signOut() {
    if (!supabase || signingOut) return;
    setSigningOut(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) { setListError('Não foi possível encerrar sua sessão. Tente novamente.'); return; }
      clearWorkspaceSessionCache();
      router.push('/login/');
    } catch {
      setListError('Não foi possível encerrar sua sessão. Tente novamente.');
    } finally { setSigningOut(false); }
  }

  if (accessLoading) return <main className="grid min-h-screen place-items-center bg-[#f8f7fc] px-5"><p role="status" className="rounded-2xl border border-purple-100 bg-white px-6 py-5 text-sm text-gray-600 shadow-sm">Verificando seu acesso...</p></main>;
  if (accessError) return (
    <main className="grid min-h-screen place-items-center bg-[#f8f7fc] px-5">
      <section className="w-full max-w-md rounded-2xl border border-purple-100 bg-white p-6 shadow-sm">
        <h1 className="text-xl font-bold">Não foi possível abrir Clientes</h1>
        <p role="alert" className="mt-3 text-sm leading-6 text-gray-600">{accessError}</p>
        <button type="button" onClick={() => window.location.reload()} className="mt-5 rounded-xl bg-[#8054d8] px-4 py-3 text-sm font-semibold text-white">Tentar novamente</button>
      </section>
    </main>
  );
  if (!companyId) return null;

  return (
    <AppShell companyName={companyName} email={email} role={role} companyId={companyId ?? undefined} basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={signingOut} onSignOut={signOut}>
      <section className="kl-workspace-refresh" aria-labelledby="customers-title">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#8054d8]">Gestão da empresa</p><h1 id="customers-title" className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Clientes</h1><p className="mt-2 text-sm text-gray-500">Cadastre e mantenha os dados dos seus clientes organizados.</p></div>
          {!formOpen && <CompactListActions searchOpen={searchOpen} onToggleSearch={() => setSearchOpen((value) => !value)} onAdd={openNewCustomer} addLabel="Novo cliente" />}
        </div>
        {notice && !formOpen && <p role="status" className="mb-4 rounded-xl border border-green-100 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</p>}
        <WorkspaceModal open={formOpen} title={editingCustomer ? 'Editar cliente' : 'Novo cliente'} description="Mantenha os dados e contatos organizados em um só lugar." onClose={closeForm} size="lg">
          <CustomerForm key={editingCustomer?.id ?? 'new-customer'} draftKey={customerDraftKey()} initialValues={editingCustomer ? {
            name: editingCustomer.name, phone: editingCustomer.phone ?? '', email: editingCustomer.email ?? '',
            cpf: editingCustomer.cpf ?? '', cnpj: editingCustomer.cnpj ?? '', rg: editingCustomer.rg ?? '', zip: editingCustomer.zip ?? '',
            address: editingCustomer.address ?? '', neighborhood: editingCustomer.neighborhood ?? '',
            city_state: editingCustomer.city_state ?? '', notes: editingCustomer.notes ?? '',
          } : undefined} saving={saving} error={formError} onCancel={closeForm} onSubmit={saveCustomer} />
        </WorkspaceModal>
        <WorkspaceModal open={Boolean(viewingCustomer)} title={viewingCustomer ? viewingCustomer.name : 'Dados do cliente'} description="Informações completas do cadastro." onClose={() => setViewingCustomer(null)} size="lg">
          {viewingCustomer && <div className="space-y-5"><div className="rounded-2xl bg-purple-50 p-4"><p className="text-xs font-semibold uppercase tracking-wide text-purple-600">Contato principal</p><p className="mt-1 text-xl font-bold text-gray-900">{formatPhoneDisplay(viewingCustomer.phone)}</p><p className="mt-1 text-sm text-gray-600">{viewingCustomer.email || 'E-mail não informado'}</p></div><dl className="grid gap-4 sm:grid-cols-2">{[[viewingCustomer.cnpj ? 'CNPJ' : 'CPF', viewingCustomer.cnpj || viewingCustomer.cpf],['RG',viewingCustomer.rg],['CEP',viewingCustomer.zip],['Endereço',viewingCustomer.address],['Bairro',viewingCustomer.neighborhood],['Cidade / UF',viewingCustomer.city_state]].map(([label,value]) => <div key={label}><dt className="text-xs font-semibold text-gray-400">{label}</dt><dd className="mt-1 break-words text-sm text-gray-800">{value || 'Não informado'}</dd></div>)}<div className="sm:col-span-2"><dt className="text-xs font-semibold text-gray-400">Observações</dt><dd className="mt-1 whitespace-pre-wrap text-sm text-gray-800">{viewingCustomer.notes || 'Nenhuma observação'}</dd></div></dl><CustomerHistory companyId={companyId} customerId={viewingCustomer.id} canViewFinance={role === 'admin'} /><div className="flex justify-end gap-2 border-t border-gray-100 pt-4"><button type="button" onClick={() => setViewingCustomer(null)} className="rounded-xl border border-gray-200 px-5 py-3 text-sm font-semibold text-gray-700">Fechar</button><button type="button" onClick={() => { const selected=viewingCustomer; setViewingCustomer(null); openEditCustomer(selected); }} className="rounded-xl bg-[#8054d8] px-5 py-3 text-sm font-semibold text-white">Editar cliente</button></div></div>}
        </WorkspaceModal>
        {searchOpen && <form onSubmit={submitSearch} className="mb-4 flex flex-col gap-2 rounded-2xl border border-purple-100 bg-white p-3 sm:flex-row">
          <label htmlFor="customer-search" className="sr-only">Pesquisar clientes por nome, telefone, e-mail ou CPF</label>
          <input id="customer-search" type="search" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)}
            placeholder="Buscar por nome, telefone, e-mail ou CPF"
            className="min-w-0 flex-1 rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100" />
          <div className="flex gap-2">
            <button type="submit" className="flex-1 rounded-xl bg-gray-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-gray-700 sm:flex-none">Pesquisar</button>
            {searchTerm && <button type="button" onClick={clearSearch} className="rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold text-gray-700">Limpar</button>}
          </div>
        </form>}
        {listError && <div className="mb-4 flex flex-col gap-3 rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between">
          <p role="alert">{listError}</p><button type="button" onClick={() => setRefreshIndex((current) => current + 1)} className="font-semibold underline">Tentar novamente</button>
        </div>}
        <CustomerList customers={customers} loading={listLoading} totalCount={totalCount} page={page}
          pageSize={pageSize} onPageChange={changePage} onEdit={openEditCustomer} onView={setViewingCustomer} />
      </section>
    </AppShell>
  );
}
