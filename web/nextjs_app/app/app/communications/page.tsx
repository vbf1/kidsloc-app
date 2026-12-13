'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '../../../components/app-shell';
import { WorkspaceModuleTabs } from '../../../components/workspace-module-tabs';
import { WorkspaceModal } from '../../../components/workspace-modal';
import { AppSelect } from '../../../components/ui/app-select';
import { supabase } from '../../../lib/supabase';
import { useCompanyRealtimeRefresh } from '../../../lib/use-company-realtime';
import { clearWorkspaceSessionCache, getWorkspaceSessionCache, setWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type WorkspaceRole = 'platform_owner' | 'admin' | 'staff';
type Template = { id: string; title: string; category: string; body: string; is_active: boolean; builtin?: boolean; builtin_key?: string | null };
type Rental = { id: string; rental_number: number; start_date: string; start_time: string | null; status: string; delivery_address: string | null; customer: { id: string; name: string; phone: string | null } | null; items?: { quantity: number; product: { name: string } | null }[] };
type RentalQueryRow = { id: string; rental_number: number; start_date: string; start_time: string | null; status: string; delivery_address: string | null; customer: NonNullable<Rental['customer']> | NonNullable<Rental['customer']>[] | null; items?: { quantity: number; product: { name: string } | { name: string }[] | null }[] };
type Customer = { id: string; name: string; phone: string | null };
type MessageLog = { id: string; recipient_name: string; recipient_phone: string; message_body: string; status: 'prepared' | 'sent'; created_at: string; sent_at: string | null; rental_id: string | null };

const BUILT_INS: Template[] = [
  { id: 'builtin-confirm', title: 'Agradecimento pela contratação', category: 'confirmation', is_active: true, builtin: true, body: 'Olá, {{nome_cliente}}! Tudo bem? 😊\n\nMuito obrigado por escolher a nossa empresa! Ficamos felizes em fazer parte desse momento especial. 🎉\n\nSua locação está confirmada para {{data_evento}}.\nItens: {{itens_locados}}\n\nQualquer dúvida, estamos à disposição!' },
  { id: 'builtin-seven', title: 'Lembrete do evento', category: 'reminder', is_active: true, builtin: true, body: 'Olá, {{nome_cliente}}! Tudo bem? 😊\n\nPassando para lembrar que seu evento está chegando! Será em {{data_evento}}, às {{horario}}.\n\nEndereço: {{endereco}}\nItens: {{itens_locados}}\n\nSe precisar atualizar alguma informação, fale com a gente!' },
  { id: 'builtin-payment', title: 'Lembrete de pagamento', category: 'payment', is_active: true, builtin: true, body: 'Olá, {{nome_cliente}}! Tudo bem?\n\nEstamos passando para lembrar sobre o pagamento referente à sua locação do dia {{data_evento}}. Se já realizou, por favor desconsidere esta mensagem. Obrigado!' },
  { id: 'builtin-prep', title: 'Orientações antes do evento', category: 'event', is_active: true, builtin: true, body: 'Olá, {{nome_cliente}}! Seu evento está chegando! 🎈\n\nNossa programação está organizada para {{data_evento}}, às {{horario}}.\n\nEndereço combinado: {{endereco}}\n\nPedimos que deixe o espaço de montagem livre e acessível para nossa equipe. Até breve!' },
  { id: 'builtin-thanks', title: 'Agradecimento após o evento', category: 'thanks', is_active: true, builtin: true, body: 'Olá, {{nome_cliente}}! ❤️\n\nAgradecemos por confiar em nosso trabalho para esse momento especial. Esperamos que tenha sido tudo maravilhoso!\n\nSerá um prazer atender você novamente. Conte sempre conosco!' },
  { id: 'builtin-review', title: 'Pedido de avaliação', category: 'review', is_active: true, builtin: true, body: 'Olá, {{nome_cliente}}! 😊\n\nSua opinião é muito importante para nós! Se gostou do nosso atendimento, poderia deixar uma avaliação? Isso ajuda muito nosso trabalho. Muito obrigado! ❤️' },
];

function dateLabel(value: string) {
  if (!value) return 'Data não informada';
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('pt-BR');
}
function normalizePhone(value: string) { return value.replace(/\D/g, ''); }
function fillTemplate(body: string, rental: Rental | null, customer: Customer | null = rental?.customer ?? null) {
  const values: Record<string, string> = {
    nome_cliente: customer?.name || 'cliente',
    data_evento: rental ? dateLabel(rental.start_date) : '[data do evento]',
    horario: rental?.start_time?.slice(0, 5) || '[horário]',
    endereco: rental?.delivery_address || '[endereço]',
    itens_locados: rental?.items?.map((item) => (item.quantity > 1 ? item.quantity + 'x ' : '') + (item.product?.name || 'Item')).join(', ') || '[itens da locação]',
  };
  return body.replace(/{{\s*([a-z_]+)\s*}}/gi, (_, key: string) => values[key.toLowerCase()] ?? '');
}

export default function CommunicationsPage() {
  const router = useRouter();
  const cached = getWorkspaceSessionCache();
  const [companyId, setCompanyId] = useState(cached?.companyId ?? '');
  const [companyName, setCompanyName] = useState(cached?.companyName ?? '');
  const [email, setEmail] = useState(cached?.email ?? '');
  const [role, setRole] = useState<WorkspaceRole | undefined>(cached?.role as WorkspaceRole | undefined);
  const [userId, setUserId] = useState(cached?.userId ?? '');
  const [templates, setTemplates] = useState<Template[]>(BUILT_INS);
  const [rentals, setRentals] = useState<Rental[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState('');
  const [logs, setLogs] = useState<MessageLog[]>([]);
  const [selectedRental, setSelectedRental] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState(BUILT_INS[0].id);
  const [customTitle, setCustomTitle] = useState('');
  const [customBody, setCustomBody] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingBuiltinId, setEditingBuiltinId] = useState<string | null>(null);
  const [templateFormOpen, setTemplateFormOpen] = useState(false);
  const [deleteCandidate, setDeleteCandidate] = useState<Template | null>(null);
  const [activeTab, setActiveTab] = useState<'messages' | 'templates' | 'history'>('messages');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    if (!supabase) { setError('Banco de dados não configurado.'); setLoading(false); return; }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { clearWorkspaceSessionCache(); router.replace('/login/'); return; }
    setUserId(user.id);
    let workspace = getWorkspaceSessionCache();
    if (!workspace || workspace.userId !== user.id) {
      const { data: member, error: memberError } = await supabase.from('company_members')
        .select('company_id,role,companies(name)').eq('user_id', user.id).limit(1).maybeSingle();
      if (memberError || !member) { setError('Não foi possível identificar sua empresa.'); setLoading(false); return; }
      const company = Array.isArray(member.companies) ? member.companies[0] : member.companies;
      workspace = { userId: user.id, email: user.email ?? '', companyName: company?.name ?? 'Empresa', companyId: member.company_id, role: member.role as 'admin' | 'staff' };
      setWorkspaceSessionCache(workspace);
    }
    setCompanyId(workspace.companyId); setCompanyName(workspace.companyName); setEmail(workspace.email); setRole(workspace.role);
    const [templateResult, rentalResult, customerResult, logResult] = await Promise.all([
      supabase.from('customer_message_templates').select('id,title,category,body,is_active,builtin_key').eq('company_id', workspace.companyId).eq('is_active', true).order('created_at', { ascending: false }),
      supabase.from('rentals').select('id,rental_number,start_date,start_time,status,delivery_address,customer:customers!rentals_company_customer_fkey(id,name,phone),items:rental_items(quantity,product:products!rental_items_company_product_fkey(name))').eq('company_id', workspace.companyId).gte('start_date', new Date().toISOString().slice(0,10)).not('status','in','("cancelled","canceled","completed")').order('start_date').limit(100),
      supabase.from('customers').select('id,name,phone').eq('company_id', workspace.companyId).order('name').limit(500),
      supabase.from('customer_message_logs').select('id,recipient_name,recipient_phone,message_body,status,created_at,sent_at,rental_id').eq('company_id', workspace.companyId).order('created_at', { ascending: false }).limit(100),
    ]);
    if (templateResult.error) setError('Não foi possível carregar os modelos salvos. Os modelos de exemplo continuam disponíveis.');
    else { const savedTemplates = (templateResult.data ?? []) as Omit<Template, 'builtin'>[]; setTemplates([...BUILT_INS.filter((item) => !savedTemplates.some((saved) => saved.builtin_key === item.id)), ...savedTemplates.map((item) => ({ ...item, builtin: false }))]); }
    if (rentalResult.error) setError('Não foi possível carregar as próximas locações.');
    else { const rentalRows = (rentalResult.data ?? []) as RentalQueryRow[]; setRentals(rentalRows.map((item) => ({ ...item, customer: Array.isArray(item.customer) ? item.customer[0] ?? null : item.customer, items: (item.items ?? []).map((line) => ({ ...line, product: Array.isArray(line.product) ? line.product[0] ?? null : line.product })) }))); }
    if (customerResult.error) setError('Não foi possível carregar a lista de clientes.');
    else { const loadedCustomers = (customerResult.data ?? []) as Customer[]; setCustomers(loadedCustomers); setSelectedCustomer((current) => current && loadedCustomers.some((item) => item.id === current) ? current : loadedCustomers[0]?.id ?? ''); }
    if (logResult.error) setError('Não foi possível carregar o histórico de mensagens.');
    else setLogs((logResult.data ?? []) as MessageLog[]);
    setLoading(false);
  }, [router]);

  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);

  useCompanyRealtimeRefresh(companyId, ['customer_message_templates', 'customer_message_logs', 'rentals', 'rental_items', 'customers'], () => { void load(); });

  const explicitlySelectedRental = rentals.find((item) => item.id === selectedRental) ?? null;
  const chosenCustomer = customers.find((item) => item.id === selectedCustomer) ?? explicitlySelectedRental?.customer ?? null;
  const chosenRental = explicitlySelectedRental ?? rentals.find((item) => item.customer?.id === chosenCustomer?.id) ?? null;
  const chosenTemplate = templates.find((item) => item.id === selectedTemplate) ?? templates[0];
  const preview = useMemo(() => chosenTemplate ? fillTemplate(chosenTemplate.body, chosenRental, chosenCustomer) : '', [chosenTemplate, chosenRental, chosenCustomer]);
  const waUrl = chosenCustomer?.phone
    ? 'https://wa.me/' + normalizePhone(chosenCustomer.phone).replace(/^0+/, '').replace(/^/, normalizePhone(chosenCustomer.phone).startsWith('55') ? '' : '55') + '?text=' + encodeURIComponent(preview)
    : '';

  async function signOut() {
    if (!supabase || signingOut) return;
    setSigningOut(true);
    await supabase.auth.signOut();
    clearWorkspaceSessionCache();
    router.replace('/login/');
  }

  async function savePreparedMessage() {
    if (!supabase || !companyId || !chosenCustomer?.phone) return;
    const { error: saveError } = await supabase.from('customer_message_logs').insert({
      company_id: companyId, customer_id: chosenCustomer.id, rental_id: chosenRental?.customer?.id === chosenCustomer.id ? chosenRental.id : null,
      template_id: chosenTemplate?.builtin ? null : chosenTemplate?.id ?? null,
      recipient_name: chosenCustomer.name, recipient_phone: chosenCustomer.phone,
      message_body: preview, status: 'prepared', created_by: userId,
    });
    if (saveError) { setError('Não foi possível registrar a mensagem. Verifique as permissões e tente novamente.'); return; }
    setNotice('Mensagem registrada como preparada. Depois de enviar pelo WhatsApp, marque-a como enviada no histórico.');
    await load();
  }

  async function markSent(id: string) {
    if (!supabase) return;
    const { error: updateError } = await supabase.from('customer_message_logs').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', id).eq('company_id', companyId);
    if (updateError) setError('Não foi possível atualizar o histórico.');
    else { setNotice('Mensagem marcada como enviada.'); await load(); }
  }

  async function saveTemplate(event: React.FormEvent) {
    event.preventDefault();
    if (!supabase || !companyId || saving) return;
    setSaving(true); setError(''); setNotice('');
    const payload = { company_id: companyId, title: customTitle.trim(), category: 'general', body: customBody.trim(), is_active: true, created_by: userId, updated_at: new Date().toISOString(), builtin_key: editingBuiltinId };
    // A edição de um modelo pronto começa sem um ID próprio. Se já existir
    // uma personalização anterior, atualiza essa linha em vez de tentar inserir
    // outra e esbarrar no índice único (empresa + modelo pronto).
    let targetId = editingId;
    if (!targetId && editingBuiltinId) {
      const { data: existing, error: lookupError } = await supabase
        .from('customer_message_templates').select('id')
        .eq('company_id', companyId).eq('builtin_key', editingBuiltinId)
        .maybeSingle();
      if (lookupError) {
        setSaving(false);
        setError('Não foi possível localizar a personalização deste modelo. Tente novamente.');
        return;
      }
      targetId = existing?.id ?? null;
    }
    const result = targetId
      ? await supabase.from('customer_message_templates').update({
          title: payload.title, category: payload.category, body: payload.body,
          is_active: true, updated_at: payload.updated_at,
        }).eq('id', targetId).eq('company_id', companyId).select('id').maybeSingle()
      : await supabase.from('customer_message_templates').insert(payload).select('id').maybeSingle();
    setSaving(false);
    if (result.error || !result.data) {
      setError(result.error?.code === '42501'
        ? 'Seu usuário não tem permissão para editar modelos de mensagem. Peça ao administrador da empresa para liberar essa permissão.'
        : 'Não foi possível salvar o modelo. Confira sua conexão e tente novamente.');
      return;
    }
    setCustomTitle(''); setCustomBody(''); setEditingId(null); setEditingBuiltinId(null); setTemplateFormOpen(false); setNotice('Modelo salvo com sucesso.'); await load();
  }

  function editTemplate(template: Template) {
    setEditingId(template.builtin ? null : template.id);
    setEditingBuiltinId(template.builtin ? template.id : template.builtin_key ?? null);
    setCustomTitle(template.title); setCustomBody(template.body); setActiveTab('templates'); setTemplateFormOpen(true);
  }

  async function removeTemplate(template: Template) {
    if (!supabase || template.builtin) return;
    const { error: deleteError } = await supabase.from('customer_message_templates').delete().eq('id', template.id).eq('company_id', companyId);
    setDeleteCandidate(null);
    if (deleteError) setError('Não foi possível excluir o modelo.');
    else { setNotice('Modelo excluído.'); await load(); }
  }

  if (loading) return <AppShell companyName={companyName} email={email} role={role} companyId={companyId || undefined} basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={signingOut} onSignOut={signOut}><div className="rounded-2xl border border-purple-100 bg-white p-8 text-center text-sm text-gray-500">Carregando comunicação com clientes...</div></AppShell>;

  return (
    <AppShell companyName={companyName} email={email} role={role} companyId={companyId || undefined} basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={signingOut} onSignOut={signOut}>
      <section className="space-y-5">
        <WorkspaceModuleTabs ariaLabel="Comunicação com clientes" items={[{ label: "Mensagens", href: "/app/communications/" }, { label: "Agendamentos", href: "/app/message-schedules/" }, { label: "Retornos de orçamentos", href: "/app/followups/" }]} />
        <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#8054d8]">Relacionamento</p><h1 className="mt-2 text-3xl font-bold tracking-tight text-gray-900">Mensagens para clientes</h1><p className="mt-2 max-w-2xl text-sm text-gray-500">Prepare mensagens personalizadas e abra o WhatsApp para conferir e enviar. Nenhuma mensagem é enviada automaticamente.</p></div>
          <span className="w-fit rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">Sem integração paga</span>
        </header>
        {error && <div role="alert" className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}
        {notice && <div role="status" className="rounded-xl border border-green-100 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</div>}
        <div className="grid grid-cols-3 gap-2 rounded-2xl border border-purple-100 bg-white p-2">
          {([['messages','Preparar'],['templates','Modelos'],['history','Histórico']] as const).map(([key,label]) => <button key={key} type="button" onClick={() => setActiveTab(key)} className={'rounded-xl px-2 py-3 text-sm font-semibold transition ' + (activeTab === key ? 'bg-[#8054d8] text-white' : 'text-gray-600 hover:bg-purple-50')}>{label}</button>)}
        </div>

        {activeTab === 'messages' && <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-4 rounded-2xl border border-purple-100 bg-white p-4 sm:p-5">
            <h2 className="text-lg font-bold text-gray-900">Preparar mensagem</h2>
            <div><label htmlFor="message-customer" className="mb-1.5 block text-sm font-semibold text-gray-700">Cliente / telefone</label><AppSelect id="message-customer" aria-label="Cliente / telefone" value={chosenCustomer?.id ?? ''} onChange={(e) => { setSelectedCustomer(e.target.value); setSelectedRental(''); }} className="w-full">{customers.length === 0 ? <option value="">Nenhum cliente cadastrado</option> : customers.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone || 'Sem telefone'}</option>)}</AppSelect></div>
            <div><label htmlFor="message-rental" className="mb-1.5 block text-sm font-semibold text-gray-700">Locação / cliente</label><AppSelect id="message-rental" aria-label="Locação / cliente" value={chosenRental?.id ?? ''} onChange={(e) => { setSelectedRental(e.target.value); const rental = rentals.find((item) => item.id === e.target.value); if (rental?.customer) setSelectedCustomer(rental.customer.id); }} className="w-full">{rentals.length === 0 ? <option value="">Nenhuma locação futura</option> : rentals.map((r) => <option key={r.id} value={r.id}>#{r.rental_number} · {r.customer?.name ?? 'Cliente'} · {dateLabel(r.start_date)}</option>)}</AppSelect></div>
            <div><label htmlFor="message-template" className="mb-1.5 block text-sm font-semibold text-gray-700">Modelo de mensagem</label><AppSelect id="message-template" aria-label="Modelo de mensagem" value={chosenTemplate?.id ?? ''} onChange={(e) => setSelectedTemplate(e.target.value)} className="w-full">{templates.map((t) => <option key={t.id} value={t.id}>{t.title}{t.builtin ? ' · exemplo' : ''}</option>)}</AppSelect></div>
            <div className="rounded-xl bg-purple-50 p-3"><p className="text-xs font-bold uppercase tracking-wide text-purple-700">Prévia preenchida</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-800">{preview}</p></div>
            {!chosenRental && <p className="text-sm text-amber-700">Nenhuma locação futura encontrada.</p>}
            {chosenCustomer && !chosenCustomer.phone && <p className="text-sm text-amber-700">Este cliente não possui telefone cadastrado.</p>}
            {!chosenCustomer && <p className="text-sm text-amber-700">Cadastre um cliente para preparar uma mensagem.</p>}
            <div className="flex flex-col gap-2 sm:flex-row">
              {waUrl && <a href={waUrl} target="_blank" rel="noopener noreferrer" onClick={() => { void savePreparedMessage(); }} className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#16a765] px-4 py-3 text-sm font-semibold text-white hover:bg-[#128653]">Abrir WhatsApp com mensagem</a>}
              <button type="button" onClick={() => navigator.clipboard?.writeText(preview)} className="rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold text-gray-700">Copiar texto</button>
            </div>
          </div>
          <div className="space-y-4 rounded-2xl border border-purple-100 bg-white p-4 sm:p-5">
            <h2 className="text-lg font-bold text-gray-900">Próximas locações</h2>
            <p className="text-sm text-gray-500">Use esta lista para lembrar quais clientes precisam receber orientações. O KidsLoc não dispara mensagens nem cria envios automáticos.</p>
            {rentals.length === 0 ? <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-500">Nenhuma locação futura encontrada.</p> : rentals.slice(0,8).map((r) => <button type="button" key={r.id} onClick={() => { setSelectedRental(r.id); if (r.customer) setSelectedCustomer(r.customer.id); }} className={'flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left ' + (chosenRental?.id === r.id ? 'border-purple-300 bg-purple-50' : 'border-gray-100 hover:bg-gray-50')}><span className="min-w-0"><span className="block truncate text-sm font-semibold text-gray-900">{r.customer?.name ?? 'Cliente'} · #{r.rental_number}</span><span className="mt-1 block text-xs text-gray-500">{dateLabel(r.start_date)}{r.start_time ? ' às ' + r.start_time.slice(0,5) : ''}</span></span><span className="text-xs font-semibold text-[#8054d8]">Selecionar</span></button>)}
          </div>
        </div>}

        {activeTab === 'templates' && <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div><h2 className="text-lg font-bold text-gray-900">Biblioteca de modelos</h2><p className="mt-1 text-sm text-gray-500">Edite os modelos prontos ou crie mensagens personalizadas.</p></div>
            <button type="button" onClick={() => { setEditingId(null); setEditingBuiltinId(null); setCustomTitle(''); setCustomBody(''); setError(''); setTemplateFormOpen(true); }} className="rounded-xl bg-[#8054d8] px-4 py-3 text-sm font-semibold text-white">+ Novo modelo</button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {templates.map((t) => <article key={t.id} className="flex min-w-0 items-start justify-between gap-3 rounded-xl border border-gray-100 bg-white p-4 shadow-sm"><div className="min-w-0"><h3 className="text-sm font-semibold text-gray-900">{t.title}</h3><details className="mt-1 text-xs text-gray-500"><summary className="cursor-pointer font-semibold text-[#6840bd]">Ver conteúdo da mensagem</summary><p className="mt-2 whitespace-pre-wrap leading-5">{t.body}</p></details><span className="mt-2 inline-block rounded-full bg-gray-100 px-2 py-1 text-[10px] font-semibold text-gray-500">{t.builtin ? 'Modelo pronto' : 'Personalizado'}</span></div><div className="flex shrink-0 flex-col gap-2"><button type="button" onClick={() => editTemplate(t)} className="rounded-lg border border-purple-200 px-3 py-2 text-xs font-semibold text-[#8054d8]">Editar</button>{!t.builtin && <button type="button" onClick={() => setDeleteCandidate(t)} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-600">Excluir</button>}</div></article>)}
          </div>
        </div>}
        <WorkspaceModal open={templateFormOpen} title={editingId || editingBuiltinId ? 'Editar modelo de mensagem' : 'Novo modelo de mensagem'} description="Personalize o título e o conteúdo da mensagem. As alterações ficam salvas para sua empresa." onClose={() => { if (saving) return; setTemplateFormOpen(false); setEditingId(null); setEditingBuiltinId(null); setCustomTitle(''); setCustomBody(''); }} size="md">
          <form onSubmit={saveTemplate} className="space-y-4">
            <p className="text-sm text-gray-500">Você pode usar campos automáticos como {'{{nome_cliente}}'}, {'{{data_evento}}'}, {'{{horario}}'} e {'{{endereco}}'}.</p>
            <label className="block text-sm font-semibold text-gray-700">Nome do modelo<input required minLength={2} maxLength={100} value={customTitle} onChange={(e) => setCustomTitle(e.target.value)} placeholder="Nome do modelo" className="mt-1.5 w-full rounded-xl border border-gray-200 px-3 py-3 text-sm font-normal" /></label>
            <label className="block text-sm font-semibold text-gray-700">Texto da mensagem<textarea required maxLength={5000} rows={9} value={customBody} onChange={(e) => setCustomBody(e.target.value)} placeholder="Escreva sua mensagem..." className="mt-1.5 w-full rounded-xl border border-gray-200 px-3 py-3 text-sm font-normal" /></label>
            {error && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            <div className="flex flex-col-reverse gap-2 border-t border-gray-100 pt-4 sm:flex-row sm:justify-end"><button type="button" disabled={saving} onClick={() => { setTemplateFormOpen(false); setEditingId(null); setEditingBuiltinId(null); setCustomTitle(''); setCustomBody(''); }} className="rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold text-gray-700 disabled:opacity-50">Cancelar</button><button disabled={saving} type="submit" className="rounded-xl bg-[#8054d8] px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{saving ? 'Salvando...' : 'Salvar modelo'}</button></div>
          </form>
        </WorkspaceModal>
{deleteCandidate && <div role="dialog" aria-modal="true" aria-labelledby="delete-template-title" className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/40 p-4"><div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"><h2 id="delete-template-title" className="text-lg font-bold text-gray-900">Excluir modelo?</h2><p className="mt-2 text-sm text-gray-600">O modelo “{deleteCandidate.title}” será removido da sua biblioteca. Essa ação não pode ser desfeita.</p><div className="mt-5 flex justify-end gap-2"><button type="button" onClick={() => setDeleteCandidate(null)} className="rounded-xl border border-gray-200 px-4 py-2.5 text-sm font-semibold text-gray-700">Cancelar</button><button type="button" onClick={() => void removeTemplate(deleteCandidate)} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white">Excluir modelo</button></div></div></div>}

        {activeTab === 'history' && <div className="space-y-3">
          <h2 className="text-lg font-bold text-gray-900">Histórico de mensagens preparadas</h2>
          {logs.length === 0 ? <p className="rounded-xl border border-gray-100 bg-white p-6 text-sm text-gray-500">Ainda não há mensagens registradas.</p> : logs.map((log) => <article key={log.id} className="flex flex-col gap-3 rounded-xl border border-gray-100 bg-white p-4 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><h3 className="text-sm font-semibold text-gray-900">{log.recipient_name} · {log.recipient_phone}</h3><p className="mt-1 text-[11px] text-gray-400">{new Date(log.created_at).toLocaleString('pt-BR')}</p><details className="mt-1 text-xs text-gray-500"><summary className="cursor-pointer font-semibold text-[#6840bd]">Ver mensagem enviada</summary><p className="mt-2 whitespace-pre-wrap leading-5">{log.message_body}</p></details></div><div className="flex items-center gap-2">{log.status === 'sent' ? <span className="rounded-full bg-green-50 px-3 py-1.5 text-xs font-semibold text-green-700">Marcada como enviada</span> : <><span className="rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700">Preparada</span><button type="button" onClick={() => void markSent(log.id)} className="rounded-lg bg-[#8054d8] px-3 py-2 text-xs font-semibold text-white">Marcar enviada</button></>}</div></article>)}
        </div>}
        <p className="text-xs text-gray-400">O registro de envio é manual: o KidsLoc não consegue confirmar se a mensagem foi efetivamente enviada pelo WhatsApp.</p>
      </section>
    </AppShell>
  );
}
