'use client';
import { hasModuleData, setModuleData, useModuleData } from '../../lib/module-data-cache';
import { useCompanyRealtimeRefresh } from '../../lib/use-company-realtime';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { formatDateBR } from '../../lib/formatting';
import { AppShell } from '../../components/app-shell';
import { getWorkspaceCompanyName } from '../../lib/workspace';
import { supabase } from '../../lib/supabase';
import { getWorkspaceSessionCache, setWorkspaceSessionCache } from '../../lib/workspace-session-cache';
import { preloadCompanyModules } from '../../lib/preload-company-modules';

type CompanyRole = 'admin' | 'staff';
type Workspace = { email: string; companyName: string; companyId: string; role: CompanyRole };
type DashboardStats = { rentalsToday: number; rentalsNext7Days: number; pendingQuotes: number; receivables: number; pendingReceivables: number; pendingPreparationItems: number };
type RecentRental = { id: string; rental_number: number; customer_id: string | null; customer_name: string; start_date: string; status: string; total_amount: number; deposit_paid?: number };

function formatDate(value: string) { return formatDateBR(value, value); }
function localDateOffset(days: number) { const d = new Date(); d.setDate(d.getDate() + days); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-'); }
type PagedDashboardQuery<T> = { range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }> };
async function fetchDashboardRows<T>(query: PagedDashboardQuery<T>): Promise<{ data: T[]; error: { message: string } | null }> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await query.range(offset, offset + 499);
    if (error) return { data: [], error };
    const batch = data ?? [];
    rows.push(...batch);
    if (batch.length < 500) return { data: rows, error: null };
  }
}
function formatCurrency(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
}
function rentalStatus(value: string) {
  const labels: Record<string, string> = {
    pending: 'Pendente', confirmed: 'Confirmada', ongoing: 'Em andamento', in_progress: 'Em andamento',
    completed: 'Concluída', cancelled: 'Cancelada', draft: 'Rascunho',
  };
  return labels[value] ?? value;
}

