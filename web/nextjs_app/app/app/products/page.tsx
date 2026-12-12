'use client';
import { hasModuleData, setModuleData, useModuleData } from '../../../lib/module-data-cache';
import { useCompanyRealtimeRefresh } from '../../../lib/use-company-realtime';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '../../../components/app-shell';
import { ProductForm } from '../../../components/product-form';
import { ProductList } from '../../../components/product-list';
import { CompactListActions } from '../../../components/compact-list-actions';
import { WorkspaceModal } from '../../../components/workspace-modal';
import { SearchablePicker } from '../../../components/searchable-picker';
import { formatProductInventoryError, formatPrice, matchesProductSearch, parsePrice, type ProductFormValues, type ProductRecord, type ProductType } from '../../../lib/products';
import { useResponsivePageSize } from '../../../lib/use-responsive-page-size';
import { supabase } from '../../../lib/supabase';
import { clearWorkspaceSessionCache, getWorkspaceSessionCache, setWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type CompanyRole = 'admin' | 'staff';

const PRODUCT_COLUMNS = 'id,company_id,name,description,item_type,inventory_mode,total_quantity,daily_price,event_price,active,notes,image_path,created_at,updated_at';
type ProductPayload = {
  company_id: string;
  name: string;
  description: string | null;
  item_type: ProductType;
  inventory_mode: 'quantity';
  total_quantity: number;
  daily_price: number;
  event_price: number | null;
  active: boolean;
  notes: string | null;
  updated_at: string;
};
function toPayload(companyId: string, values: ProductFormValues): ProductPayload {
  const price = parsePrice(values.price);
  if (price === null) throw new Error('Preço inválido.');
  return {
    company_id: companyId,
    name: values.name.trim().replace(/\s+/g, ' '),
    description: values.description.trim() || null,
    item_type: values.item_type,
    inventory_mode: 'quantity',
    total_quantity: values.item_type === 'service' ? 0 : Number(values.total_quantity),
    daily_price: values.item_type === 'service' || (values.item_type === 'machine' && values.price_mode === 'event') ? 0 : price,
    event_price: values.item_type === 'service' || (values.item_type === 'machine' && values.price_mode === 'event') ? price : null,
    active: values.active,
    notes: values.notes.trim() || null,
    updated_at: new Date().toISOString(),
  };
}
function fromRecord(product: ProductRecord): ProductFormValues {
  return {
    name: product.name,
    description: product.description ?? '',
    item_type: product.item_type,
    inventory_mode: product.inventory_mode,
    total_quantity: String(product.total_quantity),
    price: String(product.item_type === 'service' || (product.item_type === 'machine' && product.event_price !== null) ? product.event_price ?? '' : product.daily_price),
    price_mode: product.item_type === 'service' || (product.item_type === 'machine' && product.event_price !== null) ? 'event' : 'daily',
    active: product.active,
    notes: product.notes ?? '',
  };
}
export default function ProductsPage() {
  const router = useRouter();
  const cachedWorkspace = getWorkspaceSessionCache();
  const workspaceScope = cachedWorkspace ? `${cachedWorkspace.userId}:${cachedWorkspace.companyId}` : '';
  const [email, setEmail] = useState(cachedWorkspace?.email ?? '');
  const [companyName, setCompanyName] = useState(cachedWorkspace?.companyName ?? '');
  const [role, setRole] = useState<CompanyRole | undefined>(cachedWorkspace?.role === 'admin' || cachedWorkspace?.role === 'staff' ? cachedWorkspace.role : undefined);
  const [companyId, setCompanyId] = useState<string | null>(cachedWorkspace?.companyId ?? null);
  const [accessLoading, setAccessLoading] = useState(!cachedWorkspace);
  const [accessError, setAccessError] = useState('');
  const [products, setProducts] = useModuleData<ProductRecord[]>('products','records',workspaceScope,[]);
  const [listLoading, setListLoading] = useState(!hasModuleData('products', workspaceScope));
  const [listError, setListError] = useState('');
  const [notice, setNotice] = useState('');
  const [totalCount, setTotalCount] = useModuleData<number>('products','totalCount',workspaceScope,0);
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
  const [typeFilter, setTypeFilter] = useState<'all' | ProductType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [refreshIndex, setRefreshIndex] = useState(0);
  useCompanyRealtimeRefresh(companyId, ['products'], () => setRefreshIndex((value) => value + 1));
  const [formOpen, setFormOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<ProductRecord | null>(null);
  const [viewingProduct, setViewingProduct] = useState<ProductRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [deletingProductId, setDeletingProductId] = useState<string | null>(null);
  const [productToDelete, setProductToDelete] = useState<ProductRecord | null>(null);
  const [formError, setFormError] = useState('');
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadAccess() {
      try {
        if (!supabase) { if (active) setAccessError('O acesso ainda não está configurado. Tente novamente mais tarde.'); return; }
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
      } finally { if (active) setAccessLoading(false); }
    }
    void loadAccess();
    return () => { active = false; };
  }, [router]);

  useEffect(() => {
    if (!companyId || !supabase) return;
    const client = supabase;
    let active = true;
    async function loadProducts() {
      setListError('');
      try {
        let rows: ProductRecord[] = [];
        let total: number | null = null;
        if (searchTerm) {
          // Search is accent-insensitive on the client, so load all filtered
          // rows in stable pages rather than silently stopping at PostgREST's
          // default 1,000-row response cap.
          for (let offset = 0; ; offset += 500) {
            let query = client.from('products').select(PRODUCT_COLUMNS)
              .eq('company_id', companyId);
            if (typeFilter !== 'all') query = query.eq('item_type', typeFilter);
            if (statusFilter !== 'all') query = query.eq('active', statusFilter === 'active');
            const { data: batch, error: pageError } = await query
              .order('name', { ascending: true }).order('id', { ascending: true })
              .range(offset, offset + 499);
            if (pageError) { setListError('Não foi possível carregar o catálogo. Tente novamente.'); return; }
            const pageRows = (batch ?? []) as ProductRecord[];
            rows.push(...pageRows);
            if (pageRows.length < 500) break;
          }
          total = rows.filter((product) => matchesProductSearch(product, searchTerm)).length;
          rows = rows.filter((product) => matchesProductSearch(product, searchTerm))
            .slice(page * pageSize, (page + 1) * pageSize);
        } else {
          let query = client.from('products').select(PRODUCT_COLUMNS, { count: 'exact' })
            .eq('company_id', companyId).order('name', { ascending: true });
          if (typeFilter !== 'all') query = query.eq('item_type', typeFilter);
          if (statusFilter !== 'all') query = query.eq('active', statusFilter === 'active');
          const { data, error, count } = await query.range(page * pageSize, (page + 1) * pageSize - 1);
          if (error) { setListError('Não foi possível carregar o catálogo. Tente novamente.'); return; }
          rows = (data ?? []) as ProductRecord[];
          total = count ?? 0;
        }
        if (!active) return;
        // Sign all visible product images in one Storage request instead of
        // issuing one network round-trip per product on every page load.
        const imagePaths = rows.map((product) => product.image_path).filter((path): path is string => Boolean(path));
        const signedUrlsByPath = new Map<string, string>();
        if (imagePaths.length) {
          const { data: signedImages } = await client.storage.from('product-images').createSignedUrls(imagePaths, 3600);
          for (const signedImage of signedImages ?? []) {
            if (signedImage.path && signedImage.signedUrl) signedUrlsByPath.set(signedImage.path, signedImage.signedUrl);
          }
        }
        const records = rows.map((product) => ({
          ...product,
          image_url: product.image_path ? signedUrlsByPath.get(product.image_path) ?? null : null,
        }));
        if (!active) return;
        const cached = getWorkspaceSessionCache();
        const scope = cached?.companyId === companyId ? `${cached.userId}:${cached.companyId}` : '';
        setModuleData('products','records',scope,records);
        setModuleData('products','totalCount',scope,total ?? 0);
        setTotalCount(total ?? 0);
        setProducts(records);
      } catch {
        if (active) setListError('Ocorreu um erro ao carregar o catálogo. Confira sua conexão.');
      } finally { if (active) setListLoading(false); }
    }
    void loadProducts();
    return () => { active = false; };
  }, [companyId, page, pageSize, searchTerm, typeFilter, statusFilter, refreshIndex]);

  function openNewProduct() { setEditingProduct(null); setFormError(''); setFormOpen(true); setNotice(''); }
  function openEditProduct(product: ProductRecord) { setEditingProduct(product); setFormError(''); setFormOpen(true);  setNotice(''); }
  function closeForm() { if (saving) return; setFormOpen(false); setEditingProduct(null); setFormError(''); }
  async function saveProduct(values: ProductFormValues, imageFile: File | null, removeImage: boolean) {
    if (!supabase || !companyId || saving) return;
    setSaving(true); setFormError(''); setNotice('');
    let uploadedPath: string | null = null;
    try {
      const payload = toPayload(companyId, values);
      if (editingProduct) {
        let nextImagePath = editingProduct.image_path;
        if (imageFile) {
          const extension = imageFile.type === 'image/png' ? 'png' : imageFile.type === 'image/webp' ? 'webp' : 'jpg';
          uploadedPath = `${companyId}/${editingProduct.id}/${crypto.randomUUID()}.${extension}`;
          const { error: uploadError } = await supabase.storage.from('product-images').upload(uploadedPath, imageFile, { contentType: imageFile.type, cacheControl: '3600', upsert: false });
          if (uploadError) { setFormError('Não foi possível enviar a foto. Verifique o arquivo e tente novamente.'); return; }
          nextImagePath = uploadedPath;
        } else if (removeImage) nextImagePath = null;
        const { error } = await supabase.from('products').update({ ...payload, image_path: nextImagePath })
          .eq('id', editingProduct.id).eq('company_id', companyId).select('id').single();
        if (error) {
          if (uploadedPath) await supabase.storage.from('product-images').remove([uploadedPath]);
          setFormError(formatProductInventoryError(error.message, 'Não foi possível atualizar o item. Confira os dados e tente novamente.')); return;
        }
        if ((imageFile || removeImage) && editingProduct.image_path) await supabase.storage.from('product-images').remove([editingProduct.image_path]);
        setNotice('Item atualizado com sucesso.');
      } else {
        const { data: created, error } = await supabase.from('products').insert(payload).select('id').single();
        if (error || !created) { setFormError('Não foi possível cadastrar o item. Confira os dados e tente novamente.'); return; }
        if (imageFile) {
          const extension = imageFile.type === 'image/png' ? 'png' : imageFile.type === 'image/webp' ? 'webp' : 'jpg';
          uploadedPath = `${companyId}/${created.id}/${crypto.randomUUID()}.${extension}`;
          const { error: uploadError } = await supabase.storage.from('product-images').upload(uploadedPath, imageFile, { contentType: imageFile.type, cacheControl: '3600', upsert: false });
          if (uploadError) {
            await supabase.from('products').delete().eq('id', created.id).eq('company_id', companyId);
            setFormError('Não foi possível enviar a foto. O cadastro não foi concluído; verifique o arquivo e tente novamente.'); return;
          }
          const { error: imageUpdateError } = await supabase.from('products').update({ image_path: uploadedPath }).eq('id', created.id).eq('company_id', companyId);
          if (imageUpdateError) {
            await supabase.storage.from('product-images').remove([uploadedPath]);
            await supabase.from('products').delete().eq('id', created.id).eq('company_id', companyId);
            setFormError('Não foi possível salvar a foto. O cadastro não foi concluído; tente novamente.'); return;
          }
        }
        setNotice('Item cadastrado com sucesso.');
      }
      setFormOpen(false); setEditingProduct(null); setPage(0); 
      setRefreshIndex((current) => current + 1);
    } catch {
      if (uploadedPath) await supabase.storage.from('product-images').remove([uploadedPath]);
      setFormError('Ocorreu um erro ao salvar o item. Confira sua conexão e tente novamente.');
    } finally { setSaving(false); }
  }
  async function deleteProduct(product: ProductRecord) {
    if (!supabase || !companyId || deletingProductId) return;
    setDeletingProductId(product.id); setListError(''); setNotice('');
    try {
      // Storage RLS validates product-images/<company>/<product>/... against
      // the product row. Remove the image while that row still exists, and
      // keep a copy so a failed database deletion can restore it.
      let imageBackup: Blob | null = null;
      let imageRemoved = false;
      if (product.image_path) {
        const storage = supabase.storage.from('product-images');
        const { data: backup, error: downloadError } = await storage.download(product.image_path);
        if (downloadError || !backup) {
          setListError('Não foi possível preparar a remoção da foto. O item não foi excluído; tente novamente.');
          return;
        }
        imageBackup = backup;
        const { error: imageDeleteError } = await storage.remove([product.image_path]);
        if (imageDeleteError) {
          setListError('Não foi possível remover a foto do item. O cadastro foi mantido; tente novamente.');
          return;
        }
        imageRemoved = true;
      }

      const { data: deleted, error } = await supabase.from('products').delete()
        .eq('id', product.id).eq('company_id', companyId).select('id').maybeSingle();
      if (error || !deleted) {
        const { data: remainingProduct, error: verifyError } = await supabase.from('products')
          .select('id').eq('id', product.id).eq('company_id', companyId).maybeSingle();
        if (!verifyError && remainingProduct && imageRemoved && imageBackup && product.image_path) {
          const { error: restoreError } = await supabase.storage.from('product-images').upload(
            product.image_path, imageBackup,
            { contentType: imageBackup.type || 'image/jpeg', cacheControl: '3600', upsert: true },
          );
          if (restoreError) {
            setListError('O item não foi excluído e a foto não pôde ser restaurada automaticamente. Entre em contato com o suporte.');
            return;
          }
        } else if (verifyError) {
          setListError('Não foi possível confirmar a exclusão. Atualize a lista antes de tentar novamente.');
          return;
        } else if (!remainingProduct) {
          // A request may have completed even if its response was interrupted.
          setNotice('Item excluído com sucesso.');
          if (products.length === 1 && page > 0) setPage((current) => current - 1);
          setRefreshIndex((current) => current + 1);
          return;
        }
        setListError(error?.code === '23503'
          ? 'Não é possível excluir este item porque ele possui histórico de locações, estoque ou manutenção. Você pode deixá-lo inativo.'
          : 'Não foi possível excluir o item. Verifique se sua conta tem permissão de administrador ou proprietário.');
        return;
      }
      setNotice('Item excluído com sucesso.');
      if (products.length === 1 && page > 0) setPage((current) => current - 1);
      setRefreshIndex((current) => current + 1);
    } catch {
      setListError('Ocorreu um erro ao excluir o item. Confira sua conexão e tente novamente.');
    } finally { setDeletingProductId(null); setProductToDelete(null); }
  }
  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPage(0); setSearchTerm(searchDraft.trim());  setNotice('');
    setRefreshIndex((current) => current + 1);
  }
  function changeFilter(type: 'type' | 'status', value: string) {
    setPage(0);
    if (type === 'type') setTypeFilter(value as 'all' | ProductType);
    else setStatusFilter(value as 'all' | 'active' | 'inactive');
    
  }
  function clearFilters() {
    setSearchDraft(''); setSearchTerm(''); setTypeFilter('all'); setStatusFilter('all'); setPage(0);
    setRefreshIndex((current) => current + 1);
  }
  async function signOut() {
    if (!supabase || signingOut) return;
    setSigningOut(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) { setListError('Não foi possível encerrar sua sessão. Tente novamente.'); return; }
      clearWorkspaceSessionCache();
      router.push('/login/');
    } catch { setListError('Não foi possível encerrar sua sessão. Tente novamente.'); }
    finally { setSigningOut(false); }
  }

  if (accessLoading) return <main className="grid min-h-screen place-items-center bg-[#f8f7fc] px-5"><p role="status" className="rounded-2xl border border-purple-100 bg-white px-6 py-5 text-sm text-gray-600 shadow-sm">Verificando seu acesso...</p></main>;
  if (accessError) return <main className="grid min-h-screen place-items-center bg-[#f8f7fc] px-5"><section className="w-full max-w-md rounded-2xl border border-purple-100 bg-white p-6 shadow-sm"><h1 className="text-xl font-bold">Não foi possível abrir o catálogo</h1><p role="alert" className="mt-3 text-sm leading-6 text-gray-600">{accessError}</p><button type="button" onClick={() => window.location.reload()} className="mt-5 rounded-xl bg-[#8054d8] px-4 py-3 text-sm font-semibold text-white">Tentar novamente</button></section></main>;
  if (!companyId) return null;
  return (
    <AppShell companyName={companyName} email={email} role={role} companyId={companyId ?? undefined} basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={signingOut} onSignOut={signOut}>
      <section className="kl-workspace-refresh" aria-labelledby="products-title">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#8054d8]">Gestão da empresa</p><h1 id="products-title" className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Catálogo</h1><p className="mt-2 text-sm text-gray-500">Organize brinquedos, máquinas, serviços, preços e disponibilidade.</p></div>
          {!formOpen && <CompactListActions searchOpen={searchOpen} onToggleSearch={() => setSearchOpen((value) => !value)} onAdd={openNewProduct} addLabel="Novo item" />}
        </div>
        {notice && !formOpen && <p role="status" className="mb-4 rounded-xl border border-green-100 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</p>}
        {productToDelete && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget && !deletingProductId) setProductToDelete(null); }}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="delete-product-title" aria-describedby="delete-product-description" className="w-full max-w-md rounded-2xl border border-purple-100 bg-white p-6 shadow-2xl sm:p-7">
            <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-xl text-red-600" aria-hidden="true">!</div>
            <h2 id="delete-product-title" className="text-xl font-bold tracking-tight text-gray-900">Excluir item?</h2>
            <p id="delete-product-description" className="mt-2 text-sm leading-6 text-gray-600">Tem certeza de que deseja excluir <strong className="font-semibold text-gray-900">{productToDelete.name}</strong>? Essa ação não poderá ser desfeita.</p>
            <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button type="button" disabled={Boolean(deletingProductId)} onClick={() => setProductToDelete(null)} className="rounded-xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60">Cancelar</button>
              <button type="button" disabled={Boolean(deletingProductId)} onClick={() => { if (productToDelete) void deleteProduct(productToDelete); }} className="rounded-xl bg-red-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-60">{deletingProductId ? 'Excluindo...' : 'Sim, excluir'}</button>
            </div>
          </section>
        </div>}
        <WorkspaceModal open={formOpen} title={editingProduct ? "Editar item do catálogo" : "Novo item do catálogo"} description="Configure informações, preço, estoque e disponibilidade." onClose={closeForm} size="lg"><ProductForm key={editingProduct?.id ?? "new-product"} initialValues={editingProduct ? fromRecord(editingProduct) : undefined} initialImageUrl={editingProduct?.image_url ?? null} saving={saving} error={formError} onCancel={closeForm} onSubmit={saveProduct} /></WorkspaceModal>
        <WorkspaceModal open={Boolean(viewingProduct)} title={viewingProduct ? viewingProduct.name : 'Detalhes do item'} description="Informações completas do catálogo." onClose={() => setViewingProduct(null)} size="lg">
          {viewingProduct && <div className="space-y-5">
            <div className="flex flex-wrap items-start gap-4 rounded-2xl bg-purple-50 p-4">
              {viewingProduct.image_url ? <div role="img" aria-label={'Foto de ' + viewingProduct.name} className="size-24 shrink-0 rounded-xl bg-cover bg-center" style={{ backgroundImage: 'url("' + viewingProduct.image_url + '")' }} /> : <div className="grid size-24 shrink-0 place-items-center rounded-xl bg-white text-3xl">📦</div>}
              <div className="min-w-0 flex-1"><span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-purple-700">{viewingProduct.item_type === 'toy' ? 'Brinquedo' : viewingProduct.item_type === 'machine' ? 'Máquina' : 'Serviço'}</span><p className="mt-3 text-2xl font-bold text-gray-900">{formatPrice(viewingProduct.item_type === 'toy' || (viewingProduct.item_type === 'machine' && viewingProduct.event_price === null) ? viewingProduct.daily_price : viewingProduct.event_price)}</p><p className="mt-1 text-xs text-gray-500">{viewingProduct.item_type === 'toy' || (viewingProduct.item_type === 'machine' && viewingProduct.event_price === null) ? 'Por diária' : 'Por evento'}</p></div>
              <span className={viewingProduct.active ? 'rounded-full bg-green-100 px-3 py-1 text-xs font-semibold text-green-700' : 'rounded-full bg-gray-200 px-3 py-1 text-xs font-semibold text-gray-600'}>{viewingProduct.active ? 'Ativo' : 'Inativo'}</span>
            </div>
            <dl className="grid gap-4 sm:grid-cols-2"><div><dt className="text-xs font-semibold text-gray-400">Descrição</dt><dd className="mt-1 whitespace-pre-wrap text-sm text-gray-800">{viewingProduct.description || 'Não informada'}</dd></div><div><dt className="text-xs font-semibold text-gray-400">Estoque</dt><dd className="mt-1 text-sm text-gray-800">{viewingProduct.item_type === 'service' ? 'Não se aplica' : viewingProduct.total_quantity + (viewingProduct.total_quantity === 1 ? ' unidade' : ' unidades')}</dd></div><div className="sm:col-span-2"><dt className="text-xs font-semibold text-gray-400">Observações internas</dt><dd className="mt-1 whitespace-pre-wrap text-sm text-gray-800">{viewingProduct.notes || 'Nenhuma observação'}</dd></div></dl>
            <div className="flex justify-end gap-2 border-t border-gray-100 pt-4"><button type="button" onClick={() => setViewingProduct(null)} className="rounded-xl border border-gray-200 px-5 py-3 text-sm font-semibold text-gray-700">Fechar</button><button type="button" onClick={() => { const selected=viewingProduct; setViewingProduct(null); openEditProduct(selected); }} className="rounded-xl bg-[#8054d8] px-5 py-3 text-sm font-semibold text-white">Editar item</button></div>
          </div>}
        </WorkspaceModal>
        {searchOpen && <form onSubmit={submitSearch} className="mb-4 rounded-2xl border border-purple-100 bg-white p-3">
          <label htmlFor="product-search" className="sr-only">Pesquisar itens</label>
          <input id="product-search" type="search" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Buscar por nome, descrição ou observações" className="block w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100" />
          <div className="mt-3 flex flex-col gap-3 border-t border-gray-100 pt-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="mb-2 text-xs font-semibold text-gray-500">Mostrar</p>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por tipo">
                {([{ value: 'all', label: 'Todos' }, { value: 'toy', label: 'Brinquedos' }, { value: 'machine', label: 'Máquinas' }, { value: 'service', label: 'Serviços' }] as const).map((option) => (
                  <button key={option.value} type="button" aria-pressed={typeFilter === option.value} onClick={() => changeFilter('type', option.value)}
                    className={typeFilter === option.value ? 'rounded-full bg-[#8054d8] px-4 py-2 text-sm font-semibold text-white' : 'rounded-full border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-600 hover:border-purple-200 hover:text-[#6840bd]'}>
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="text-xs font-semibold text-gray-500">Situação
                <div className="mt-1"><SearchablePicker title="Filtrar produtos por situação" value={statusFilter} options={[
                  { value: 'all', label: 'Todas' }, { value: 'active', label: 'Ativos' }, { value: 'inactive', label: 'Inativos' },
                ]} placeholder="Todas" searchPlaceholder="Buscar situação..." emptyText="Nenhuma situação encontrada." onChange={(value) => changeFilter('status', value)} /></div>
              </div>
              <button type="submit" className="rounded-xl bg-gray-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-gray-700">Pesquisar</button>
              <button type="button" onClick={clearFilters} className="rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold text-gray-700">Limpar</button>
            </div>
          </div>
        </form>}
        {listError && <div className="mb-4 flex flex-col gap-3 rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between"><p role="alert">{listError}</p><button type="button" onClick={() => setRefreshIndex((current) => current + 1)} className="font-semibold underline">Tentar novamente</button></div>}
        <ProductList products={products} loading={listLoading} totalCount={totalCount} page={page} pageSize={pageSize} onPageChange={(next) => { setPage(next);  }} onEdit={openEditProduct} onView={setViewingProduct} onDelete={role === 'admin' ? (product) => setProductToDelete(product) : undefined} />
      </section>
    </AppShell>
  );
}
