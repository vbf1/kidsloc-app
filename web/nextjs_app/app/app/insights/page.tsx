'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '../../../components/app-shell';
import { supabase } from '../../../lib/supabase';
import { clearWorkspaceSessionCache, getWorkspaceSessionCache, setWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type Role = 'admin' | 'staff';
type Workspace = { email: string; companyName: string; companyId: string; role: Role };
type Insights = {
  revenue: number; expenses: number; openQuoteCount: number; openQuoteValue: number;
  rentals90d: number; saturdayRentals: number; openMaintenance: number;
  topProducts: { name: string; units: number }[]; idleProducts: string[];
  recommendations: { title: string; detail: string; href: string; action: string }[];
};
type PagedQuery<T> = { range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }> };
async function fetchAll<T>(query: PagedQuery<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await query.range(offset, offset + 499);
    if (error) throw error;
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < 500) return rows;
  }
}
const brl = (value: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);
const iso = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');

export default function InsightsPage() {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [premium, setPremium] = useState(false);
  const [error, setError] = useState('');
  const [insights, setInsights] = useState<Insights | null>(null);
  const [aiQuestion, setAiQuestion] = useState('Como posso melhorar meus resultados neste mês?');
  const [aiAnswer, setAiAnswer] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase) throw new Error('Banco de dados não configurado.');
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) { clearWorkspaceSessionCache(); router.replace('/login/'); return; }
      const cached = getWorkspaceSessionCache();
      let next: Workspace;
      if (cached?.userId === user.id && cached.companyId) {
        next = { email: user.email ?? cached.email, companyName: cached.companyName, companyId: cached.companyId, role: cached.role as Role };
      } else {
        const { data, error: memberError } = await supabase.from('company_members').select('company_id,role,companies(name)').eq('user_id', user.id).limit(1).maybeSingle();
        if (memberError || !data) throw memberError ?? new Error('Sua conta ainda não está vinculada a uma empresa.');
        const company = Array.isArray(data.companies) ? data.companies[0] : data.companies;
        next = { email: user.email ?? '', companyName: company?.name ?? 'Minha empresa', companyId: data.company_id, role: data.role as Role };
        setWorkspaceSessionCache({ userId: user.id, email: next.email, companyName: next.companyName, companyId: next.companyId, role: next.role });
      }
      if (!active) return;
      setWorkspace(next);
      const { data: subscription, error: subscriptionError } = await supabase.rpc('get_company_subscription_status', { p_company_id: next.companyId });
      if (subscriptionError) throw subscriptionError;
      const subscriptionRow = Array.isArray(subscription) ? subscription[0] : subscription;
      const hasPremium = subscriptionRow?.premium_access === true;
      setPremium(hasPremium);
      if (!hasPremium) { setLoading(false); return; }
      if (next.role !== 'admin') throw new Error('O painel de inteligência financeira está disponível apenas para administradores.');
      const now = new Date();
      const monthKey = iso(new Date(now.getFullYear(), now.getMonth(), 1)).slice(0, 7);
      const since90 = iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90));
      const [rentals, products, quotes, transactions, maintenance] = await Promise.all([
        fetchAll<{ id: string; start_date: string }>(supabase.from('rentals').select('id,start_date').eq('company_id', next.companyId).neq('status', 'cancelled').gte('start_date', since90).lte('start_date', iso(now)).order('start_date')),
        fetchAll<{ id: string; name: string }>(supabase.from('products').select('id,name').eq('company_id', next.companyId).eq('active', true).in('item_type', ['toy', 'machine']).order('name')),
        fetchAll<{ total_amount: number | string }>(supabase.from('rental_quotes').select('total_amount').eq('company_id', next.companyId).eq('status', 'sent')),
        fetchAll<{ transaction_type: string; amount: number | string; status: string; due_date: string | null; paid_at: string | null }>(supabase.from('financial_transactions').select('transaction_type,amount,status,due_date,paid_at').eq('company_id', next.companyId)),
        fetchAll<{ status: string }>(supabase.from('maintenance_records').select('status').eq('company_id', next.companyId).in('status', ['open', 'in_progress'])),
      ]);
      const rentalIds = rentals.map((rental) => rental.id);
      const items: { rental_id: string; product_id: string; quantity: number }[] = [];
      for (let index = 0; index < rentalIds.length; index += 300) {
        items.push(...await fetchAll(supabase.from('rental_items').select('rental_id,product_id,quantity').eq('company_id', next.companyId).in('rental_id', rentalIds.slice(index, index + 300))));
      }
      if (!active) return;
      const paid = transactions.filter((row) => row.status === 'paid' && (row.paid_at?.slice(0, 7) ?? row.due_date?.slice(0, 7)) === monthKey);
      const revenue = paid.filter((row) => row.transaction_type === 'income').reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const expenses = paid.filter((row) => row.transaction_type === 'expense').reduce((sum, row) => sum + Number(row.amount || 0), 0);
      const names = new Map(products.map((product) => [product.id, product.name]));
      const counts = new Map<string, number>();
      for (const item of items) counts.set(item.product_id, (counts.get(item.product_id) ?? 0) + Number(item.quantity || 0));
      const topProducts = [...counts.entries()].map(([id, count]) => ({ name: names.get(id) ?? 'Equipamento', units: count })).sort((a, b) => b.rentals - a.rentals).slice(0, 5);
      const used = new Set(items.map((item) => item.product_id));
      const idleProducts = products.filter((product) => !used.has(product.id)).map((product) => product.name).slice(0, 8);
      const saturdayRentals = rentals.filter((rental) => new Date(rental.start_date + 'T00:00:00').getDay() === 6).length;
      const openQuoteValue = quotes.reduce((sum, quote) => sum + Number(quote.total_amount || 0), 0);
      const recommendations: Insights['recommendations'] = [];
      if (quotes.length) recommendations.push({ title: 'Recupere orçamentos enviados', detail: quotes.length + ' proposta(s) aguardam retorno, somando ' + brl(openQuoteValue) + '. Agende contatos para aumentar as chances de conversão.', href: '/app/followups/', action: 'Abrir recuperação' });
      if (idleProducts.length) recommendations.push({ title: 'Dê visibilidade aos equipamentos parados', detail: idleProducts.length + ' item(ns) não aparecem nas locações dos últimos 90 dias. Considere criar combos ou divulgar esses produtos.', href: '/app/products/', action: 'Ver equipamentos' });
      if (maintenance.length) recommendations.push({ title: 'Acompanhe as manutenções abertas', detail: maintenance.length + ' manutenção(ões) ainda estão em andamento. Concluir os registros mantém a disponibilidade atualizada.', href: '/app/maintenance/', action: 'Ver manutenção' });
      if (saturdayRentals >= 8) recommendations.push({ title: 'Sábados com alta procura', detail: saturdayRentals + ' locações começaram em sábados nos últimos 90 dias. Planeje estoque, monitores e entregas com antecedência.', href: '/app/calendar/', action: 'Abrir agenda' });
      if (!recommendations.length) recommendations.push({ title: 'Sua operação está em dia', detail: 'Continue atualizando locações, pagamentos e manutenções para manter os indicadores confiáveis.', href: '/app/', action: 'Ir ao painel' });
      setInsights({ revenue, expenses, openQuoteCount: quotes.length, openQuoteValue, rentals90d: rentals.length, saturdayRentals, openMaintenance: maintenance.length, topProducts, idleProducts, recommendations });
      setLoading(false);
    }
    void load().catch((cause) => { if (active) { setError(cause instanceof Error ? cause.message : 'Não foi possível gerar os indicadores.'); setLoading(false); } });
    return () => { active = false; };
  }, [router]);

  async function askAssistant(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !workspace || !aiQuestion.trim() || aiLoading) return;
    setAiLoading(true); setAiError(''); setAiAnswer('');
    const { data, error: invokeError } = await supabase.functions.invoke('kidsloc-ai-assistant', {
      body: { company_id: workspace.companyId, question: aiQuestion.trim() },
    });
    if (invokeError) {
      let responseMessage = (data as { error?: string } | null)?.error;
      const response = (invokeError as { context?: Response }).context;
      if (!responseMessage && response instanceof Response) {
        const payload = await response.clone().json().catch(() => null) as { error?: string } | null;
        responseMessage = payload?.error;
      }
      setAiError(responseMessage || invokeError.message || 'Não foi possível consultar o assistente.');
    } else if (typeof data?.answer === 'string') {
      setAiAnswer(data.answer);
    } else {
      setAiError(data?.error || 'O assistente não retornou uma resposta válida.');
    }
    setAiLoading(false);
  }

  async function signOut() { if (supabase) { await supabase.auth.signOut(); router.push('/login/'); } }
  if (loading) return <main className="grid min-h-screen place-items-center text-sm text-slate-500">Analisando os dados da empresa...</main>;
  if (!workspace) return <main className="p-6"><p role="alert">{error || 'Não foi possível abrir sua empresa.'}</p></main>;

  return <AppShell companyName={workspace.companyName} email={workspace.email} role={workspace.role} companyId={workspace.companyId} basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={false} onSignOut={signOut}>
    <div className="mx-auto w-full max-w-6xl space-y-5 pb-10">
      <header><p className="text-xs font-bold uppercase tracking-[.16em] text-purple-500">KidsLoc Premium</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#262238] sm:text-3xl">Inteligência gerencial</h1><p className="mt-1 text-sm text-[#777187]">Indicadores e oportunidades identificados nos dados da sua empresa.</p></header>
      {!premium ? <section className="rounded-2xl border border-purple-100 bg-white p-6"><h2 className="font-bold text-gray-900">Recurso do Plano Premium</h2><p className="mt-2 text-sm text-gray-600">O painel gerencial avançado está disponível no Premium.</p><Link className="mt-4 inline-flex rounded-xl bg-[#7043c5] px-4 py-3 text-sm font-bold text-white" href="/app/plans/">Conhecer o Premium</Link></section> : error ? <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p> : insights && <>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><article className="rounded-2xl border border-purple-100 bg-white p-4"><p className="text-xs font-semibold text-gray-500">Receitas recebidas neste mês</p><p className="mt-2 text-2xl font-extrabold text-gray-900">{brl(insights.revenue)}</p></article><article className="rounded-2xl border border-purple-100 bg-white p-4"><p className="text-xs font-semibold text-gray-500">Despesas pagas neste mês</p><p className="mt-2 text-2xl font-extrabold text-gray-900">{brl(insights.expenses)}</p></article><article className="rounded-2xl border border-purple-100 bg-white p-4"><p className="text-xs font-semibold text-gray-500">Locações nos últimos 90 dias</p><p className="mt-2 text-2xl font-extrabold text-gray-900">{insights.rentals90d}</p></article><article className="rounded-2xl border border-purple-100 bg-white p-4"><p className="text-xs font-semibold text-gray-500">Orçamentos aguardando retorno</p><p className="mt-2 text-2xl font-extrabold text-gray-900">{insights.openQuoteCount} · {brl(insights.openQuoteValue)}</p></article></div>
        <div className="grid gap-4 lg:grid-cols-2"><section className="rounded-2xl border border-purple-100 bg-white p-5"><h2 className="font-extrabold text-gray-900">Equipamentos mais locados</h2><p className="mt-1 text-xs text-gray-500">Unidades locadas nos últimos 90 dias.</p><div className="mt-4 space-y-3">{insights.topProducts.length ? insights.topProducts.map((product) => <div key={product.name} className="flex items-center justify-between gap-3"><span className="min-w-0 truncate text-sm font-medium text-gray-700">{product.name}</span><span className="rounded-full bg-purple-50 px-3 py-1 text-xs font-bold text-purple-700">{product.units} unidade(s)</span></div>) : <p className="text-sm text-gray-500">Ainda não há locações suficientes para calcular.</p>}</div></section><section className="rounded-2xl border border-purple-100 bg-white p-5"><h2 className="font-extrabold text-gray-900">Equipamentos sem locação recente</h2><p className="mt-1 text-xs text-gray-500">Itens sem locação nos últimos 90 dias.</p><div className="mt-4 flex flex-wrap gap-2">{insights.idleProducts.length ? insights.idleProducts.map((name) => <span key={name} className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800">{name}</span>) : <p className="text-sm text-gray-500">Todos os equipamentos tiveram movimentação recente.</p>}</div><p className="mt-4 text-xs text-gray-500">Manutenções em aberto: <strong>{insights.openMaintenance}</strong> · Locações iniciadas aos sábados: <strong>{insights.saturdayRentals}</strong></p></section></div>
        <section className="space-y-3"><h2 className="font-extrabold text-gray-900">Oportunidades e recomendações</h2>{insights.recommendations.map((item) => <article key={item.title} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-purple-100 bg-white p-4"><div className="min-w-0 flex-1"><h3 className="font-bold text-gray-900">{item.title}</h3><p className="mt-1 text-sm leading-6 text-gray-600">{item.detail}</p></div><Link className="inline-flex min-h-10 items-center rounded-xl bg-purple-50 px-3 py-2 text-xs font-bold text-[#6840bd]" href={item.href}>{item.action}</Link></article>)}</section>
        <section className="rounded-2xl border border-purple-100 bg-white p-5 shadow-sm"><div className="flex items-start gap-3"><span className="grid size-10 shrink-0 place-items-center rounded-xl bg-purple-50 text-xl">✦</span><div><h2 className="font-bold text-gray-900">Assistente de IA KidsLoc</h2><p className="mt-1 text-sm leading-6 text-gray-600">Faça perguntas sobre os indicadores da sua empresa e receba sugestões práticas. O assistente recebe apenas dados financeiros e operacionais resumidos, sem nomes ou contatos de clientes.</p></div></div><form onSubmit={askAssistant} className="mt-4 space-y-3"><label className="block text-sm font-semibold text-gray-700">Sua pergunta<textarea className="mt-1.5 min-h-24 w-full rounded-xl border border-[#e6e1ed] bg-white px-3.5 py-3 text-sm font-normal text-[#302a3d] outline-none focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100" value={aiQuestion} onChange={(event) => setAiQuestion(event.target.value)} maxLength={1200} placeholder="Ex.: quais ações podem ajudar a aumentar as locações?" required /></label><button type="submit" disabled={aiLoading || aiQuestion.trim().length < 5} className="inline-flex min-h-11 items-center justify-center rounded-xl bg-[#7043c5] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{aiLoading ? 'Analisando...' : 'Perguntar ao KidsLoc IA'}</button></form>{aiError && <p role="alert" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{aiError}</p>}{aiAnswer && <div className="mt-4 rounded-xl bg-purple-50 p-4"><p className="text-xs font-bold uppercase tracking-wide text-purple-700">Análise do assistente</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-800">{aiAnswer}</p><p className="mt-3 text-[11px] text-gray-500">As respostas são sugestões geradas por IA com base nos indicadores resumidos; confira os dados antes de tomar decisões.</p></div>}<p className="mt-3 text-xs leading-5 text-gray-500">A conexão exige configurar KIDSLOC_AI_API_KEY como segredo da Edge Function. Sem essa chave, os indicadores e recomendações automáticas continuam disponíveis normalmente. O provedor de IA pode cobrar pelo uso, conforme o modelo contratado.</p></section>
      </>}
    </div>
  </AppShell>;
}