export default function AppHomePage() {
  const router = useRouter();
  const cachedWorkspace = getWorkspaceSessionCache();
  const workspaceScope = cachedWorkspace ? `${cachedWorkspace.userId}:${cachedWorkspace.companyId}` : '';
  const usableCachedWorkspace = cachedWorkspace && (cachedWorkspace.role === 'admin' || cachedWorkspace.role === 'staff') ? cachedWorkspace : null;
  const [workspace, setWorkspace] = useState<Workspace | null>(() => usableCachedWorkspace ? {
    email: usableCachedWorkspace.email, companyName: usableCachedWorkspace.companyName,
    companyId: usableCachedWorkspace.companyId, role: usableCachedWorkspace.role as CompanyRole,
  } : null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(!usableCachedWorkspace);
  const [signingOut, setSigningOut] = useState(false);
  const [stats, setStats] = useModuleData<DashboardStats | null>('dashboard','stats',workspaceScope,null);
  const [recentRentals, setRecentRentals] = useModuleData<RecentRental[]>('dashboard','recentRentals',workspaceScope,[]);
  const [statsLoading, setStatsLoading] = useState(!hasModuleData('dashboard', workspaceScope));
  const [statsError, setStatsError] = useState('');
  const [preparationPreview, setPreparationPreview] = useState<Array<{ id: string; item_name: string; quantity: number; unit: string }>>([]);
  const [preparationUpdatingId, setPreparationUpdatingId] = useState<string | null>(null);
  const [preparationNotice, setPreparationNotice] = useState('');
  const [realtimeRefresh, setRealtimeRefresh] = useState(0);

  const loadWorkspace = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    await Promise.resolve();
    setMessage('');
    try {
      if (!supabase) { setMessage('O acesso ainda não está configurado. Tente novamente mais tarde.'); return; }
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError) { setMessage('Não foi possível validar sua sessão agora. Confira sua conexão e tente novamente.'); return; }
      if (!user) { router.replace('/login/'); return; }
      const { data: isPlatformOwner, error: ownerError } = await supabase.rpc('is_platform_owner_for_company');
      if (ownerError) { setMessage('Não foi possível confirmar as permissões da conta. Tente novamente.'); return; }
      if (isPlatformOwner === true) { router.replace('/app/admin/'); return; }
      const cached = getWorkspaceSessionCache();
      if (cached && cached.userId === user.id && (cached.role === 'admin' || cached.role === 'staff')) {
        const nextWorkspace = {
          email: user.email ?? cached.email, companyName: cached.companyName,
          companyId: cached.companyId, role: cached.role,
        };
        setWorkspace(nextWorkspace);
        setWorkspaceSessionCache({ ...cached, email: nextWorkspace.email });
        return;
      }
      setLoading(true);
      setWorkspace(null);
      const { data, error } = await supabase.from('company_members')
        .select('company_id, role, companies(name)').eq('user_id', user.id).limit(1).maybeSingle();
      if (error) { setMessage('Não foi possível carregar os dados da empresa. Tente novamente.'); return; }
      if (!data) { router.replace('/app/company/'); return; }
      const companyName = getWorkspaceCompanyName(data.companies);
      if (!companyName) { setMessage('Não foi possível identificar a empresa vinculada à sua conta.'); return; }
      const nextWorkspace = { email: user.email ?? 'E-mail não informado', companyName, companyId: data.company_id, role: data.role as CompanyRole };
      setWorkspace(nextWorkspace);
      setWorkspaceSessionCache({ userId: user.id, ...nextWorkspace });
    } catch {
      setMessage('Ocorreu um erro ao carregar sua área de trabalho. Confira sua conexão.');
    } finally { setLoading(false); }
  }, [router]);

  useEffect(() => {
    // The workspace request is asynchronous; its result updates the loading state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadWorkspace(false);
  }, [loadWorkspace]);

  const companyId = workspace?.companyId;

  // Warm the module cache as soon as the authenticated workspace is ready.
  // This runs in the background: the dashboard remains interactive while data loads.
  useEffect(() => {
    if (!companyId || !workspace) return;
    const cached = getWorkspaceSessionCache();
    if (!cached || cached.companyId !== companyId) return;
    void preloadCompanyModules(cached.userId, companyId, workspace.role).catch(() => {
      // Individual modules keep their normal on-demand fallback if preload fails.
    });
  }, [companyId, workspace]);
  useCompanyRealtimeRefresh(companyId, ['rentals', 'rental_quotes', 'financial_transactions', 'payments', 'rental_preparation_items'], () => setRealtimeRefresh((value) => value + 1));

  // Listen directly to finance changes so the operation summary refreshes even
  // when the user stays in the same tab while registering or reversing a payment.
  useEffect(() => {
    const client = supabase;
    if (!companyId || !client || workspace?.role !== 'admin') return;
    const channel = client.channel(`dashboard-finance-${companyId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments', filter: `company_id=eq.${companyId}` }, () => {
        setRealtimeRefresh((value) => value + 1);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'financial_transactions', filter: `company_id=eq.${companyId}` }, () => {
        setRealtimeRefresh((value) => value + 1);
      })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [companyId, workspace?.role]);

  useEffect(() => {
    if (!companyId || !supabase) return;
    let active = true;
    let dashboardLoading = false;
    let refreshTimer: number | null = null;
    async function loadDashboard() {
      if (dashboardLoading) return;
      dashboardLoading = true;
      if (!hasModuleData('dashboard', workspaceScope)) setStatsLoading(true);
      setStatsError('');
      try {
        const today = localDateOffset(0);
        const nextWeek = localDateOffset(7);
        const [todayResult, upcomingResult, recentResult, quotesResult, financeResult, paymentsResult, preparationResult] = await Promise.all([
          supabase!.from('rentals').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('start_date', today).neq('status', 'cancelled'),
          supabase!.from('rentals').select('id', { count: 'exact', head: true }).eq('company_id', companyId).gte('start_date', today).lte('start_date', nextWeek).neq('status', 'cancelled'),
          supabase!.from('rentals').select('id,rental_number,customer_id,start_date,status,total_amount')
            .eq('company_id', companyId).gte('start_date', today).neq('status', 'cancelled').neq('status', 'completed').order('start_date', { ascending: true }).limit(5),
          supabase!.from('rental_quotes').select('id', { count: 'exact', head: true }).eq('company_id', companyId).in('status', ['draft', 'sent']),
          workspace?.role === 'admin'
            ? fetchDashboardRows(supabase!.from('financial_transactions').select('id,rental_id,amount,status,transaction_type')
                .eq('company_id', companyId).eq('transaction_type', 'income').neq('status', 'cancelled').order('id', { ascending: true }))
            : Promise.resolve({ data: [], error: null }),
          workspace?.role === 'admin'
            ? fetchDashboardRows(supabase!.from('payments').select('transaction_id,rental_id,amount,notes')
                .eq('company_id', companyId).is('reversed_at', null).order('id', { ascending: true }))
            : Promise.resolve({ data: [], error: null }),
          workspace?.role === 'admin'
            ? supabase!.from('rental_preparation_items').select('id,item_name,quantity,unit', { count: 'exact' })
                .eq('company_id', companyId).eq('status', 'pending').order('created_at', { ascending: true }).limit(3)
            : Promise.resolve({ data: [], count: 0, error: null }),
        ]);
        if (!active) return;
        if (todayResult.error || upcomingResult.error || recentResult.error || quotesResult.error || financeResult.error || paymentsResult.error || preparationResult.error) {
          setStatsError('Não foi possível atualizar o painel agora. Tente novamente.');
          return;
        }
        const financeRows = financeResult.data ?? [];
        const transactionByRental = new Map<string, string>();
        for (const row of financeRows) {
          if (row.rental_id && !transactionByRental.has(row.rental_id)) transactionByRental.set(row.rental_id, row.id);
        }
        const paymentTotals = new Map<string, number>();
        for (const payment of paymentsResult.data ?? []) {
          // Older payment rows may be linked only by rental_id; include them
          // so the dashboard does not keep showing the full amount as pending.
          const transactionId = payment.transaction_id ?? (payment.rental_id ? transactionByRental.get(payment.rental_id) : undefined);
          if (!transactionId) continue;
          paymentTotals.set(transactionId, (paymentTotals.get(transactionId) ?? 0) + Number(payment.amount || 0));
        }
        const receivables = financeRows.reduce((sum, row) => sum + Number(row.amount || 0), 0);
        const pendingReceivables = financeRows.reduce((sum, row) => {
          const paid = Math.min(Number(row.amount || 0), paymentTotals.get(row.id) ?? (row.status === 'paid' ? Number(row.amount || 0) : 0));
          return sum + Math.max(0, Number(row.amount || 0) - paid);
        }, 0);
        const nextStats = {
          rentalsToday: todayResult.count ?? 0,
          rentalsNext7Days: upcomingResult.count ?? 0,
          pendingQuotes: quotesResult.count ?? 0,
          receivables,
          pendingReceivables,
          pendingPreparationItems: preparationResult.count ?? 0,
        };
        setPreparationPreview((preparationResult.data ?? []) as Array<{ id: string; item_name: string; quantity: number; unit: string }>);
        const recentRows = recentResult.data ?? [];
        const recentCustomerIds = [...new Set(recentRows.map((rental) => rental.customer_id).filter((id) => Boolean(id)))];
        const recentCustomersResult = recentCustomerIds.length
          ? await supabase!.from('customers').select('id,name').eq('company_id', companyId).in('id', recentCustomerIds)
          : { data: [], error: null };
        if (!active) return;
        if (recentCustomersResult.error) {
          setStatsError('Não foi possível carregar os nomes dos clientes no painel.');
          return;
        }
        const recentCustomerNames = new Map((recentCustomersResult.data ?? []).map((customer) => [customer.id, customer.name]));
        const depositPaidByRental = new Map<string, number>();
        for (const payment of paymentsResult.data ?? []) {
          if (payment.rental_id && payment.notes === 'Sinal da locação') {
            depositPaidByRental.set(payment.rental_id, (depositPaidByRental.get(payment.rental_id) ?? 0) + Number(payment.amount || 0));
          }
        }
        const nextRecentRentals = recentRows.map((rental) => ({
          ...rental,
          customer_name: rental.customer_id ? recentCustomerNames.get(rental.customer_id) ?? 'Cliente não disponível' : 'Cliente não disponível',
          deposit_paid: depositPaidByRental.get(rental.id) ?? 0,
        })) as RecentRental[];
        const cachedWorkspaceNow = getWorkspaceSessionCache();
        const scope = cachedWorkspaceNow && cachedWorkspaceNow.companyId === companyId ? `${cachedWorkspaceNow.userId}:${cachedWorkspaceNow.companyId}` : '';
        setModuleData('dashboard','stats',scope,nextStats);
        setModuleData('dashboard','recentRentals',scope,nextRecentRentals);
        setStats(nextStats);
        setRecentRentals(nextRecentRentals);
      } catch {
        if (active) setStatsError('Ocorreu um erro ao consultar os dados da empresa.');
      } finally {
        dashboardLoading = false;
        if (active) setStatsLoading(false);
      }
    }
    void loadDashboard();
    const refreshWhenVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (refreshTimer) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        void loadDashboard();
      }, 400);
    };
    window.addEventListener('focus', refreshWhenVisible);
    window.addEventListener('pageshow', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      active = false;
      if (refreshTimer) window.clearTimeout(refreshTimer);
      window.removeEventListener('focus', refreshWhenVisible);
      window.removeEventListener('pageshow', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [companyId, realtimeRefresh, workspace?.role]);

  async function signOut() {
    if (!supabase || signingOut) return;
    setSigningOut(true); setMessage('');
    try {
      const { error } = await supabase.auth.signOut();
      if (error) { setMessage('Não foi possível encerrar sua sessão. Tente novamente.'); return; }
      router.push('/login/');
    } catch {
      setMessage('Não foi possível encerrar sua sessão. Tente novamente.');
    } finally { setSigningOut(false); }
  }

  async function markPreparationItemReady(itemId: string) {
    if (!supabase || !companyId || preparationUpdatingId) return;
    setPreparationUpdatingId(itemId);
    setPreparationNotice('');
    const { error } = await supabase.from('rental_preparation_items')
      .update({ status: 'ready', updated_at: new Date().toISOString() })
      .eq('id', itemId).eq('company_id', companyId).eq('status', 'pending');
    if (error) {
      setPreparationNotice('Não foi possível confirmar a compra. Tente novamente.');
    } else {
      setPreparationPreview((current) => current.filter((item) => item.id !== itemId));
      setPreparationNotice('Compra confirmada. A pendência foi retirada da tela inicial.');
      setRealtimeRefresh((value) => value + 1);
    }
    setPreparationUpdatingId(null);
  }

  const attentionItems = stats ? [
    { label: 'Locações previstas para hoje', value: stats.rentalsToday, detail: 'Confira horários e organização dos eventos.', href: '/app/calendar/', action: 'Abrir agenda', amount: String(stats.rentalsToday) },
    { label: 'Orçamentos em aberto', value: stats.pendingQuotes, detail: 'Acompanhe propostas em rascunho ou enviadas.', href: '/app/quotes/', action: 'Acompanhar orçamentos', amount: String(stats.pendingQuotes) },
    ...(workspace?.role === 'admin' ? [
      { label: 'Compras e providências pendentes', value: stats.pendingPreparationItems ?? 0, detail: preparationPreview.length ? `Confira: ${preparationPreview.map((item) => `${item.item_name} · ${item.quantity} ${item.unit}`).join('; ')}${(stats.pendingPreparationItems ?? 0) > preparationPreview.length ? '; e outros itens.' : '.'}` : 'Há itens que ainda precisam ser comprados ou providenciados.', href: '/app/preparation/', action: 'Ver compras e preparação', amount: String(stats.pendingPreparationItems ?? 0) },
    ] : []),
  ].filter((item) => item.value > 0) : [];

  if (loading) return <main className="grid min-h-screen place-items-center bg-[#f8f7fc] px-5"><p role="status" className="rounded-2xl border border-purple-100 bg-white px-6 py-5 text-sm font-medium text-gray-600 shadow-sm">Carregando sua área de trabalho...</p></main>;
  if (!workspace) return (
    <main className="grid min-h-screen place-items-center bg-[#f8f7fc] px-5">
      <section className="w-full max-w-md rounded-2xl border border-purple-100 bg-white p-6 shadow-sm">
        <div className="mb-4 grid size-11 place-items-center rounded-2xl bg-[#8054d8] text-xl font-black text-white">K</div>
        <h1 className="text-xl font-bold">Não foi possível abrir o KidsLoc</h1>
        <p role="alert" className="mt-3 text-sm leading-6 text-gray-600">{message || 'Não foi possível carregar os dados da sua conta.'}</p>
        <button type="button" onClick={() => void loadWorkspace()} className="mt-5 rounded-xl bg-[#8054d8] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#6e43c4]">Tentar novamente</button>
      </section>
    </main>
  );


  return (
    <AppShell companyName={workspace.companyName} email={workspace.email} role={workspace.role}
      companyId={workspace.companyId} basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''}
      signingOut={signingOut} onSignOut={signOut}>
      <section aria-labelledby="workspace-title" className="space-y-5 sm:space-y-6">
        <div className="relative overflow-hidden rounded-[26px] bg-gradient-to-br from-[#7043c5] via-[#7043c5] to-[#503092] px-5 py-6 text-white shadow-[0_14px_34px_rgba(91,54,157,0.18)] sm:px-7 sm:py-7">
          <div aria-hidden="true" className="pointer-events-none absolute -right-10 -top-16 size-56 rounded-full border-[28px] border-white/[0.06]" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-20 right-28 size-44 rounded-full bg-[#ffd45a]/10 blur-2xl" />
          <div className="relative flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <p className="text-[11px] font-extrabold uppercase tracking-[0.19em] text-[#ffe18a]">Painel de operação</p>
              <h1 id="workspace-title" className="mt-2 max-w-2xl text-[26px] font-extrabold leading-tight tracking-tight sm:text-3xl">Olá! Vamos organizar o dia?</h1>
              <p className="mt-2 text-sm text-white/75">{workspace.companyName}</p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-sm">
              <p className="text-[10px] font-bold uppercase tracking-wider text-white/65">Hoje</p>
              <p className="mt-1 text-sm font-bold capitalize">{new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
            </div>
          </div>
        </div>

        {statsError && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">{statsError}</p>}

        {stats && <section aria-labelledby="attention-title" className="rounded-2xl border border-[#e9e4f1] bg-white p-4 shadow-[0_4px_16px_rgba(39,24,70,0.035)] sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="attention-title" className="text-base font-extrabold tracking-tight text-[#262238]">Pontos de atenção</h2>
              <p className="mt-1 text-xs text-[#777187]">O que merece acompanhamento nos indicadores de hoje.</p>
            </div>
            <span className="rounded-full bg-[#f3edff] px-3 py-1 text-[10px] font-bold text-[#7043c5]">Acompanhamento</span>
          </div>
          {statsLoading ? <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-3" aria-label="Carregando pontos de atenção">
            <div className="h-[88px] animate-pulse rounded-xl bg-[#f5f3f8]" />
            <div className="h-[88px] animate-pulse rounded-xl bg-[#f5f3f8]" />
          </div> : attentionItems.length > 0 ? <div className="mt-4 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {attentionItems.map((item) => <div key={item.label} className="flex min-w-0 items-start gap-3 rounded-xl border border-[#eeeaf4] bg-[#fcfbfe] p-3.5 transition hover:border-[#d6c7ef] hover:bg-[#f8f5ff]">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#fff4d6] text-sm font-black text-[#936b12]" aria-hidden="true">!</span>
              <div className="min-w-0 flex-1">
                <Link href={item.href} className="group block">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-[#393348]">{item.label}</span>
                    <span className="text-sm font-extrabold text-[#7043c5]">{item.amount}</span>
                  </span>
                  <span className="mt-1 block text-[11px] leading-4 text-[#777187]">{item.detail}</span>
                  <span className="mt-2 inline-flex text-[10px] font-extrabold text-[#7043c5]">{item.action} <span aria-hidden="true" className="ml-1 transition-transform group-hover:translate-x-1">→</span></span>
                </Link>
                {item.label === 'Compras e providências pendentes' && preparationPreview.length > 0 && <div className="mt-3 space-y-2 border-t border-[#eeeaf4] pt-3">
                  {preparationPreview.map((prepItem) => <div key={prepItem.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0 text-[11px] font-semibold text-[#514b60]">{prepItem.item_name} · {prepItem.quantity} {prepItem.unit}</span>
                    <button type="button" disabled={preparationUpdatingId === prepItem.id} onClick={() => void markPreparationItemReady(prepItem.id)} className="min-h-9 rounded-lg bg-emerald-50 px-3 py-1.5 text-[10px] font-extrabold text-emerald-800 transition hover:bg-emerald-100 disabled:opacity-50">{preparationUpdatingId === prepItem.id ? 'Salvando...' : 'Marcar como comprado'}</button>
                  </div>)}
                </div>}
              </div>
            </div>)}
          {preparationNotice && <p role="status" className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{preparationNotice}</p>}
          </div> : <div className="mt-4 flex items-start gap-3 rounded-xl border border-emerald-100 bg-emerald-50/70 p-3.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-emerald-100 text-lg font-black text-emerald-700" aria-hidden="true">✓</span>
            <div>
              <p className="text-xs font-extrabold text-emerald-800">Nenhum alerta nesses indicadores</p>
              <p className="mt-1 text-[11px] leading-4 text-emerald-700">Não há locações previstas para hoje, orçamentos em aberto ou itens de preparação pendentes nos dados carregados.</p>
            </div>
          </div>}
        </section>}

        <div>
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold tracking-tight text-[#262238]">Resumo da operação</h2>
              <p className="mt-0.5 text-xs text-[#777187]">Acompanhe os números mais importantes.</p>
            </div>
            <span className="rounded-full bg-[#f3edff] px-3 py-1 text-[10px] font-bold text-[#7043c5]">Visão geral</span>
          </div>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {[
              {label:'Locações hoje',value:stats?.rentalsToday,href:'/app/calendar/',hint:'Agenda do dia',symbol:'◷',tone:'bg-emerald-50 text-emerald-700',number:'text-emerald-700'},
              {label:'Próximos 7 dias',value:stats?.rentalsNext7Days,href:'/app/calendar/',hint:'Eventos próximos',symbol:'▦',tone:'bg-blue-50 text-blue-700',number:'text-blue-700'},
              {label:'Orçamentos abertos',value:stats?.pendingQuotes,href:'/app/quotes/',hint:'Propostas pendentes',symbol:'▤',tone:'bg-amber-50 text-amber-700',number:'text-amber-700'},
              ...(workspace?.role === 'admin' ? [{label:'A receber',value:stats?.pendingReceivables,href:'/app/finance/',hint:'Conferir financeiro',symbol:'R$',tone:'bg-violet-50 text-violet-700',number:'text-violet-700',currency:true}] : []),
            ].map(item=><Link key={item.label} href={item.href} className="group min-w-0 rounded-2xl border border-[#e9e4f1] bg-white p-3.5 shadow-[0_4px_16px_rgba(39,24,70,0.035)] transition duration-200 hover:-translate-y-0.5 hover:border-[#d6c7ef] hover:shadow-[0_9px_24px_rgba(39,24,70,0.08)] sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 text-[11px] font-bold leading-4 text-[#777187] sm:text-xs">{item.label}</p>
                <span className={\`grid size-8 shrink-0 place-items-center rounded-xl text-xs font-black \${item.tone}\`}>{item.symbol}</span>
              </div>
              <p className={\`mt-3 truncate text-[25px] font-extrabold leading-none tracking-tight \${item.number}\`}>{statsLoading||item.value===undefined?'…':('currency' in item && item.currency ? formatCurrency(Number(item.value) || 0) : item.value)}</p>
              <p className="mt-2 flex items-center gap-1 text-[10px] font-bold text-[#7043c5] sm:text-[11px]"><span>{item.hint}</span><span aria-hidden="true" className="transition-transform group-hover:translate-x-1">→</span></p>
            </Link>)}
          </div>
        </div>

        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(270px,0.85fr)]">
          <section className="min-w-0 overflow-hidden rounded-2xl border border-[#e9e4f1] bg-white shadow-[0_4px_16px_rgba(39,24,70,0.035)]" aria-labelledby="upcoming-title">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0edf4] px-4 py-4 sm:px-5">
              <div>
                <h2 id="upcoming-title" className="text-base font-extrabold tracking-tight text-[#262238]">Próximos eventos</h2>
                <p className="mt-1 text-xs text-[#777187]">Suas próximas locações em ordem de data.</p>
              </div>
              <Link href="/app/calendar/" className="rounded-xl px-3 py-2 text-xs font-extrabold text-[#7043c5] transition hover:bg-[#f3edff]">Ver agenda <span aria-hidden="true">→</span></Link>
            </div>
            {statsLoading?<div className="space-y-3 p-5" aria-label="Carregando agenda"><div className="h-14 animate-pulse rounded-xl bg-[#f5f3f8]" /><div className="h-14 animate-pulse rounded-xl bg-[#f5f3f8]" /></div>:recentRentals.length?<ul className="divide-y divide-[#f1eef5] px-4 sm:px-5">
              {recentRentals.map(rental=><li key={rental.id} className="flex min-w-0 items-center gap-3 py-3.5">
                <div className="grid size-12 shrink-0 content-center justify-items-center rounded-xl bg-[#f5f0ff] text-[#7043c5]">
                  <span className="text-lg font-extrabold leading-none">{new Date(`${rental.start_date}T00:00:00`).toLocaleDateString('pt-BR',{day:'2-digit'})}</span>
                  <span className="mt-1 text-[9px] font-extrabold uppercase tracking-wider">{new Date(`${rental.start_date}T00:00:00`).toLocaleDateString('pt-BR',{month:'short'}).replace('.','')}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-[#262238]">Locação · {rental.customer_name}</p>
                  <p className="mt-1 text-xs text-[#777187]">#{rental.rental_number} · {formatDate(rental.start_date)}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${rental.status==='confirmed'?'bg-emerald-50 text-emerald-700':rental.status==='in_progress'?'bg-blue-50 text-blue-700':'bg-amber-50 text-amber-700'}`}>{rentalStatus(rental.status)}</span>
                  <span className="text-xs font-extrabold text-[#393348]">{formatCurrency(Number(rental.total_amount)||0)}</span>
                  <span className="text-[10px] font-semibold text-emerald-700">Sinal pago: {formatCurrency(Number(rental.deposit_paid)||0)}</span>
                </div>
              </li>)}
            </ul>:<div className="px-5 py-9 text-center">
              <span className="mx-auto grid size-11 place-items-center rounded-2xl bg-[#f3edff] text-xl text-[#7043c5]" aria-hidden="true">▦</span>
              <p className="mt-3 text-sm font-bold text-[#393348]">Agenda livre por enquanto</p>
              <p className="mt-1 text-xs text-[#777187]">Quando houver novas locações, elas aparecerão aqui.</p>
              <Link href="/app/rentals/" className="mt-4 inline-flex rounded-xl bg-[#7043c5] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#5931a8]">Cadastrar locação</Link>
            </div>}
          </section>

          <div className="space-y-4">
            <section className="rounded-2xl border border-[#e9e4f1] bg-white p-4 shadow-[0_4px_16px_rgba(39,24,70,0.035)] sm:p-5" aria-labelledby="quick-title">
              <h2 id="quick-title" className="text-base font-extrabold tracking-tight text-[#262238]">Acesso rápido</h2>
              <p className="mt-1 text-xs text-[#777187]">Atalhos para tarefas frequentes.</p>
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                {[{label:'Nova locação',href:'/app/rentals/',symbol:'＋',desc:'Registrar evento'},{label:'Novo orçamento',href:'/app/quotes/',symbol:'▤',desc:'Enviar proposta'},{label:'Novo cliente',href:'/app/customers/',symbol:'♙',desc:'Adicionar contato'},{label:'Abrir agenda',href:'/app/calendar/',symbol:'▦',desc:'Ver calendário'}].map(item=><Link key={item.label} href={item.href} className="group min-w-0 rounded-xl border border-[#eeeaf4] bg-[#fcfbfe] p-3 transition hover:border-[#d6c7ef] hover:bg-[#f8f5ff]">
                  <span className="grid size-8 place-items-center rounded-lg bg-[#f0e9ff] text-lg font-bold text-[#7043c5]">{item.symbol}</span>
                  <span className="mt-2 block text-xs font-extrabold text-[#393348]">{item.label}</span>
                  <span className="mt-0.5 block text-[10px] text-[#777187]">{item.desc}</span>
                </Link>)}
              </div>
            </section>

          </div>
        </div>
      </section>
    </AppShell>
  );
}
,tone:'bg-violet-50 text-violet-700',number:'text-violet-700',currency:true}] : []),
            ].map(item=><Link key={item.label} href={item.href} className="group min-w-0 rounded-2xl border border-[#e9e4f1] bg-white p-3.5 shadow-[0_4px_16px_rgba(39,24,70,0.035)] transition duration-200 hover:-translate-y-0.5 hover:border-[#d6c7ef] hover:shadow-[0_9px_24px_rgba(39,24,70,0.08)] sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 text-[11px] font-bold leading-4 text-[#777187] sm:text-xs">{item.label}</p>
                <span className={`grid size-8 shrink-0 place-items-center rounded-xl text-xs font-black ${item.tone}`}>{item.symbol}</span>
              </div>
              <p className={`mt-3 truncate text-[25px] font-extrabold leading-none tracking-tight ${item.number}`}>{statsLoading||item.value===undefined?'…':item.value}</p>
              <p className="mt-2 flex items-center gap-1 text-[10px] font-bold text-[#7043c5] sm:text-[11px]"><span>{item.hint}</span><span aria-hidden="true" className="transition-transform group-hover:translate-x-1">→</span></p>
            </Link>)}
          </div>
        </div>

        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(270px,0.85fr)]">
          <section className="min-w-0 overflow-hidden rounded-2xl border border-[#e9e4f1] bg-white shadow-[0_4px_16px_rgba(39,24,70,0.035)]" aria-labelledby="upcoming-title">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#f0edf4] px-4 py-4 sm:px-5">
              <div>
                <h2 id="upcoming-title" className="text-base font-extrabold tracking-tight text-[#262238]">Próximos eventos</h2>
                <p className="mt-1 text-xs text-[#777187]">Suas próximas locações em ordem de data.</p>
              </div>
              <Link href="/app/calendar/" className="rounded-xl px-3 py-2 text-xs font-extrabold text-[#7043c5] transition hover:bg-[#f3edff]">Ver agenda <span aria-hidden="true">→</span></Link>
            </div>
            {statsLoading?<div className="space-y-3 p-5" aria-label="Carregando agenda"><div className="h-14 animate-pulse rounded-xl bg-[#f5f3f8]" /><div className="h-14 animate-pulse rounded-xl bg-[#f5f3f8]" /></div>:recentRentals.length?<ul className="divide-y divide-[#f1eef5] px-4 sm:px-5">
              {recentRentals.map(rental=><li key={rental.id} className="flex min-w-0 items-center gap-3 py-3.5">
                <div className="grid size-12 shrink-0 content-center justify-items-center rounded-xl bg-[#f5f0ff] text-[#7043c5]">
                  <span className="text-lg font-extrabold leading-none">{new Date(`${rental.start_date}T00:00:00`).toLocaleDateString('pt-BR',{day:'2-digit'})}</span>
                  <span className="mt-1 text-[9px] font-extrabold uppercase tracking-wider">{new Date(`${rental.start_date}T00:00:00`).toLocaleDateString('pt-BR',{month:'short'}).replace('.','')}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-[#262238]">Locação · {rental.customer_name}</p>
                  <p className="mt-1 text-xs text-[#777187]">#{rental.rental_number} · {formatDate(rental.start_date)}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${rental.status==='confirmed'?'bg-emerald-50 text-emerald-700':rental.status==='in_progress'?'bg-blue-50 text-blue-700':'bg-amber-50 text-amber-700'}`}>{rentalStatus(rental.status)}</span>
                  <span className="text-xs font-extrabold text-[#393348]">{formatCurrency(Number(rental.total_amount)||0)}</span>
                  <span className="text-[10px] font-semibold text-emerald-700">Sinal pago: {formatCurrency(Number(rental.deposit_paid)||0)}</span>
                </div>
              </li>)}
            </ul>:<div className="px-5 py-9 text-center">
              <span className="mx-auto grid size-11 place-items-center rounded-2xl bg-[#f3edff] text-xl text-[#7043c5]" aria-hidden="true">▦</span>
              <p className="mt-3 text-sm font-bold text-[#393348]">Agenda livre por enquanto</p>
              <p className="mt-1 text-xs text-[#777187]">Quando houver novas locações, elas aparecerão aqui.</p>
              <Link href="/app/rentals/" className="mt-4 inline-flex rounded-xl bg-[#7043c5] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#5931a8]">Cadastrar locação</Link>
            </div>}
          </section>

          <div className="space-y-4">
            <section className="rounded-2xl border border-[#e9e4f1] bg-white p-4 shadow-[0_4px_16px_rgba(39,24,70,0.035)] sm:p-5" aria-labelledby="quick-title">
              <h2 id="quick-title" className="text-base font-extrabold tracking-tight text-[#262238]">Acesso rápido</h2>
              <p className="mt-1 text-xs text-[#777187]">Atalhos para tarefas frequentes.</p>
              <div className="mt-4 grid grid-cols-2 gap-2.5">
                {[{label:'Nova locação',href:'/app/rentals/',symbol:'＋',desc:'Registrar evento'},{label:'Novo orçamento',href:'/app/quotes/',symbol:'▤',desc:'Enviar proposta'},{label:'Novo cliente',href:'/app/customers/',symbol:'♙',desc:'Adicionar contato'},{label:'Abrir agenda',href:'/app/calendar/',symbol:'▦',desc:'Ver calendário'}].map(item=><Link key={item.label} href={item.href} className="group min-w-0 rounded-xl border border-[#eeeaf4] bg-[#fcfbfe] p-3 transition hover:border-[#d6c7ef] hover:bg-[#f8f5ff]">
                  <span className="grid size-8 place-items-center rounded-lg bg-[#f0e9ff] text-lg font-bold text-[#7043c5]">{item.symbol}</span>
                  <span className="mt-2 block text-xs font-extrabold text-[#393348]">{item.label}</span>
                  <span className="mt-0.5 block text-[10px] text-[#777187]">{item.desc}</span>
                </Link>)}
              </div>
            </section>

          </div>
        </div>
      </section>
    </AppShell>
  );
}
