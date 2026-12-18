'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '../../../components/app-shell';
import { SelectField } from '../../../components/ui/select-field';
import { supabase } from '../../../lib/supabase';
import { hasModuleData, setModuleData, useModuleData } from '../../../lib/module-data-cache';
import { useCompanyRealtimeRefresh } from '../../../lib/use-company-realtime';
import { clearWorkspaceSessionCache, getWorkspaceSessionCache, setWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type Role = 'admin' | 'staff';
type Product = { id: string; name: string; item_type: string; total_quantity: number };
type MaintenanceAttachment = { id: string; maintenance_record_id: string; storage_path: string; file_name: string; mime_type: string; size_bytes: number; signedUrl?: string };
type Maintenance = {
  id: string; product_id: string; product_unit_id: string | null; status: string;
  description: string; started_at: string; completed_at: string | null;
  cost: number; notes: string | null; products?: { name: string } | null;
};

const inputClass = 'w-full rounded-xl border border-[#e6e1ed] bg-white px-3.5 py-3 text-sm text-[#302a3d] outline-none transition focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100';
const buttonClass = 'rounded-xl bg-[#7043c5] px-4 py-3 text-sm font-bold text-white transition hover:bg-[#5931a8] disabled:cursor-not-allowed disabled:opacity-50';
const localDateString = (value = new Date()) => [value.getFullYear(), String(value.getMonth() + 1).padStart(2, '0'), String(value.getDate()).padStart(2, '0')].join('-');

export default function MaintenancePage() {
  const router = useRouter();
  const cached = getWorkspaceSessionCache();
  const [workspace, setWorkspace] = useState(cached);
  const workspaceScope = workspace ? `${workspace.userId}:${workspace.companyId}` : '';
  const [products, setProducts] = useModuleData<Product[]>('maintenance', 'products', workspaceScope, []);
  const [records, setRecords] = useModuleData<Maintenance[]>('maintenance', 'records', workspaceScope, []);
  const [attachments, setAttachments] = useState<Record<string, MaintenanceAttachment[]>>({});
  const [attachmentsLoaded, setAttachmentsLoaded] = useState<string[]>([]);
  const [attachmentsLoading, setAttachmentsLoading] = useState<string[]>([]);
  const [premium, setPremium] = useState(false);
  const [uploadingRecordId, setUploadingRecordId] = useState<string | null>(null);
  const [loading, setLoading] = useState(!hasModuleData('maintenance', workspaceScope));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [productId, setProductId] = useState('');
  const [description, setDescription] = useState('');
  const [startedAt, setStartedAt] = useState(localDateString());
  const [cost, setCost] = useState('0');
  const [notes, setNotes] = useState('');

  const load = useCallback(async (companyId: string, premiumAccess = false) => {
    if (!supabase) return;
    setError('');
    const [productResult, maintenanceResult] = await Promise.all([
      supabase.from('products').select('id,name,item_type,total_quantity').eq('company_id', companyId).neq('item_type', 'service').eq('active', true).order('name'),
      supabase.from('maintenance_records').select('id,product_id,product_unit_id,status,description,started_at,completed_at,cost,notes,products!maintenance_records_company_product_fkey(name)').eq('company_id', companyId).order('started_at', { ascending: false }),
    ]);
    if (productResult.error || maintenanceResult.error) {
      setError('Não foi possível carregar os dados de manutenção. Confira sua conexão e tente novamente.');
      return;
    }
    const productRows = (productResult.data ?? []) as Product[];
    const maintenanceRows = (maintenanceResult.data ?? []) as unknown as Maintenance[];
    const currentWorkspace = getWorkspaceSessionCache();
    const scope = currentWorkspace?.companyId === companyId ? `${currentWorkspace.userId}:${currentWorkspace.companyId}` : '';
    setModuleData('maintenance', 'products', scope, productRows);
    setModuleData('maintenance', 'records', scope, maintenanceRows);
    setProducts(productRows);
    setRecords(maintenanceRows);
    if (!premiumAccess) setAttachments({});
  }, []);

  const loadRecordAttachments = useCallback(async (companyId: string, recordId: string, force = false) => {
    if (!supabase || (!force && attachmentsLoaded.includes(recordId)) || attachmentsLoading.includes(recordId)) return;
    setAttachmentsLoading((current) => [...current, recordId]);
    try {
      const { data, error: attachmentError } = await supabase.from('maintenance_attachments')
        .select('id,maintenance_record_id,storage_path,file_name,mime_type,size_bytes')
        .eq('company_id', companyId).eq('maintenance_record_id', recordId).order('created_at', { ascending: false });
      if (attachmentError) throw attachmentError;
      const rows = (data ?? []) as MaintenanceAttachment[];
      const signed = rows.length ? await supabase.storage.from('maintenance-evidence').createSignedUrls(rows.map((row) => row.storage_path), 3600) : { data: [], error: null };
      if (signed.error) throw signed.error;
      const urls = new Map((signed.data ?? []).map((row) => [row.path, row.signedUrl]));
      setAttachments((current) => ({ ...current, [recordId]: rows.map((row) => ({ ...row, signedUrl: urls.get(row.storage_path) ?? undefined })) }));
      setAttachmentsLoaded((current) => current.includes(recordId) ? current : [...current, recordId]);
    } catch {
      setError('Não foi possível carregar as fotos desta manutenção. Tente novamente.');
    } finally {
      setAttachmentsLoading((current) => current.filter((id) => id !== recordId));
    }
  }, [attachmentsLoaded, attachmentsLoading]);

  useCompanyRealtimeRefresh(workspace?.companyId, ['products', 'maintenance_records', 'maintenance_attachments'], () => {
    setAttachmentsLoaded([]);
    setAttachments({});
    if (workspace?.companyId) void load(workspace.companyId, premium);
  });

  useEffect(() => {
    let active = true;
    async function init() {
      if (!supabase) { setError('O acesso ao banco não está configurado.'); setLoading(false); return; }
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (!active) return;
      if (authError || !user) { clearWorkspaceSessionCache(); router.replace('/login/'); return; }
      const { data: membership, error: membershipError } = await supabase.from('company_members')
        .select('company_id,role,companies(name)').eq('user_id', user.id).limit(1).maybeSingle();
      if (!active) return;
      if (membershipError || !membership?.company_id) { setError('Não foi possível confirmar sua empresa.'); setLoading(false); return; }
      const company = Array.isArray(membership.companies) ? membership.companies[0] : membership.companies;
      const name = company && typeof company === 'object' && 'name' in company ? company.name : 'Empresa';
      const role = membership.role as Role;
      if (role !== 'admin' && role !== 'staff') { setError('Seu perfil não possui acesso a este módulo.'); setLoading(false); return; }
      const next = { userId: user.id, email: user.email ?? '', companyName: typeof name === 'string' ? name : 'Empresa', companyId: membership.company_id, role };
      setWorkspace(next); setWorkspaceSessionCache(next);
      setLoading(!hasModuleData('maintenance', `${next.userId}:${next.companyId}`));
      const { data: subscription } = await supabase.rpc('get_company_subscription_status', { p_company_id: next.companyId });
      const subscriptionRow = Array.isArray(subscription) ? subscription[0] : subscription;
      const hasPremium = subscriptionRow?.premium_access === true;
      setPremium(hasPremium);
      await load(next.companyId, hasPremium);
      if (active) setLoading(false);
    }
    void init();
    return () => { active = false; };
  }, [load, router]);

  async function createMaintenance(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !workspace || saving) return;
    const parsedCost = Number(cost.replace(',', '.'));
    if (!productId || !description.trim() || !Number.isFinite(parsedCost) || parsedCost < 0) {
      setError('Informe o brinquedo, a descrição e um custo válido.'); return;
    }
    setSaving(true); setError(''); setNotice('');
    const { error: insertError } = await supabase.from('maintenance_records').insert({
      company_id: workspace.companyId, product_id: productId, description: description.trim(),
      started_at: startedAt, cost: parsedCost, notes: notes.trim() || null, status: 'open',
    });
    if (insertError) setError('Não foi possível registrar a manutenção. Verifique os dados e suas permissões.');
    else {
      setNotice('Manutenção registrada.');
      setDescription(''); setCost('0'); setNotes('');
      await load(workspace.companyId);
    }
    setSaving(false);
  }

  async function uploadEvidence(record: Maintenance, file: File) {
    if (!supabase || !workspace || !premium || uploadingRecordId) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setError('Envie uma foto JPG, PNG ou WebP.'); return; }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) { setError('Cada foto pode ter no máximo 5 MB.'); return; }
    const extension = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/png' ? 'png' : 'webp';
    const path = workspace.companyId + '/' + record.id + '/' + crypto.randomUUID() + '.' + extension;
    setUploadingRecordId(record.id); setError(''); setNotice('');
    const { error: uploadError } = await supabase.storage.from('maintenance-evidence').upload(path, file, { contentType: file.type, upsert: false });
    if (uploadError) { setError('Não foi possível enviar a foto. Verifique suas permissões e tente novamente.'); setUploadingRecordId(null); return; }
    const { error: insertError } = await supabase.from('maintenance_attachments').insert({
      company_id: workspace.companyId, maintenance_record_id: record.id, storage_path: path,
      file_name: file.name.slice(0, 255), mime_type: file.type, size_bytes: file.size, created_by: workspace.userId,
    });
    if (insertError) {
      await supabase.storage.from('maintenance-evidence').remove([path]);
      setError('A foto foi enviada, mas não foi possível registrar sua evidência.');
    } else {
      setNotice('Foto anexada ao histórico de manutenção.');
      setAttachmentsLoaded((current) => current.filter((id) => id !== record.id));
      await loadRecordAttachments(workspace.companyId, record.id, true);
    }
    setUploadingRecordId(null);
  }

  async function finishMaintenance(record: Maintenance) {
    if (!supabase || !workspace || !['open', 'in_progress'].includes(record.status)) return;
    setError(''); setNotice('');
    const { error: updateError } = await supabase.from('maintenance_records')
      .update({ status: 'completed', completed_at: localDateString(), updated_at: new Date().toISOString() })
      .eq('id', record.id).eq('company_id', workspace.companyId).in('status', ['open', 'in_progress']);
    if (updateError) setError('Não foi possível concluir a manutenção. Atualize a lista e tente novamente.');
    else { setNotice('Manutenção concluída.'); await load(workspace.companyId); }
  }

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    clearWorkspaceSessionCache();
    router.push('/login/');
  }

  if (loading) return <main className="min-h-screen space-y-5 bg-[#f8f7fc] p-4 sm:p-6"><header><p className="text-xs font-bold uppercase tracking-[.16em] text-purple-500">KidsLoc Premium</p><h1 className="mt-2 text-2xl font-extrabold text-[#262238]">Manutenção</h1><p className="mt-1 text-sm text-[#777187]">Acompanhe os registros e a situação dos equipamentos.</p></header><p role="status" className="rounded-xl border border-purple-100 bg-white px-4 py-3 text-sm text-gray-500">Atualizando informações...</p><div className="h-36 animate-pulse rounded-2xl bg-white"/><div className="h-48 animate-pulse rounded-2xl bg-white"/></main>;
  if (!workspace) return <main className="p-6"><p role="alert">{error || 'Não foi possível abrir o módulo.'}</p></main>;

  const openRecords = records.filter((record) => ['open', 'in_progress'].includes(record.status));
  return (
    <AppShell companyName={workspace.companyName} email={workspace.email} role={workspace.role}
      companyId={workspace.companyId} basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={false} onSignOut={signOut}>
      <main className="kl-workspace-refresh mx-auto w-full min-w-0 max-w-6xl space-y-6 pb-8">
        <header className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-[.18em] text-[#8054d8]">Gestão da empresa</p>
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div className="min-w-0">
              <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">Manutenção</h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Registre reparos, acompanhe custos e mantenha o histórico dos brinquedos e máquinas.</p>
            </div>
            <span className="inline-flex w-fit shrink-0 items-center rounded-xl border border-purple-100 bg-purple-50 px-3 py-2 text-xs font-semibold text-purple-800">{openRecords.length} {openRecords.length === 1 ? 'manutenção em aberto' : 'manutenções em aberto'}</span>
          </div>
        </header>

        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="text-lg font-bold text-slate-900">Registrar manutenção</h2>
          <p className="mt-1 text-sm leading-5 text-slate-500">Cadastre o equipamento, o motivo e os custos do serviço.</p>
          <form onSubmit={createMaintenance} className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="min-w-0 text-xs font-bold text-[#514b60] sm:col-span-2">Brinquedo ou equipamento
              <SelectField ariaLabel="Brinquedo ou equipamento" className="mt-1.5" value={productId} onChange={setProductId} options={[{ value: '', label: 'Selecione um item' }, ...products.map((product) => ({ value: product.id, label: product.name }))]} />
            </label>
            <label className="min-w-0 text-xs font-bold text-[#514b60]">Data de início
              <input className={inputClass + ' mt-1.5'} type="date" value={startedAt} onChange={(e) => setStartedAt(e.target.value)} required />
            </label>
            <label className="min-w-0 text-xs font-bold text-[#514b60]">Custo (R$)
              <input className={inputClass + ' mt-1.5'} inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} />
            </label>
            <label className="min-w-0 text-xs font-bold text-[#514b60] sm:col-span-2">Descrição do problema ou serviço
              <input className={inputClass + ' mt-1.5'} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: troca de lona, revisão do motor..." required maxLength={500} />
            </label>
            <label className="min-w-0 text-xs font-bold text-[#514b60] sm:col-span-2">Observações (opcional)
              <textarea className={inputClass + ' mt-1.5 min-h-20'} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />
            </label>
            <div className="sm:col-span-2"><button className={buttonClass} disabled={saving || products.length === 0}>{saving ? 'Salvando...' : 'Registrar manutenção'}</button></div>
          </form>
          {products.length === 0 && <p className="mt-3 text-xs text-amber-700">Não há brinquedos ou equipamentos ativos cadastrados para manutenção.</p>}
        </section>

        <section className="min-w-0 space-y-4">
          <div><h2 className="text-lg font-bold text-slate-900">Histórico de manutenções</h2><p className="mt-1 text-sm leading-5 text-slate-500">Registros da empresa, do mais recente ao mais antigo.</p></div>
          {records.length === 0 ? <div className="rounded-2xl border border-dashed border-[#dcd5e8] bg-white px-5 py-10 text-center text-sm text-[#777187]">Nenhuma manutenção registrada.</div> :
            <div className="space-y-3">
              {records.map((record) => <article key={record.id} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-purple-200">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0"><h3 className="break-words text-sm font-extrabold text-[#302a3d]">{record.products?.name ?? products.find((p) => p.id === record.product_id)?.name ?? 'Equipamento'}</h3>
                    <p className="mt-1 text-xs text-[#777187]">Início: {new Date(record.started_at + 'T00:00:00').toLocaleDateString('pt-BR')} · Custo: {Number(record.cost).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})}</p>
                  </div>
                  <span className={record.status !== 'completed' && record.status !== 'cancelled' ? 'rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-800' : 'rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800'}>{record.status === 'open' ? 'Aguardando' : record.status === 'in_progress' ? 'Em manutenção' : record.status === 'completed' ? 'Concluída' : 'Cancelada'}</span>
                </div>
                <details className="mt-2 text-xs" onToggle={(event) => { if (event.currentTarget.open && premium) void loadRecordAttachments(workspace.companyId, record.id); }}><summary className="cursor-pointer font-semibold text-[#6840bd]">Ver detalhes, observações e evidências</summary>
                  <p className="mt-2 whitespace-pre-wrap break-words leading-5 text-[#514b60]">{record.description}</p>
                  {record.notes && <p className="mt-1 whitespace-pre-wrap break-words text-[#777187]">Observações: {record.notes}</p>}
                {premium ? <div className="mt-3 flex flex-wrap items-center gap-2">
                  {attachmentsLoading.includes(record.id) && <span className="text-xs text-slate-500">Carregando evidências...</span>}
                  {(attachments[record.id] ?? []).map((attachment) => attachment.signedUrl ? <a key={attachment.id} href={attachment.signedUrl} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-purple-100 bg-purple-50 px-3 py-2 text-xs font-semibold text-[#6840bd]">Ver foto · {attachment.file_name}</a> : null)}
                  <label className="inline-flex cursor-pointer items-center rounded-lg border border-dashed border-purple-300 px-3 py-2 text-xs font-semibold text-[#6840bd] hover:bg-purple-50">{uploadingRecordId === record.id ? 'Enviando foto...' : '＋ Anexar foto'}<input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" disabled={uploadingRecordId !== null} onChange={(event) => { const file = event.currentTarget.files?.[0]; if (file) void uploadEvidence(record, file); event.currentTarget.value = ''; }} /></label>
                </div> : <Link href="/app/plans/" className="mt-3 inline-block text-xs font-semibold text-[#6840bd]">Fotos e evidências no Premium →</Link>}
                {record.completed_at && <p className="mt-2 text-xs text-emerald-700">Concluída em {new Date(record.completed_at + 'T00:00:00').toLocaleDateString('pt-BR')}</p>}
                </details>
                {['open', 'in_progress'].includes(record.status) && <button type="button" onClick={() => void finishMaintenance(record)} className="mt-3 rounded-lg border border-emerald-200 px-3 py-1.5 text-[11px] font-bold text-emerald-800 transition hover:bg-emerald-50">Marcar como concluída</button>}
              </article>)}
            </div>}
        </section>
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-600"><strong className="text-slate-800">Proteção ativa:</strong> o banco impede a criação ou alteração de locações que conflitem com períodos de manutenção, tanto no site quanto no aplicativo.</p>
      </main>
    </AppShell>
  );
}
