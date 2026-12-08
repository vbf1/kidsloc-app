'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '../../../components/app-shell';
import { WorkspaceModuleTabs } from '../../../components/workspace-module-tabs';
import { SelectField } from '../../../components/ui/select-field';
import { supabase } from '../../../lib/supabase';
import { clearWorkspaceSessionCache, getWorkspaceSessionCache, setWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type Role = 'admin' | 'staff';
type Workspace = { userId: string; email: string; companyName: string; companyId: string; role: Role };
type Customer = { id: string; name: string; phone: string | null };
type Rental = { id: string; rental_number: number; customer_id: string | null; start_date: string; start_time: string | null; status: string; delivery_address: string | null };
type Schedule = { id: string; rental_id: string; recipient_name: string; recipient_phone: string; message_body: string; scheduled_at: string; status: 'pending' | 'opened' | 'sent' | 'cancelled'; opened_at: string | null; sent_at: string | null };

const field = 'w-full rounded-xl border border-[#e6e1ed] bg-white px-3.5 py-3 text-sm text-[#302a3d] outline-none transition focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100';
const primary = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-[#7043c5] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#5931a8] disabled:cursor-not-allowed disabled:opacity-50';
const secondary = 'inline-flex min-h-10 items-center justify-center rounded-xl border border-purple-200 px-3 py-2 text-sm font-semibold text-[#6840bd] transition hover:bg-purple-50 disabled:opacity-50';
const today = () => { const date = new Date(); return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-'); };
const dateTimeInput = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-') + 'T' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
const labelDate = (value: string) => new Date(value + 'T00:00:00').toLocaleDateString('pt-BR');
const labelDateTime = (value: string) => new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export default function MessageSchedulesPage() {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [premium, setPremium] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rentals, setRentals] = useState<Rental[]>([]);
  const [customers, setCustomers] = useState<Record<string, Customer>>({});
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [rentalId, setRentalId] = useState('');
  const [scheduledAt, setScheduledAt] = useState(() => dateTimeInput(new Date(Date.now() + 24 * 60 * 60 * 1000)));
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [nowIso, setNowIso] = useState('');

  // Capture the clock after mount so rendering remains deterministic.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setNowIso(new Date().toISOString()); }, []);

  const load = useCallback(async (companyId: string) => {
    if (!supabase) throw new Error('Banco de dados não configurado.');
    const [rentalResult, customerResult, scheduleResult] = await Promise.all([
      supabase.from('rentals').select('id,rental_number,customer_id,start_date,start_time,status,delivery_address').eq('company_id', companyId).in('status', ['pending', 'confirmed', 'ongoing']).gte('start_date', today()).order('start_date').order('start_time'),
      supabase.from('customers').select('id,name,phone').eq('company_id', companyId).order('name'),
      supabase.from('customer_message_schedules').select('id,rental_id,recipient_name,recipient_phone,message_body,scheduled_at,status,opened_at,sent_at').eq('company_id', companyId).order('scheduled_at', { ascending: true }),
    ]);
    if (rentalResult.error) throw rentalResult.error;
    if (customerResult.error) throw customerResult.error;
    if (scheduleResult.error) throw scheduleResult.error;
    setRentals((rentalResult.data ?? []) as Rental[]);
    setCustomers(Object.fromEntries(((customerResult.data ?? []) as Customer[]).map((customer) => [customer.id, customer])));
    setSchedules((scheduleResult.data ?? []) as Schedule[]);
  }, []);

  useEffect(() => {
    let active = true;
    async function initialize() {
      if (!supabase) throw new Error('Banco de dados não configurado.');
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
      const { data: status, error: statusError } = await supabase.rpc('get_company_subscription_status', { p_company_id: next.companyId });
      if (statusError) throw statusError;
      const row = Array.isArray(status) ? status[0] : status;
      const hasPremium = row?.premium_access === true;
      setPremium(hasPremium);
      if (hasPremium) await load(next.companyId);
      setLoading(false);
    }
    void initialize().catch((cause) => { if (active) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os lembretes.'); setLoading(false); } });
    return () => { active = false; };
  }, [router, load]);

  const pending = useMemo(() => schedules.filter((item) => ['pending', 'opened'].includes(item.status)), [schedules]);
  const selectedRental = rentals.find((rental) => rental.id === rentalId);
  const selectedCustomer = selectedRental?.customer_id ? customers[selectedRental.customer_id] : undefined;

  function chooseRental(value: string) {
    setRentalId(value);
    const rental = rentals.find((row) => row.id === value);
    const customer = rental?.customer_id ? customers[rental.customer_id] : undefined;
    if (rental && customer) {
      setMessage('Olá, ' + customer.name + '! Tudo bem? 😊 Passando para lembrar que sua locação está programada para ' + labelDate(rental.start_date) + (rental.start_time ? ', às ' + rental.start_time.slice(0, 5) : '') + '. Qualquer dúvida, estamos à disposição!');
    }
  }

  async function scheduleMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !workspace || !selectedRental || !selectedCustomer?.phone || !message.trim() || saving) return;
    setSaving(true); setError(''); setNotice('');
    const { error: insertError } = await supabase.from('customer_message_schedules').insert({
      company_id: workspace.companyId, rental_id: selectedRental.id,
      recipient_name: selectedCustomer.name, recipient_phone: selectedCustomer.phone,
      message_body: message.trim(), scheduled_at: new Date(scheduledAt).toISOString(),
      created_by: workspace.userId,
    });
    if (insertError) setError(insertError.message);
    else { setRentalId(''); setMessage(''); setNotice('Lembrete de mensagem agendado.'); await load(workspace.companyId); }
    setSaving(false);
  }

  function whatsappUrl(item: Schedule) {
    const rawPhone = item.recipient_phone.replace(/\D/g, '');
    const phone = rawPhone.length === 10 || rawPhone.length === 11 ? '55' + rawPhone : rawPhone;
    if (!phone) return '';
    return 'https://wa.me/' + phone + '?text=' + encodeURIComponent(item.message_body);
  }

  async function updateStatus(item: Schedule, status: Schedule['status']) {
    if (!supabase || !workspace) return;
    setError(''); setNotice('');
    const payload = status === 'opened'
      ? { status, opened_at: new Date().toISOString() }
      : status === 'sent'
        ? { status, sent_at: new Date().toISOString() }
        : { status };
    const { error: updateError } = await supabase.from('customer_message_schedules').update(payload).eq('id', item.id).eq('company_id', workspace.companyId);
    if (updateError) setError(updateError.message);
    else { setNotice(status === 'sent' ? 'Mensagem marcada como enviada.' : 'Lembrete atualizado.'); await load(workspace.companyId); }
  }

  async function signOut() { if (supabase) { await supabase.auth.signOut(); router.push('/login/'); } }
  if (loading) return <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6"><header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-purple-500">KidsLoc Premium</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#262238] sm:text-3xl">Mensagens programadas</h1><p className="mt-1 text-sm text-[#777187]">Programe contatos e receba um lembrete push em até 10 minutos após o horário agendado, se as notificações do aparelho estiverem habilitadas.</p></div></header><p role="status" className="rounded-xl border border-purple-100 bg-white px-4 py-3 text-sm text-gray-500">Atualizando informações...</p><div className="h-36 animate-pulse rounded-2xl bg-white"/><div className="h-44 animate-pulse rounded-2xl bg-white"/></main>;
  if (!workspace) return <main className="p-6"><p role="alert">{error || 'Não foi possível abrir sua empresa.'}</p></main>;

  return <AppShell companyName={workspace.companyName} email={workspace.email} role={workspace.role} companyId={workspace.companyId} basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={false} onSignOut={signOut}>
    <div className="mx-auto w-full max-w-5xl space-y-5 pb-10">
      <WorkspaceModuleTabs ariaLabel="Comunicação com clientes" items={[{ label: "Mensagens", href: "/app/communications/" }, { label: "Agendamentos", href: "/app/message-schedules/" }, { label: "Retornos de orçamentos", href: "/app/followups/" }]} />
      <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-purple-500">KidsLoc Premium</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#262238] sm:text-3xl">Mensagens programadas</h1><p className="mt-1 text-sm text-[#777187]">Programe contatos e receba um lembrete push em até 10 minutos após o horário agendado, se as notificações do aparelho estiverem habilitadas.</p></div><Link href="/app/communications/" className={secondary}>Modelos de mensagens</Link></header>
      {!premium ? <section className="rounded-2xl border border-purple-100 bg-white p-6"><h2 className="font-bold text-gray-900">Recurso do Plano Premium</h2><p className="mt-2 text-sm text-gray-600">A fila de mensagens programadas está disponível no Premium.</p><Link className={primary + ' mt-4'} href="/app/plans/">Conhecer o Premium</Link></section> : <>
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">O KidsLoc envia um lembrete push para quem agendou o contato e prepara a mensagem. O envio pelo WhatsApp ainda é confirmado por você; disparos automáticos exigem integração oficial com um provedor WhatsApp Business.</p>
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
        <form onSubmit={scheduleMessage} className="grid gap-3 rounded-2xl border border-purple-100 bg-white p-4 shadow-sm sm:grid-cols-2 sm:p-5">
          <div className="sm:col-span-2"><h2 className="font-bold text-gray-900">Agendar mensagem para um cliente</h2></div>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">Locação<SelectField ariaLabel="Locação" className="mt-1" value={rentalId} onChange={chooseRental} options={[{ value: '', label: 'Selecione uma locação futura' }, ...rentals.map((rental) => ({ value: rental.id, label: '#' + rental.rental_number + ' · ' + (customers[rental.customer_id ?? '']?.name ?? 'Cliente') + ' · ' + labelDate(rental.start_date) }))]} /></label>
          <label className="text-sm font-semibold text-gray-700">Data e horário do lembrete<input className={field + ' mt-1'} type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} required /></label>
          <label className="text-sm font-semibold text-gray-700">Destinatário<input className={field + ' mt-1'} value={selectedCustomer?.name ?? ''} readOnly placeholder="Selecione uma locação" /></label>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">Mensagem<textarea className={field + ' mt-1 min-h-32'} value={message} onChange={(event) => setMessage(event.target.value)} maxLength={4000} required placeholder="Escreva a mensagem que será preparada no WhatsApp." /></label>
          <div className="sm:col-span-2"><button className={primary} type="submit" disabled={saving || !selectedRental || !selectedCustomer?.phone || !message.trim()}>{saving ? 'Agendando...' : 'Agendar lembrete'}</button>{selectedCustomer && !selectedCustomer.phone && <p className="mt-2 text-xs text-amber-700">Este cliente não possui telefone cadastrado.</p>}</div>
        </form>
        <section className="space-y-3"><div className="flex items-center justify-between gap-3"><h2 className="font-bold text-gray-900">Fila de mensagens</h2><span className="text-xs text-gray-500">{pending.length} pendente(s)</span></div>
          {pending.length ? pending.map((item) => {
            const overdue = Boolean(nowIso) && new Date(item.scheduled_at).getTime() <= new Date(nowIso).getTime();
            const url = whatsappUrl(item);
            return <article key={item.id} className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-purple-100 bg-white p-4 shadow-sm"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="text-xs font-bold text-purple-600">{item.recipient_name}</span><span className={'rounded-full px-2 py-1 text-[10px] font-bold ' + (overdue ? 'bg-amber-50 text-amber-800' : 'bg-blue-50 text-blue-700')}>{overdue ? 'Lembrete devido' : 'Programada'}</span><span className="text-[10px] text-gray-500">{item.status === 'opened' ? 'WhatsApp aberto' : 'Aguardando horário'}</span></div><p className="mt-1 text-xs text-gray-500">{labelDateTime(item.scheduled_at)}</p><details className="mt-2 text-xs text-gray-500"><summary className="cursor-pointer font-semibold text-[#6840bd]">Ver conteúdo da mensagem</summary><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-5 text-gray-700">{item.message_body}</p></details></div><div className="flex flex-wrap gap-2">{url && <a className={secondary} href={url} target="_blank" rel="noopener noreferrer" onClick={() => void updateStatus(item, 'opened')}>Abrir WhatsApp</a>}<button type="button" className={primary} onClick={() => void updateStatus(item, 'sent')}>Marcar enviada</button><button type="button" className={secondary} onClick={() => void updateStatus(item, 'cancelled')}>Cancelar</button></div></article>;
          }) : <div className="rounded-2xl border border-dashed border-purple-200 bg-white p-8 text-center text-sm text-gray-500">Nenhuma mensagem programada. Crie um lembrete acima para não esquecer o contato com seus clientes.</div>}
        </section>
      </>}
    </div>
  </AppShell>;
}
