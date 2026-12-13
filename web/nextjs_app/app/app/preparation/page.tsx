'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '../../../components/app-shell';
import { AppSelect } from '../../../components/ui/app-select';
import { supabase } from '../../../lib/supabase';
import { useCompanyRealtimeRefresh } from '../../../lib/use-company-realtime';
import { clearWorkspaceSessionCache, getWorkspaceSessionCache, setWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type Role = 'admin' | 'staff';
type Workspace = { userId: string; email: string; companyName: string; companyId: string; role: Role };
type Rental = { id: string; rental_number: number | null; start_date: string; status: string; customers?: { name: string } | { name: string }[] | null };
type Template = { id: string; item_name: string; quantity: number; unit: string; days_before: number; notifications_per_day: number };
type PrepItem = Template & { id: string; template_id: string | null; status: 'pending' | 'ready'; rental_id: string };

const field = 'w-full rounded-xl border border-[#e6e1ed] bg-white px-3.5 py-3 text-sm text-[#302a3d] outline-none transition focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100';
const primary = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-[#7043c5] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#5931a8] disabled:cursor-not-allowed disabled:opacity-50';
const secondary = 'inline-flex min-h-10 items-center justify-center rounded-xl border border-purple-200 bg-white px-3 py-2 text-sm font-semibold text-[#6840bd] transition hover:bg-purple-50 disabled:opacity-50';
const dateKey = (date: Date) => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
const dateLabel = (value: string) => new Date(value + 'T12:00:00').toLocaleDateString('pt-BR', { dateStyle: 'full' });

export default function PreparationPage() {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [rentals, setRentals] = useState<Rental[]>([]);
  const [selectedRental, setSelectedRental] = useState('');
  const [items, setItems] = useState<PrepItem[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [itemName, setItemName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('unidade');
  const [daysBefore, setDaysBefore] = useState('3');
  const [frequency, setFrequency] = useState('1');
  const [saveTemplate, setSaveTemplate] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useCompanyRealtimeRefresh(workspace?.companyId, ['rental_preparation_items', 'company_preparation_templates', 'rentals'], () => setRefresh((value) => value + 1));

  const loadItems = useCallback(async (rentalId: string) => {
    if (!supabase || !workspace) return [];
    const { data, error: queryError } = await supabase.from('rental_preparation_items')
      .select('id,template_id,item_name,quantity,unit,days_before,notifications_per_day,status,rental_id')
      .eq('company_id', workspace.companyId).eq('rental_id', rentalId).order('created_at');
    if (queryError) throw queryError;
    return (data ?? []) as PrepItem[];
  }, [workspace]);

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
        const { data, error: memberError } = await supabase.from('company_members')
          .select('company_id,role,companies(name)').eq('user_id', user.id).limit(1).maybeSingle();
        if (memberError || !data) throw memberError ?? new Error('Sua conta não está vinculada a uma empresa.');
        const company = Array.isArray(data.companies) ? data.companies[0] : data.companies;
        next = { userId: user.id, email: user.email ?? '', companyName: company?.name ?? 'Minha empresa', companyId: data.company_id, role: data.role as Role };
        setWorkspaceSessionCache({ userId: user.id, email: next.email, companyName: next.companyName, companyId: next.companyId, role: next.role });
      }
      if (!active) return;
      setWorkspace(next);
      if (next.role !== 'admin') throw new Error('Somente administradores podem gerenciar a lista de compras e preparação.');
      const today = dateKey(new Date());
      const max = new Date(); max.setDate(max.getDate() + 90);
      const [rentalResult, templateResult] = await Promise.all([
        supabase.from('rentals').select('id,rental_number,start_date,status,customers!rentals_company_customer_fkey(name)')
          .eq('company_id', next.companyId).in('status', ['pending', 'confirmed', 'ongoing'])
          .gte('start_date', today).lte('start_date', dateKey(max)).order('start_date').order('id'),
        supabase.from('company_preparation_templates').select('id,item_name,quantity,unit,days_before,notifications_per_day')
          .eq('company_id', next.companyId).eq('active', true).order('item_name'),
      ]);
      if (rentalResult.error) throw rentalResult.error;
      if (templateResult.error) throw templateResult.error;
      if (!active) return;
      const rentalRows = (rentalResult.data ?? []) as Rental[];
      setRentals(rentalRows);
      setTemplates((templateResult.data ?? []) as Template[]);
      setSelectedRental((current) => current || rentalRows[0]?.id || '');
      setLoading(false);
    }
    void initialize().catch((cause) => { if (active) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os dados.'); setLoading(false); } });
    return () => { active = false; };
  }, [router, refresh]);

  useEffect(() => {
    if (!selectedRental || !workspace) return;
    let active = true;
    async function refreshItems() {
      try {
        const nextItems = await loadItems(selectedRental);
        if (active) setItems(nextItems);
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Não foi possível carregar os itens.');
      }
    }
    void refreshItems();
    return () => { active = false; };
  }, [selectedRental, workspace, loadItems, refresh]);

  async function addItem(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !workspace || !selectedRental || saving) return;
    const parsedQuantity = Number(quantity.replace(',', '.'));
    const parsedDays = Number(daysBefore);
    const parsedFrequency = Number(frequency);
    if (!itemName.trim() || !Number.isFinite(parsedQuantity) || parsedQuantity <= 0 || !unit.trim() || parsedDays < 1 || parsedDays > 30 || parsedFrequency < 1 || parsedFrequency > 4) {
      setError('Confira o nome, a quantidade e as configurações dos lembretes.'); return;
    }
    setSaving(true); setError(''); setNotice('');
    const item = { company_id: workspace.companyId, rental_id: selectedRental, item_name: itemName.trim(), quantity: parsedQuantity, unit: unit.trim(), days_before: parsedDays, notifications_per_day: parsedFrequency, created_by: workspace.userId };
    const { error: insertError } = await supabase.from('rental_preparation_items').insert(item);
    if (insertError) { setError('Não foi possível salvar o item. Verifique a conexão e tente novamente.'); setSaving(false); return; }
    if (saveTemplate) {
      const { error: templateError } = await supabase.from('company_preparation_templates').insert({
        company_id: workspace.companyId, item_name: item.item_name, quantity: item.quantity, unit: item.unit,
        days_before: item.days_before, notifications_per_day: item.notifications_per_day, created_by: workspace.userId,
      });
      if (templateError) setNotice('Item adicionado ao evento, mas não foi possível salvá-lo como padrão.');
      else setNotice('Item adicionado ao evento e salvo na sua lista padrão.');
    } else setNotice('Item adicionado à preparação do evento.');
    setItemName(''); setQuantity('1'); setUnit('unidade'); setSaveTemplate(false); setRefresh((v) => v + 1); setSaving(false);
  }

  async function addTemplate(template: Template) {
    if (!supabase || !workspace || !selectedRental) return;
    setError(''); setNotice('');
    if (items.some((item) => item.template_id === template.id)) { setNotice('Esse item padrão já foi adicionado a este evento.'); return; }
    const { error: insertError } = await supabase.from('rental_preparation_items').insert({
      company_id: workspace.companyId, rental_id: selectedRental, template_id: template.id,
      item_name: template.item_name, quantity: template.quantity, unit: template.unit,
      days_before: template.days_before, notifications_per_day: template.notifications_per_day, created_by: workspace.userId,
    });
    if (insertError) setError('Não foi possível adicionar o item padrão.');
    else { setNotice('Item padrão adicionado ao evento.'); setRefresh((v) => v + 1); }
  }

  async function updateStatus(item: PrepItem, status: PrepItem['status']) {
    if (!supabase || !workspace) return;
    setError(''); setNotice('');
    const { error: updateError } = await supabase.from('rental_preparation_items').update({ status, updated_at: new Date().toISOString() })
      .eq('id', item.id).eq('company_id', workspace.companyId);
    if (updateError) setError('Não foi possível atualizar o item.');
    else { setNotice(status === 'ready' ? 'Item marcado como comprado/pronto.' : 'Item voltou para as pendências.'); setRefresh((v) => v + 1); }
  }

  async function deleteItem(item: PrepItem) {
    if (!supabase || !workspace) return;
    const { error: deleteError } = await supabase.from('rental_preparation_items').delete().eq('id', item.id).eq('company_id', workspace.companyId);
    if (deleteError) setError('Não foi possível remover o item.');
    else { setNotice('Item removido da preparação.'); setRefresh((v) => v + 1); }
  }

  async function signOut() { if (supabase) { await supabase.auth.signOut(); router.push('/login/'); } }
  const selected = rentals.find((rental) => rental.id === selectedRental);
  const customer = selected?.customers;
  const customerName = Array.isArray(customer) ? customer[0]?.name : customer?.name;
  const pendingCount = items.filter((item) => item.status === 'pending').length;

  if (loading) return <main className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6"><h1 className="text-2xl font-extrabold text-[#262238]">Compras e preparação</h1><p role="status" className="rounded-xl border border-purple-100 bg-white p-4 text-sm text-gray-500">Carregando eventos e itens...</p></main>;
  if (!workspace) return <main className="p-6"><p role="alert">{error || 'Não foi possível abrir o módulo.'}</p></main>;

  return <AppShell companyName={workspace.companyName} email={workspace.email} role={workspace.role} companyId={workspace.companyId} basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={false} onSignOut={signOut}>
    <div className="mx-auto w-full max-w-5xl space-y-5 pb-10">
      <header><p className="text-xs font-bold uppercase tracking-[.16em] text-purple-500">Organização dos eventos</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#262238] sm:text-3xl">Compras e preparação</h1><p className="mt-1 text-sm text-[#777187]">Organize o que precisa comprar ou providenciar antes de cada locação.</p></header>
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
      <section className="rounded-2xl border border-purple-100 bg-white p-4 shadow-sm sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold text-gray-900">Evento que vou preparar</h2><span className="text-xs text-gray-500">{rentals.length} evento(s) nos próximos 90 dias</span></div>
        <AppSelect className={field} value={selectedRental} onChange={(event) => { setItems([]); setSelectedRental(event.target.value); }}>
          <option value="">Selecione um evento</option>
          {rentals.map((rental) => { const rel = rental.customers; const name = Array.isArray(rel) ? rel[0]?.name : rel?.name; return <option key={rental.id} value={rental.id}>{dateLabel(rental.start_date)} · {name || 'Cliente'}{rental.rental_number ? ' · Locação #' + rental.rental_number : ''}</option>; })}
        </AppSelect>
        {selected && <p className="mt-2 text-xs text-gray-500">{customerName || 'Cliente'} · Evento em {dateLabel(selected.start_date)}</p>}
      </section>

      {selectedRental ? <>
        {templates.length > 0 && <section className="rounded-2xl border border-purple-100 bg-white p-4 shadow-sm sm:p-5"><div className="mb-3"><h2 className="font-bold text-gray-900">Minha lista padrão</h2><p className="mt-1 text-xs text-gray-500">Adicione rapidamente os materiais que costuma usar em cada evento.</p></div><div className="flex flex-wrap gap-2">{templates.map((template) => <button type="button" key={template.id} onClick={() => void addTemplate(template)} className={secondary}>{template.item_name} · {template.quantity} {template.unit} <span aria-hidden="true">＋</span></button>)}</div></section>}
        <form onSubmit={addItem} className="grid gap-3 rounded-2xl border border-purple-100 bg-white p-4 shadow-sm sm:grid-cols-2 sm:p-5">
          <div className="sm:col-span-2"><h2 className="font-bold text-gray-900">Adicionar compra ou providência</h2><p className="mt-1 text-xs text-gray-500">Ex.: pipoca, pacote de açúcar, adaptador de tomada ou extensão.</p></div>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">O que preciso comprar ou providenciar?<input className={field + ' mt-1'} value={itemName} onChange={(event) => setItemName(event.target.value)} maxLength={120} required placeholder="Ex.: Pipoca" /></label>
          <label className="text-sm font-semibold text-gray-700">Quantidade<input className={field + ' mt-1'} value={quantity} onChange={(event) => setQuantity(event.target.value)} inputMode="decimal" required placeholder="10" /></label>
          <label className="text-sm font-semibold text-gray-700">Unidade<input className={field + ' mt-1'} value={unit} onChange={(event) => setUnit(event.target.value)} maxLength={30} required placeholder="pacotes, unidades..." /></label>
          <label className="text-sm font-semibold text-gray-700">Começar a avisar quantos dias antes<AppSelect className={field + ' mt-1'} value={daysBefore} onChange={(event) => setDaysBefore(event.target.value)}>{Array.from({length: 30}, (_, i) => <option key={i + 1} value={i + 1}>{i + 1} dia(s) antes</option>)}</AppSelect></label>
          <label className="text-sm font-semibold text-gray-700">Quantos avisos por dia<AppSelect className={field + ' mt-1'} value={frequency} onChange={(event) => setFrequency(event.target.value)}><option value="1">1 aviso por dia</option><option value="2">2 avisos por dia</option><option value="3">3 avisos por dia</option><option value="4">4 avisos por dia</option></AppSelect></label>
          <label className="flex items-center gap-2 text-sm font-medium text-gray-700 sm:col-span-2"><input type="checkbox" checked={saveTemplate} onChange={(event) => setSaveTemplate(event.target.checked)} className="size-4 rounded border-purple-300 accent-purple-600" />Salvar também na minha lista padrão para outros eventos</label>
          <div className="sm:col-span-2"><button className={primary} disabled={saving || !itemName.trim()}>{saving ? 'Salvando...' : 'Adicionar ao evento'}</button></div>
        </form>
        <section className="space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold text-gray-900">Checklist deste evento</h2><p className="mt-1 text-xs text-gray-500">Os itens pendentes geram lembretes automáticos antes da data.</p></div><span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800">{pendingCount} pendente(s)</span></div>
          {items.length ? items.map((item) => <article key={item.id} className={'flex flex-wrap items-center gap-3 rounded-2xl border bg-white p-4 shadow-sm ' + (item.status === 'ready' ? 'border-emerald-100' : 'border-purple-100')}><div className={'grid size-10 shrink-0 place-items-center rounded-xl ' + (item.status === 'ready' ? 'bg-emerald-50 text-emerald-700' : 'bg-purple-50 text-purple-700')}><span className="text-lg">{item.status === 'ready' ? '✓' : '🛒'}</span></div><div className="min-w-0 flex-1"><h3 className={'font-bold ' + (item.status === 'ready' ? 'text-gray-400 line-through' : 'text-gray-900')}>{item.item_name}</h3><p className="mt-1 text-sm text-gray-500">{item.quantity} {item.unit} · avisar {item.days_before} dia(s) antes · {item.notifications_per_day} aviso(s)/dia</p></div><div className="flex flex-wrap gap-2"><button type="button" className={secondary} onClick={() => void updateStatus(item, item.status === 'ready' ? 'pending' : 'ready')}>{item.status === 'ready' ? 'Voltar para pendente' : 'Comprado / pronto'}</button><button type="button" className="rounded-xl px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50" onClick={() => void deleteItem(item)}>Remover</button></div></article>) : <div className="rounded-2xl border border-dashed border-purple-200 bg-white p-8 text-center text-sm text-gray-500">Nenhum item cadastrado para este evento. Adicione pipoca, açúcar, adaptadores e tudo o que precisa conferir antes da festa.</div>}
        </section>
      </> : <div className="rounded-2xl border border-dashed border-purple-200 bg-white p-8 text-center text-sm text-gray-500">Selecione um evento para montar sua lista de compras e preparação.</div>}
      {rentals.length === 0 && <div className="rounded-2xl border border-amber-100 bg-amber-50 p-4 text-sm text-amber-800">Não há eventos futuros nos próximos 90 dias. Assim que cadastrar uma locação, ela aparecerá aqui.</div>}
    </div>
  </AppShell>;
}
