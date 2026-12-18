'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '../../../components/app-shell';
import { SelectField } from '../../../components/ui/select-field';
import { supabase } from '../../../lib/supabase';
import { hasModuleData, setModuleData, useModuleData } from '../../../lib/module-data-cache';
import { useCompanyRealtimeRefresh } from '../../../lib/use-company-realtime';
import { clearWorkspaceSessionCache, getWorkspaceSessionCache, setWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type Role = 'admin' | 'staff';
type Workspace = { userId: string; email: string; companyName: string; companyId: string; role: Role };
type Rental = { id: string; rental_number: number; customer_id: string | null; start_date: string; end_date: string; start_time: string | null; end_time: string | null; status: string; delivery_address: string | null; delivery_method: string };
type Customer = { id: string; name: string; phone: string | null };
type Stop = { id: string; rental_id: string; stop_type: 'delivery' | 'pickup'; position: number; status: 'pending' | 'in_progress' | 'completed' | 'skipped'; scheduled_time: string | null; address_snapshot: string; customer_name_snapshot: string; customer_phone_snapshot: string | null; notes: string | null; completed_at: string | null };
type Run = { id: string; service_date: string; title: string; status: 'planned' | 'in_progress' | 'completed' | 'cancelled'; notes: string | null; delivery_run_stops: Stop[] };

const input = 'w-full rounded-xl border border-[#e6e1ed] bg-white px-3.5 py-3 text-sm text-[#302a3d] outline-none transition focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100';
const primary = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-[#7043c5] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#5931a8] disabled:cursor-not-allowed disabled:opacity-50';
const secondary = 'inline-flex min-h-10 items-center justify-center rounded-xl border border-purple-200 px-3 py-2 text-sm font-semibold text-[#6840bd] transition hover:bg-purple-50 disabled:opacity-50';
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'); };
const dateLabel = (value: string) => new Date(value + 'T00:00:00').toLocaleDateString('pt-BR');
const statusLabel: Record<Run['status'], string> = { planned: 'Planejada', in_progress: 'Em andamento', completed: 'Concluída', cancelled: 'Cancelada' };

export default function LogisticsPage() {
  const router = useRouter();
  const cachedWorkspace = getWorkspaceSessionCache();
  const initialWorkspace: Workspace | null = cachedWorkspace?.companyId ? {
    userId: cachedWorkspace.userId, email: cachedWorkspace.email, companyName: cachedWorkspace.companyName,
    companyId: cachedWorkspace.companyId, role: cachedWorkspace.role as Role,
  } : null;
  const [workspace, setWorkspace] = useState<Workspace | null>(initialWorkspace);
  const workspaceScope = workspace ? `${workspace.userId}:${workspace.companyId}` : '';
  const [loading, setLoading] = useState(!hasModuleData('logistics', workspaceScope));
  const [premium, setPremium] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [runs, setRuns] = useModuleData<Run[]>('logistics', 'runs', workspaceScope, []);
  const [rentals, setRentals] = useModuleData<Rental[]>('logistics', 'rentals', workspaceScope, []);
  const [customers, setCustomers] = useModuleData<Record<string, Customer>>('logistics', 'customers', workspaceScope, {});
  const [serviceDate, setServiceDate] = useState(today());
  const [title, setTitle] = useState('Rota do dia');
  const [selectedRentalId, setSelectedRentalId] = useState('');
  const [stopType, setStopType] = useState<'delivery' | 'pickup'>('delivery');
  const [selectedRunId, setSelectedRunId] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async (companyId: string) => {
    if (!supabase) throw new Error('Banco de dados não configurado.');
    const [runResult, rentalResult, customerResult] = await Promise.all([
      supabase.from('delivery_runs').select('id,service_date,title,status,notes,delivery_run_stops(id,rental_id,stop_type,position,status,scheduled_time,address_snapshot,customer_name_snapshot,customer_phone_snapshot,notes,completed_at)').eq('company_id', companyId).order('service_date', { ascending: true }).order('created_at', { ascending: false }),
      supabase.from('rentals').select('id,rental_number,customer_id,start_date,end_date,start_time,end_time,status,delivery_address,delivery_method').eq('company_id', companyId).in('status', ['pending', 'confirmed', 'ongoing']).gte('end_date', today()).order('start_date').order('start_time'),
      supabase.from('customers').select('id,name,phone').eq('company_id', companyId).order('name'),
    ]);
    if (runResult.error) throw runResult.error;
    if (rentalResult.error) throw rentalResult.error;
    if (customerResult.error) throw customerResult.error;
    const runRows = (runResult.data ?? []).map((row) => ({ ...row, delivery_run_stops: [...(row.delivery_run_stops ?? [])].sort((a, b) => a.position - b.position) })) as Run[];
    const rentalRows = (rentalResult.data ?? []) as Rental[];
    const customerMap = Object.fromEntries(((customerResult.data ?? []) as Customer[]).map((customer) => [customer.id, customer]));
    const currentWorkspace = getWorkspaceSessionCache();
    const scope = currentWorkspace?.companyId === companyId ? `${currentWorkspace.userId}:${currentWorkspace.companyId}` : '';
    setModuleData('logistics', 'runs', scope, runRows);
    setModuleData('logistics', 'rentals', scope, rentalRows);
    setModuleData('logistics', 'customers', scope, customerMap);
    setRuns(runRows);
    setRentals(rentalRows);
    setCustomers(customerMap);
  }, []);

  useCompanyRealtimeRefresh(workspace?.companyId, ['delivery_runs', 'delivery_run_stops', 'rentals', 'customers'], () => {
    if (workspace?.companyId && premium) void load(workspace.companyId);
  });

  useEffect(() => {
    let active = true;
    async function initialize() {
      if (!supabase) { setError('Banco de dados não configurado.'); setLoading(false); return; }
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) { clearWorkspaceSessionCache(); router.replace('/login/'); return; }
      const cached = getWorkspaceSessionCache();
      let next: Workspace;
      if (cached?.userId === user.id && cached.companyId) {
        next = { userId: user.id, email: user.email ?? cached.email, companyName: cached.companyName, companyId: cached.companyId, role: cached.role as Role };
      } else {
        const { data, error: memberError } = await supabase.from('company_members').select('company_id,role,companies(name)').eq('user_id', user.id).limit(1).maybeSingle();
        if (memberError || !data) throw memberError ?? new Error('Sua conta ainda não está vinculada a uma empresa.');
        const company = Array.isArray(data.companies) ? data.companies[0] : data.companies;
        next = { userId: user.id, email: user.email ?? '', companyName: company?.name ?? 'Minha empresa', companyId: data.company_id, role: data.role as Role };
        setWorkspaceSessionCache({ userId: user.id, email: next.email, companyName: next.companyName, companyId: next.companyId, role: next.role });
      }
      if (!active) return;
      setWorkspace(next);
      setLoading(!hasModuleData('logistics', `${next.userId}:${next.companyId}`));
      const { data: status, error: statusError } = await supabase.rpc('get_company_subscription_status', { p_company_id: next.companyId });
      if (statusError) throw statusError;
      const subscription = Array.isArray(status) ? status[0] : status;
      if (!active) return;
      setPremium(subscription?.premium_access === true);
      if (subscription?.premium_access === true) await load(next.companyId);
      setLoading(false);
    }
    void initialize().catch((cause) => { if (active) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar a logística.'); setLoading(false); } });
    return () => { active = false; };
  }, [router, load]);

  const availableRentals = useMemo(() => rentals.filter((rental) => (stopType === 'delivery' ? rental.start_date >= today() : rental.end_date >= today()) && !runs.some((run) => run.status !== 'cancelled' && run.delivery_run_stops.some((stop) => stop.rental_id === rental.id && stop.stop_type === stopType && stop.status !== 'skipped'))), [rentals, runs, stopType]);

  async function addStop(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !workspace || !selectedRentalId || saving) return;
    setSaving(true); setError(''); setNotice('');
    try {
      let runId = selectedRunId;
      if (!runId) {
        const { data: created, error: createError } = await supabase.from('delivery_runs').insert({
          company_id: workspace.companyId, service_date: serviceDate, title: title.trim() || 'Rota do dia',
          created_by: workspace.userId,
        }).select('id').single();
        if (createError) throw createError;
        runId = created.id;
      }
      const rental = rentals.find((row) => row.id === selectedRentalId);
      if (!rental) throw new Error('Selecione uma locação válida.');
      const customer = rental.customer_id ? customers[rental.customer_id] : undefined;
      const currentRun = runs.find((run) => run.id === runId);
      const nextPosition = (currentRun?.delivery_run_stops.length ?? 0) + 1;
      const { error: stopError } = await supabase.from('delivery_run_stops').insert({
        company_id: workspace.companyId, delivery_run_id: runId, rental_id: rental.id,
        stop_type: stopType, position: nextPosition, scheduled_time: stopType === 'delivery' ? rental.start_time : rental.end_time,
        address_snapshot: rental.delivery_address ?? '', customer_name_snapshot: customer?.name ?? 'Cliente',
        customer_phone_snapshot: customer?.phone ?? null,
      });
      if (stopError) throw stopError;
      setSelectedRentalId('');
      setSelectedRunId(runId);
      setNotice('Parada adicionada à rota.');
      await load(workspace.companyId);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível adicionar a parada.');
    } finally { setSaving(false); }
  }

  async function moveStop(run: Run, stop: Stop, direction: 'up' | 'down') {
    if (!supabase || !workspace) return;
    setError(''); setNotice('');
    const { error: moveError } = await supabase.rpc('move_delivery_run_stop', {
      p_stop_id: stop.id, p_direction: direction,
    });
    if (moveError) { setError(moveError.message); return; }
    setNotice('Ordem das paradas atualizada.');
    await load(workspace.companyId);
  }

  async function updateStop(run: Run, stop: Stop, status: Stop['status']) {
    if (!supabase || !workspace) return;
    setError(''); setNotice('');
    const { error: updateError } = await supabase.from('delivery_run_stops').update({
      status, completed_at: status === 'completed' ? new Date().toISOString() : null,
    }).eq('id', stop.id).eq('company_id', workspace.companyId);
    if (updateError) { setError(updateError.message); return; }
    await load(workspace.companyId);
  }

  async function updateRun(run: Run, status: Run['status']) {
    if (!supabase || !workspace) return;
    setError(''); setNotice('');
    const { error: updateError } = await supabase.from('delivery_runs').update({ status }).eq('id', run.id).eq('company_id', workspace.companyId);
    if (updateError) { setError(updateError.message); return; }
    await load(workspace.companyId);
  }

  function mapsUrl(run: Run) {
    const addresses = run.delivery_run_stops.filter((stop) => stop.address_snapshot.trim()).map((stop) => stop.address_snapshot.trim());
    if (!addresses.length) return '';
    const params = new URLSearchParams({ api: '1', travelmode: 'driving', destination: addresses[addresses.length - 1] });
    if (addresses.length > 1) params.set('waypoints', addresses.slice(0, -1).join('|'));
    return 'https://www.google.com/maps/dir/?' + params.toString();
  }

  async function signOut() { if (supabase) { await supabase.auth.signOut(); router.push('/login/'); } }

  if (loading) return <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6"><header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-purple-500">KidsLoc Premium</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#262238] sm:text-3xl">Logística e rotas</h1><p className="mt-1 text-sm text-[#777187]">Organize entregas e retiradas por dia, acompanhe cada parada e abra o trajeto no Google Maps.</p></div></header><p role="status" className="rounded-xl border border-purple-100 bg-white px-4 py-3 text-sm text-gray-500">Atualizando informações...</p><div className="grid gap-4 lg:grid-cols-2"><div className="h-40 animate-pulse rounded-2xl bg-white"/><div className="h-40 animate-pulse rounded-2xl bg-white"/></div></main>;
  if (!workspace) return <main className="mx-auto max-w-xl p-6"><p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error || 'Não foi possível abrir sua empresa.'}</p></main>;

  return <AppShell companyName={workspace.companyName} email={workspace.email} role={workspace.role} companyId={workspace.companyId} basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={false} onSignOut={signOut}>
    <div className="mx-auto w-full max-w-6xl space-y-5 pb-10">
      <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-purple-500">KidsLoc Premium</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#262238] sm:text-3xl">Logística e rotas</h1><p className="mt-1 text-sm text-[#777187]">Organize entregas e retiradas por dia, acompanhe cada parada e abra o trajeto no Google Maps.</p></div><div className="flex flex-wrap gap-2"><a href="https://kidsloc-apresentacao.vercel.app/" target="_blank" rel="noopener noreferrer" className={secondary}>Conheça o KidsLoc</a><Link href="/app/calendar/" className={secondary}>Ver agenda</Link></div></header>
      {!premium ? <section className="rounded-2xl border border-purple-100 bg-white p-6 shadow-sm"><h2 className="text-lg font-bold text-gray-900">Recurso do Plano Premium</h2><p className="mt-2 text-sm leading-6 text-gray-600">A organização de rotas está disponível no Premium. O restante do KidsLoc continua funcionando normalmente no plano Gratuito.</p><Link href="/app/plans/" className={primary + ' mt-4'}>Conhecer o Premium</Link></section> : <>
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
        <form onSubmit={addStop} className="grid gap-3 rounded-2xl border border-purple-100 bg-white p-4 shadow-sm sm:grid-cols-2 sm:p-5">
          <div className="sm:col-span-2"><h2 className="font-bold text-gray-900">Adicionar entrega ou retirada</h2><p className="mt-1 text-xs text-gray-500">Crie uma rota ou acrescente uma parada a uma rota existente.</p></div>
          <label className="text-sm font-semibold text-gray-700">Data da rota<input className={input + ' mt-1'} type="date" value={serviceDate} onChange={(event) => setServiceDate(event.target.value)} required /></label>
          <label className="text-sm font-semibold text-gray-700">Nome da rota<input className={input + ' mt-1'} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} placeholder="Ex.: Entregas da manhã" /></label>
          <label className="text-sm font-semibold text-gray-700">Rota existente (opcional)<SelectField ariaLabel="Rota existente" className="mt-1" value={selectedRunId} onChange={setSelectedRunId} options={[{ value: '', label: 'Criar nova rota' }, ...runs.filter((run) => run.service_date === serviceDate && run.status !== 'completed' && run.status !== 'cancelled').map((run) => ({ value: run.id, label: run.title }))]} /></label>
          <label className="text-sm font-semibold text-gray-700">Tipo de parada<SelectField ariaLabel="Tipo de parada" className="mt-1" value={stopType} onChange={(value) => setStopType(value as 'delivery' | 'pickup')} options={[{ value: 'delivery', label: 'Entrega' }, { value: 'pickup', label: 'Retirada' }]} /></label>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">Locação<SelectField ariaLabel="Locação" className="mt-1" value={selectedRentalId} onChange={setSelectedRentalId} options={[{ value: '', label: 'Selecione uma locação ativa ou futura' }, ...availableRentals.map((rental) => ({ value: rental.id, label: `#${rental.rental_number} · ${customers[rental.customer_id ?? '']?.name ?? 'Cliente'} · ${dateLabel(stopType === 'delivery' ? rental.start_date : rental.end_date)}` }))]} /></label>
          <div className="sm:col-span-2"><button className={primary} type="submit" disabled={saving || !selectedRentalId}>{saving ? 'Salvando...' : 'Adicionar parada à rota'}</button></div>
        </form>
        <section className="space-y-3"><div className="flex items-center justify-between gap-3"><h2 className="font-bold text-gray-900">Rotas programadas</h2><span className="text-xs text-gray-500">{runs.length} rota(s)</span></div>
          {runs.length ? runs.map((run) => {
            const completed = run.delivery_run_stops.filter((stop) => stop.status === 'completed').length;
            const url = mapsUrl(run);
            return <article key={run.id} className="overflow-hidden rounded-2xl border border-purple-100 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-4"><div><p className="text-xs font-semibold text-purple-600">{dateLabel(run.service_date)} · {completed}/{run.delivery_run_stops.length} paradas concluídas</p><h3 className="mt-1 text-lg font-extrabold text-gray-900">{run.title}</h3><span className="mt-1 inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{statusLabel[run.status]}</span></div><div className="flex flex-wrap gap-2">{url && <a className={secondary} href={url} target="_blank" rel="noopener noreferrer">Abrir trajeto no Maps</a>}<SelectField ariaLabel="Status da rota" value={run.status} onChange={(value) => void updateRun(run, value as Run['status'])} options={[{ value: 'planned', label: 'Planejada' }, { value: 'in_progress', label: 'Em andamento' }, { value: 'completed', label: 'Concluída' }, { value: 'cancelled', label: 'Cancelada' }]} /></div></div>
              <ol className="divide-y divide-gray-100">{run.delivery_run_stops.map((stop) => <li key={stop.id} className="flex flex-wrap items-start justify-between gap-3 p-4"><div className="min-w-0 flex-1"><p className="text-xs font-bold uppercase tracking-wide text-purple-600">Parada {stop.position} · {stop.stop_type === 'delivery' ? 'Entrega' : 'Retirada'} {stop.scheduled_time ? '· ' + stop.scheduled_time.slice(0, 5) : ''}</p><p className="mt-1 font-semibold text-gray-900">{stop.customer_name_snapshot} · Locação #{rentals.find((rental) => rental.id === stop.rental_id)?.rental_number ?? '—'}</p><details className="mt-1 text-xs text-gray-500"><summary className="cursor-pointer font-semibold text-[#6840bd]">Ver endereço e contato</summary><p className="mt-2 break-words text-sm text-gray-600">{stop.address_snapshot || 'Endereço não informado'}</p>{stop.customer_phone_snapshot && <a className="mt-1 inline-block text-xs font-semibold text-[#6840bd]" href={'https://wa.me/' + stop.customer_phone_snapshot.replace(/\D/g, '')} target="_blank" rel="noopener noreferrer">Contato pelo WhatsApp</a>}</details></div><div className="flex flex-wrap items-center gap-1"><button type="button" aria-label={'Mover parada ' + stop.position + ' para cima'} title="Mover para cima" disabled={stop.position === 1} onClick={() => void moveStop(run, stop, 'up')} className="rounded-lg border border-gray-200 px-2.5 py-2 text-xs font-bold text-gray-600 disabled:opacity-30">↑</button><button type="button" aria-label={'Mover parada ' + stop.position + ' para baixo'} title="Mover para baixo" disabled={stop.position === run.delivery_run_stops.length} onClick={() => void moveStop(run, stop, 'down')} className="rounded-lg border border-gray-200 px-2.5 py-2 text-xs font-bold text-gray-600 disabled:opacity-30">↓</button><SelectField ariaLabel={'Status da parada ' + stop.position} value={stop.status} onChange={(value) => void updateStop(run, stop, value as Stop['status'])} options={[{ value: 'pending', label: 'Pendente' }, { value: 'in_progress', label: 'Em andamento' }, { value: 'completed', label: 'Concluída' }, { value: 'skipped', label: 'Não realizada' }]} /></div></li>)}</ol>
              {!run.delivery_run_stops.length && <p className="p-4 text-sm text-gray-500">Esta rota ainda não possui paradas.</p>}
            </article>;
          }) : <div className="rounded-2xl border border-dashed border-purple-200 bg-white p-8 text-center text-sm text-gray-500">Nenhuma rota criada. Adicione a primeira entrega ou retirada acima.</div>}
        </section>
      </>}
    </div>
  </AppShell>;
}
