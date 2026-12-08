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
type Quote = { id: string; quote_number: number; customer_id: string | null; status: string; total_amount: number | string; event_date: string | null };
type Customer = { id: string; name: string; phone: string | null };
type Followup = { id: string; quote_id: string; follow_up_at: string; status: 'pending' | 'completed' | 'cancelled'; note: string | null; completed_at: string | null };

const field = 'w-full rounded-xl border border-[#e6e1ed] bg-white px-3.5 py-3 text-sm text-[#302a3d] outline-none transition focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100';
const primary = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-[#7043c5] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#5931a8] disabled:cursor-not-allowed disabled:opacity-50';
const secondary = 'inline-flex min-h-10 items-center justify-center rounded-xl border border-purple-200 px-3 py-2 text-sm font-semibold text-[#6840bd] transition hover:bg-purple-50 disabled:opacity-50';
const brl = (value: number | string) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value || 0));
const localInput = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-') + 'T' + String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
const followupLabel = (value: string) => new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export default function QuoteFollowupsPage() {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [premium, setPremium] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [customers, setCustomers] = useState<Record<string, Customer>>({});
  const [followups, setFollowups] = useState<Followup[]>([]);
  const [quoteId, setQuoteId] = useState('');
  const [followUpAt, setFollowUpAt] = useState(() => localInput(new Date(Date.now() + 24 * 60 * 60 * 1000)));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [nowIso, setNowIso] = useState('');

  // Capture the clock after mount so render stays deterministic.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setNowIso(new Date().toISOString()); }, []);

  const load = useCallback(async (companyId: string) => {
    if (!supabase) throw new Error('Banco de dados não configurado.');
    const [quoteResult, customerResult, followupResult] = await Promise.all([
      supabase.from('rental_quotes').select('id,quote_number,customer_id,status,total_amount,event_date').eq('company_id', companyId).in('status', ['sent', 'draft']).order('created_at', { ascending: false }),
      supabase.from('customers').select('id,name,phone').eq('company_id', companyId).order('name'),
      supabase.from('quote_followups').select('id,quote_id,follow_up_at,status,note,completed_at').eq('company_id', companyId).order('follow_up_at', { ascending: true }),
    ]);
    if (quoteResult.error) throw quoteResult.error;
    if (customerResult.error) throw customerResult.error;
    if (followupResult.error) throw followupResult.error;
    setQuotes((quoteResult.data ?? []) as Quote[]);
    setCustomers(Object.fromEntries(((customerResult.data ?? []) as Customer[]).map((customer) => [customer.id, customer])));
    setFollowups((followupResult.data ?? []) as Followup[]);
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
      const subscription = Array.isArray(status) ? status[0] : status;
      if (!active) return;
      setPremium(subscription?.premium_access === true);
      if (subscription?.premium_access === true) await load(next.companyId);
      setLoading(false);
    }
    void initialize().catch((cause) => { if (active) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os retornos.'); setLoading(false); } });
    return () => { active = false; };
  }, [router, load]);

  const pending = useMemo(() => followups.filter((item) => item.status === 'pending').sort((a, b) => a.follow_up_at.localeCompare(b.follow_up_at)), [followups]);
  const scheduledQuoteIds = useMemo(() => new Set(pending.map((item) => item.quote_id)), [pending]);
  const quotesWithoutFollowup = useMemo(() => quotes.filter((quote) => quote.status === 'sent' && !scheduledQuoteIds.has(quote.id)), [quotes, scheduledQuoteIds]);

  async function schedule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !workspace || !quoteId || saving) return;
    setSaving(true); setError(''); setNotice('');
    const { error: insertError } = await supabase.from('quote_followups').insert({
      company_id: workspace.companyId, quote_id: quoteId, follow_up_at: new Date(followUpAt).toISOString(),
      note: note.trim() || null, created_by: workspace.userId,
    });
    if (insertError) setError(insertError.message);
    else { setQuoteId(''); setNote(''); setNotice('Retorno agendado com sucesso.'); await load(workspace.companyId); }
    setSaving(false);
  }

  async function complete(item: Followup) {
    if (!supabase || !workspace) return;
    setError(''); setNotice('');
    const { error: updateError } = await supabase.from('quote_followups').update({ status: 'completed', completed_at: new Date().toISOString() }).eq('id', item.id).eq('company_id', workspace.companyId);
    if (updateError) setError(updateError.message);
    else { setNotice('Retorno marcado como concluído.'); await load(workspace.companyId); }
  }

  function whatsappLink(item: Followup) {
    const quote = quotes.find((row) => row.id === item.quote_id);
    const customer = quote?.customer_id ? customers[quote.customer_id] : undefined;
    const rawPhone = customer?.phone?.replace(/\D/g, '') ?? '';
    const phone = rawPhone.length === 10 || rawPhone.length === 11 ? '55' + rawPhone : rawPhone;
    if (!quote || !customer || !phone) return '';
    const message = 'Olá, ' + customer.name + '! Tudo bem? 😊 Passando para saber se conseguiu analisar o orçamento #' + quote.quote_number + ' no valor de ' + brl(quote.total_amount) + '. Se tiver alguma dúvida ou quiser ajustar algum detalhe, estamos à disposição para ajudar!';
    return 'https://wa.me/' + phone + '?text=' + encodeURIComponent(message);
  }

  async function signOut() { if (supabase) { await supabase.auth.signOut(); router.push('/login/'); } }

  if (loading) return <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6"><header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-purple-500">KidsLoc Premium</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#262238] sm:text-3xl">Recuperação de orçamentos</h1><p className="mt-1 text-sm text-[#777187]">Não deixe propostas sem retorno: programe contatos, receba lembretes push e acompanhe as oportunidades.</p></div></header><p role="status" className="rounded-xl border border-purple-100 bg-white px-4 py-3 text-sm text-gray-500">Atualizando informações...</p><div className="grid gap-4 lg:grid-cols-2"><div className="h-36 animate-pulse rounded-2xl bg-white"/><div className="h-36 animate-pulse rounded-2xl bg-white"/></div></main>;
  if (!workspace) return <main className="mx-auto max-w-xl p-6"><p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error || 'Não foi possível abrir sua empresa.'}</p></main>;

  return <AppShell companyName={workspace.companyName} email={workspace.email} role={workspace.role} companyId={workspace.companyId} basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={false} onSignOut={signOut}>
    <div className="mx-auto w-full max-w-5xl space-y-5 pb-10">
      <WorkspaceModuleTabs ariaLabel="Comunicação com clientes" items={[{ label: "Mensagens", href: "/app/communications/" }, { label: "Agendamentos", href: "/app/message-schedules/" }, { label: "Retornos de orçamentos", href: "/app/followups/" }]} />
      <header className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[.16em] text-purple-500">KidsLoc Premium</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#262238] sm:text-3xl">Recuperação de orçamentos</h1><p className="mt-1 text-sm text-[#777187]">Não deixe propostas sem retorno: programe contatos, receba lembretes push e acompanhe as oportunidades.</p></div><Link href="/app/quotes/" className={secondary}>Voltar aos orçamentos</Link></header>
      {!premium ? <section className="rounded-2xl border border-purple-100 bg-white p-6 shadow-sm"><h2 className="text-lg font-bold text-gray-900">Recurso do Plano Premium</h2><p className="mt-2 text-sm leading-6 text-gray-600">A recuperação de orçamentos está disponível no Premium. Seus orçamentos existentes continuam preservados.</p><Link href="/app/plans/" className={primary + ' mt-4'}>Conhecer o Premium</Link></section> : <>
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
        <div className="grid gap-3 sm:grid-cols-3"><article className="rounded-2xl border border-purple-100 bg-white p-4"><p className="text-xs font-semibold text-gray-500">Retornos pendentes</p><p className="mt-1 text-2xl font-extrabold text-gray-900">{pending.length}</p></article><article className="rounded-2xl border border-purple-100 bg-white p-4"><p className="text-xs font-semibold text-gray-500">Orçamentos enviados sem retorno agendado</p><p className="mt-1 text-2xl font-extrabold text-gray-900">{quotesWithoutFollowup.length}</p></article><article className="rounded-2xl border border-purple-100 bg-white p-4"><p className="text-xs font-semibold text-gray-500">Oportunidades em aberto</p><p className="mt-1 text-2xl font-extrabold text-gray-900">{quotes.filter((quote) => quote.status === 'sent').length}</p></article></div>
        <form onSubmit={schedule} className="grid gap-3 rounded-2xl border border-purple-100 bg-white p-4 shadow-sm sm:grid-cols-2 sm:p-5"><div className="sm:col-span-2"><h2 className="font-bold text-gray-900">Agendar novo retorno</h2><p className="mt-1 text-xs text-gray-500">O lembrete fica registrado na empresa e gera uma notificação push no horário previsto, se o aparelho estiver inscrito. O envio da mensagem continua sob seu controle pelo WhatsApp.</p></div>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">Orçamento<SelectField ariaLabel="Orçamento" className="mt-1" value={quoteId} onChange={setQuoteId} options={[{ value: '', label: 'Selecione um orçamento enviado' }, ...quotesWithoutFollowup.map((quote) => ({ value: quote.id, label: `#${quote.quote_number} · ${customers[quote.customer_id ?? '']?.name ?? 'Cliente'} · ${brl(quote.total_amount)}` }))]} /></label>
          <label className="text-sm font-semibold text-gray-700">Data e horário do retorno<input className={field + ' mt-1'} type="datetime-local" value={followUpAt} onChange={(event) => setFollowUpAt(event.target.value)} required /></label>
          <label className="text-sm font-semibold text-gray-700">Observação (opcional)<input className={field + ' mt-1'} value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} placeholder="Ex.: confirmar quantidade de brinquedos" /></label>
          <div className="sm:col-span-2"><button className={primary} type="submit" disabled={saving || !quoteId}>{saving ? 'Agendando...' : 'Agendar retorno'}</button></div>
        </form>
        <section className="space-y-3"><div className="flex items-center justify-between gap-3"><h2 className="font-bold text-gray-900">Acompanhamentos pendentes</h2><span className="text-xs text-gray-500">{pending.length} registro(s)</span></div>
          {pending.length ? pending.map((item) => {
            const quote = quotes.find((row) => row.id === item.quote_id);
            const customer = quote?.customer_id ? customers[quote.customer_id] : undefined;
            const overdue = Boolean(nowIso) && new Date(item.follow_up_at).getTime() < new Date(nowIso).getTime();
            const link = whatsappLink(item);
            return <article key={item.id} className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-purple-100 bg-white p-4 shadow-sm"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="text-xs font-bold text-purple-600">ORÇAMENTO #{quote?.quote_number ?? '—'}</span><span className={'rounded-full px-2 py-1 text-[10px] font-bold ' + (overdue ? 'bg-amber-50 text-amber-800' : 'bg-blue-50 text-blue-700')}>{overdue ? 'Retorno atrasado' : 'Agendado'}</span></div><h3 className="mt-1 font-semibold text-gray-900">{customer?.name ?? 'Cliente'}</h3><p className="mt-1 text-sm text-gray-600">{followupLabel(item.follow_up_at)} · {quote ? brl(quote.total_amount) : ''}</p>{item.note && <details className="mt-2 text-xs text-gray-500"><summary className="cursor-pointer font-semibold text-[#6840bd]">Ver observação</summary><p className="mt-1 whitespace-pre-wrap">{item.note}</p></details>}</div><div className="flex flex-wrap gap-2">{link ? <a className={secondary} href={link} target="_blank" rel="noopener noreferrer">Abrir WhatsApp</a> : <span className="self-center text-xs text-gray-400">Sem telefone cadastrado</span>}<button type="button" className={primary} onClick={() => void complete(item)}>Concluir</button></div></article>;
          }) : <div className="rounded-2xl border border-dashed border-purple-200 bg-white p-8 text-center text-sm text-gray-500">Nenhum retorno pendente. Você pode agendar um contato para os orçamentos enviados acima.</div>}
        </section>
      </>}
    </div>
  </AppShell>;
}
