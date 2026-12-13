'use client';
import { AppSelect } from '../../../components/ui/app-select';
import { formatCpfInput, formatPhoneInput, onlyCpfDigits } from '../../../lib/formatting';
import { hasModuleData, setModuleData, useModuleData } from '../../../lib/module-data-cache';
import { useCompanyRealtimeRefresh } from '../../../lib/use-company-realtime';

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '../../../components/app-shell';
import { CompactListActions } from '../../../components/compact-list-actions';
import { supabase } from '../../../lib/supabase';
import { useResponsivePageSize } from '../../../lib/use-responsive-page-size';
import { Pagination } from '../../../components/pagination';
import { clearWorkspaceSessionCache, getWorkspaceSessionCache, setWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type Role = 'admin' | 'staff';
type Customer = { id: string; name: string; phone: string | null; email?: string | null; cpf?: string | null; address?: string | null };
type Product = { id: string; name: string; daily_price: number | string; event_price: number | string | null; item_type: string };
type QuoteItem = { product_id: string; quantity: number; unit_price: number };
type QuoteLine = { quote_id: string; product_id?: string; description: string; quantity: number; unit_price: number | string; subtotal: number | string };
type QuoteDocItem = { product_id?: string; name?: string; description?: string; quantity: number; unit_price: number | string; subtotal?: number | string };
type QuoteSnapshot = {
  company?: { name?: string; logo_url?: string; logo_path?: string; instagram?: string; tagline?: string; phone?: string; email?: string; address?: string };
  customer?: { name?: string; phone?: string; email?: string; document?: string; address?: string };
  event?: { date?: string; name?: string; local?: string; start_time?: string; end_time?: string; delivery_method?: 'delivery'|'customer_pickup' };
  document?: { title?: string; subtitle?: string; description?: string; inclusions?: string; closing?: string };
  items?: QuoteDocItem[];
  pricing?: { subtotal?: number; delivery_fee?: number; discount?: number; total?: number };
  notes?: string;
};
type Quote = { id: string; quote_number: number; customer_id: string | null; status: string; issue_date: string; valid_until: string | null; event_date: string | null; start_time:string|null; end_time:string|null; delivery_method:'delivery'|'customer_pickup'; delivery_address:string|null; delivery_fee:number|string; discount:number|string; subtotal:number|string; total_amount: number | string; notes: string | null; quote_snapshot?: QuoteSnapshot | null };
type PagedQuery<T> = { range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }> };
async function fetchAllRows<T>(query: PagedQuery<T>): Promise<{ data: T[] | null; error: { message: string } | null }> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await query.range(offset, offset + 499);
    if (error) return { data: null, error };
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < 500) return { data: rows, error: null };
  }
}


const money = (value: number | string) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value || 0));
const today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-'); };
const statusLabel: Record<string,string> = { draft:'Rascunho', sent:'Enviado', accepted:'Aprovado', rejected:'Recusado', expired:'Expirado', converted:'Convertido em locação', cancelled:'Cancelado' };
const statusTone: Record<string,string> = { draft:'bg-slate-100 text-slate-700', sent:'bg-blue-50 text-blue-700', accepted:'bg-emerald-50 text-emerald-700', rejected:'bg-rose-50 text-rose-700', expired:'bg-amber-50 text-amber-700', converted:'bg-violet-50 text-violet-700', cancelled:'bg-slate-100 text-slate-500' };

export default function QuotesPage() {
  const router = useRouter();
  const cachedWorkspace = getWorkspaceSessionCache();
  const workspaceScope = cachedWorkspace ? `${cachedWorkspace.userId}:${cachedWorkspace.companyId}` : '';
  const [companyId,setCompanyId] = useState('');
  const [companyName,setCompanyName] = useState('');
  const [companyLogoUrl,setCompanyLogoUrl] = useState('');
  const [logoUploading,setLogoUploading] = useState(false);
  const [companySettings,setCompanySettings] = useState<Record<string, string>>({});
  const [editCompanyName,setEditCompanyName] = useState('');
  const [editCompanyTagline,setEditCompanyTagline] = useState('');
  const [editCompanyInstagram,setEditCompanyInstagram] = useState('');
  const [editCompanyPhone,setEditCompanyPhone] = useState('');
  const [editCompanyAddress,setEditCompanyAddress] = useState('');
  const [email,setEmail] = useState('');
  const [role,setRole] = useState<Role>();
  const [loading,setLoading] = useState(!hasModuleData('quotes', workspaceScope));
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [notice,setNotice] = useState('');
  const [customers,setCustomers] = useModuleData<Customer[]>('quotes','customers',workspaceScope,[]);
  const [products,setProducts] = useModuleData<Product[]>('quotes','products',workspaceScope,[]);
  const [quotes,setQuotes] = useModuleData<Quote[]>('quotes','quotes',workspaceScope,[]);
  const [quoteLines,setQuoteLines] = useModuleData<Record<string,QuoteLine[]>>('quotes','quoteLines',workspaceScope,{});
  const [names,setNames] = useModuleData<Record<string,string>>('quotes','names',workspaceScope,{});
  const [showForm,setShowForm] = useState(false);
  const [customerId,setCustomerId] = useState('');
  const [validUntil,setValidUntil] = useState('');
  const [eventDate,setEventDate] = useState('');
  const [startTime,setStartTime] = useState('09:00');
  const [endTime,setEndTime] = useState('18:00');
  const [deliveryMethod,setDeliveryMethod] = useState<'delivery'|'customer_pickup'>('delivery');
  const [address,setAddress] = useState('');
  const [deliveryFee,setDeliveryFee] = useState('0');
  const [discount,setDiscount] = useState('0');
  const [notes,setNotes] = useState('');
  const [includeMaterials,setIncludeMaterials] = useState(false);
  const [includeTeam,setIncludeTeam] = useState(false);
  const [otherInclusions,setOtherInclusions] = useState('');
  const [items,setItems] = useState<QuoteItem[]>([]);
  const [productId,setProductId] = useState('');
  const [quantity,setQuantity] = useState('1');
  const [unitPrice,setUnitPrice] = useState('');
  const [printQuote,setPrintQuote] = useState<Quote|null>(null);
  const [deleteQuoteCandidate,setDeleteQuoteCandidate] = useState<Quote|null>(null);
  const [deletingQuote,setDeletingQuote] = useState(false);
  const [editingQuote,setEditingQuote] = useState<Quote|null>(null);
  const [savingEdit,setSavingEdit] = useState(false);
  const [editCustomerId,setEditCustomerId] = useState('');
  const [editCustomerName,setEditCustomerName] = useState('');
  const [editCustomerPhone,setEditCustomerPhone] = useState('');
  const [editCustomerEmail,setEditCustomerEmail] = useState('');
  const [editCustomerDocument,setEditCustomerDocument] = useState('');
  const [editEventDate,setEditEventDate] = useState('');
  const [editEventName,setEditEventName] = useState('');
  const [editLocal,setEditLocal] = useState('');
  const [editStartTime,setEditStartTime] = useState('');
  const [editEndTime,setEditEndTime] = useState('');
  const [editDeliveryMethod,setEditDeliveryMethod] = useState<'delivery'|'customer_pickup'>('delivery');
  const [editTitle,setEditTitle] = useState('ORÇAMENTO COMERCIAL');
  const [editSubtitle,setEditSubtitle] = useState('Proposta de locação');
  const [editDescription,setEditDescription] = useState('');
  const [editInclusions,setEditInclusions] = useState('');
  const [editClosing,setEditClosing] = useState('Agradecemos pela oportunidade de fazer parte do seu evento! Será um prazer levar diversão e alegria para sua comemoração.');
  const [editNotes,setEditNotes] = useState('');
  const [editItemsText,setEditItemsText] = useState('');
  const [editDeliveryFee,setEditDeliveryFee] = useState('0');
  const [editDiscount,setEditDiscount] = useState('0');
  const [page,setPage] = useState(0);
  const [searchOpen,setSearchOpen] = useState(false);
  const [searchDraft,setSearchDraft] = useState('');
  const [searchTerm,setSearchTerm] = useState('');
  const pageSize = useResponsivePageSize();
  const normalizedSearch = searchTerm.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLocaleLowerCase('pt-BR');
  const filteredQuotes = quotes.filter(q => {
    if (!normalizedSearch) return true;
    const snapshot = q.quote_snapshot;
    const customer = snapshot?.customer?.name ?? names[q.customer_id ?? ''] ?? '';
    const itemNames = (snapshot?.items ?? quoteLines[q.id] ?? []).map(item => item.description ?? ('name' in item ? item.name : '') ?? '').join(' ');
    const searchable = [String(q.quote_number), customer, statusLabel[q.status] ?? q.status, q.event_date ?? '', q.issue_date, itemNames].join(' ').normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLocaleLowerCase('pt-BR');
    return searchable.includes(normalizedSearch);
  });
  const visibleQuotes = filteredQuotes.slice(page * pageSize, (page + 1) * pageSize);
  function submitSearch(event:FormEvent<HTMLFormElement>) { event.preventDefault(); setSearchTerm(searchDraft.trim()); setPage(0); }
  function clearSearch() { setSearchDraft(''); setSearchTerm(''); setSearchOpen(false); setPage(0); }

  const load = useCallback(async () => {
    await Promise.resolve();
    if (!supabase) { setError('A conexão com o banco não está configurada.'); setLoading(false); return; }
    const client = supabase;
    const { data:{user}, error:authError } = await client.auth.getUser();
    if (authError || !user) { clearWorkspaceSessionCache(); router.replace('/login/'); return; }
    setEmail(user.email ?? '');
    const cached=getWorkspaceSessionCache();let workspaceCompanyId:string;let workspaceCompanyName:string;let workspaceRole:Role;
    if(cached?.userId===user.id){workspaceCompanyId=cached.companyId;workspaceCompanyName=cached.companyName;workspaceRole=cached.role as Role;}
    else {const { data:m, error:mError } = await client.from('company_members').select('company_id,role,companies(name,contract_logo_url,contract_settings)').eq('user_id',user.id).limit(1).maybeSingle();
      if (mError || !m?.company_id) { setError('Não foi possível identificar a empresa da sua conta.'); setLoading(false); return; }
      const c = Array.isArray(m.companies) ? m.companies[0] : m.companies;
      workspaceCompanyId=m.company_id;workspaceCompanyName=c?.name ?? 'Minha empresa';workspaceRole=m.role as Role;setCompanyLogoUrl(c?.contract_logo_url??'');setCompanySettings((c?.contract_settings??{}) as Record<string, string>);
      setWorkspaceSessionCache({userId:user.id,email:user.email??'',companyName:workspaceCompanyName,companyId:workspaceCompanyId,role:workspaceRole});}
    setCompanyId(workspaceCompanyId); setCompanyName(workspaceCompanyName); setRole(workspaceRole);
    const [cr,pr,qr,companyResult] = await Promise.all([
      fetchAllRows<Customer>(client.from('customers').select('id,name,phone,email,cpf,address').eq('company_id',workspaceCompanyId).order('name').order('id')),
      fetchAllRows<Product>(client.from('products').select('id,name,daily_price,event_price,item_type').eq('company_id',workspaceCompanyId).eq('active',true).order('name').order('id')),
      fetchAllRows<Quote>(client.from('rental_quotes').select('id,quote_number,customer_id,status,issue_date,valid_until,event_date,start_time,end_time,delivery_method,delivery_address,delivery_fee,discount,subtotal,total_amount,notes,quote_snapshot').eq('company_id',workspaceCompanyId).order('created_at',{ascending:false}).order('id',{ascending:false})),
      client.from('companies').select('name,contract_logo_url,contract_settings').eq('id',workspaceCompanyId).maybeSingle()
    ]);
    if (cr.error || pr.error || qr.error || companyResult.error) setError('Não foi possível carregar os dados de orçamento.');
    else {
      const scope = `${user.id}:${workspaceCompanyId}`;
      const customerData = cr.data ?? [];
      const productData = pr.data ?? [];
      const quoteData = qr.data ?? [];
      const customerNames = Object.fromEntries(customerData.map(x=>[x.id,x.name]));
      const quoteIds = quoteData.map(q => q.id);
      const grouped: Record<string,QuoteLine[]> = {};
      const quoteBatches = Array.from({length:Math.ceil(quoteIds.length/300)},(_,index)=>quoteIds.slice(index*300,(index+1)*300));
      const lineParts = await Promise.all(quoteBatches.map(ids=>fetchAllRows<QuoteLine>(client.from('rental_quote_items').select('quote_id,product_id,description,quantity,unit_price,subtotal').eq('company_id',workspaceCompanyId).in('quote_id',ids).order('quote_id').order('product_id'))));
      const linesError = lineParts.find(part=>part.error)?.error;
      if(linesError) setError('Não foi possível carregar os itens dos orçamentos.');
      else for (const line of lineParts.flatMap(part=>part.data??[])) (grouped[line.quote_id] ??= []).push(line);
      // The first full-page load may start with an empty workspace scope. Seed
      // the verified user/company cache explicitly so the scope change caused
      // by setWorkspaceSessionCache cannot reset these freshly fetched values.
      setModuleData('quotes', 'customers', scope, customerData);
      setModuleData('quotes', 'products', scope, productData);
      setModuleData('quotes', 'quotes', scope, quoteData);
      setModuleData('quotes', 'quoteLines', scope, grouped);
      setModuleData('quotes', 'names', scope, customerNames);
      setCustomers(customerData);
      setProducts(productData);
      setQuotes(quoteData);
      setQuoteLines(grouped);
      setNames(customerNames);
      const loadedSettings=(companyResult.data?.contract_settings??{}) as Record<string,string>;
      setCompanySettings(loadedSettings);
      const logoPath=loadedSettings.logo_path;
      if(logoPath){const {data:logoData}=await client.storage.from('company-branding').createSignedUrl(logoPath,3600);setCompanyLogoUrl(logoData?.signedUrl??'');}
      else setCompanyLogoUrl(companyResult.data?.contract_logo_url??'');
    }
    setLoading(false);
  }, [router]);
  useCompanyRealtimeRefresh(companyId, ['rental_quotes', 'rental_quote_items', 'customers', 'products'], () => { void load(); });
  // This effect starts an asynchronous data request; state updates occur after the request resolves.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(()=>{ void load(); },[load]);

  const subtotal = useMemo(()=>items.reduce((sum,item)=>sum+item.quantity*item.unit_price,0),[items]);
  const total = Math.max(0,subtotal+(Number(deliveryFee)||0)-(Number(discount)||0));
  async function saveCompanyLogo(file:File){
    if(!supabase||!companyId||role!=='admin')return;
    if(!['image/png','image/jpeg'].includes(file.type)){setError('Use uma imagem PNG ou JPG.');return;}
    if(file.size>3*1024*1024){setError('A logo deve ter no máximo 3 MB.');return;}
    setLogoUploading(true);setError('');
    try{
      const ext=file.type==='image/png'?'png':'jpg';const path=companyId+'/logo-empresa.'+ext;
      const {error:uploadError}=await supabase.storage.from('company-branding').upload(path,file,{upsert:true,contentType:file.type});if(uploadError)throw uploadError;
      const {data:current,error:readError}=await supabase.from('companies').select('contract_settings').eq('id',companyId).single();if(readError)throw readError;
      const next={...((current?.contract_settings??{}) as Record<string,string>),...companySettings,logo_path:path};
      const {data:saved,error:saveError}=await supabase.from('companies').update({contract_settings:next}).eq('id',companyId).select('id,contract_settings').single();if(saveError)throw saveError;
      const savedSettings=(saved?.contract_settings??{}) as Record<string,string>;if(savedSettings.logo_path!==path)throw new Error('O banco não confirmou o caminho da logo.');
      const {data:urlData,error:urlError}=await supabase.storage.from('company-branding').createSignedUrl(path,3600);if(urlError||!urlData?.signedUrl)throw urlError??new Error('Não foi possível gerar a prévia segura.');
      setCompanySettings(savedSettings);setCompanyLogoUrl(urlData.signedUrl);setNotice('Logo enviada, salva na empresa e pronta para aparecer nos orçamentos.');
    }catch(e){setError('Não foi possível salvar a logo: '+(e instanceof Error?e.message:'erro inesperado'));}
    finally{setLogoUploading(false);}
  }
  function addItem() {
    const product=products.find(p=>p.id===productId);
    const qty=Number(quantity), price=Number(unitPrice);
    if (!product || !Number.isInteger(qty) || qty<1 || !Number.isFinite(price) || price<0) { setError('Confira o item, a quantidade e o preço.'); return; }
    if (items.some(item => item.product_id === product.id)) { setError('Este item já foi adicionado ao orçamento. Ajuste a quantidade na linha existente ou remova antes de adicionar novamente.'); return; }
    setItems(current=>[...current,{product_id:product.id,quantity:qty,unit_price:price}]);
    setProductId(''); setQuantity('1'); setUnitPrice(''); setError('');
  }
  async function saveQuote(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !companyId || busy) return;
    if (!customerId || items.length===0) { setError('Selecione o cliente e adicione pelo menos um item.'); return; }
    if (deliveryMethod==='delivery' && !address.trim()) { setError('Informe o endereço de entrega.'); return; }
    setBusy(true); setError('');
    const {data:createdQuoteId,error:saveError}=await supabase.rpc('create_rental_quote_with_items',{
      p_company_id:companyId,p_customer_id:customerId,p_valid_until:validUntil||null,
      p_event_date:eventDate||null,p_start_time:startTime||null,p_end_time:endTime||null,
      p_delivery_method:deliveryMethod,p_delivery_address:address,
      p_delivery_fee:Number(deliveryFee)||0,p_discount:Number(discount)||0,p_notes:notes,
      p_items:items
    });
    if (saveError) setError(saveError.message || 'Não foi possível salvar o orçamento.');
    else {
      const customer=customers.find(c=>c.id===customerId);
      const selectedItems=items.map(item=>{const product=products.find(p=>p.id===item.product_id);return {product_id:item.product_id,name:product?.name??'Item',description:product?.name??'Item',quantity:item.quantity,unit_price:item.unit_price,subtotal:item.quantity*item.unit_price};});
      const snapshot:QuoteSnapshot={company:{name:companyName,logo_url:companyLogoUrl,logo_path:companySettings.logo_path??'',instagram:companySettings.instagram??'',tagline:companySettings.tagline??'Locação de brinquedos para festas e eventos',phone:companySettings.phone??'',email:companySettings.email??'',address:companySettings.address??''},customer:{name:customer?.name??'',phone:customer?.phone??'',email:customer?.email??'',document:customer?.cpf??'',address:customer?.address??''},event:{date:eventDate, name:'',local:address,start_time:startTime,end_time:endTime,delivery_method:deliveryMethod},document:{title:'ORÇAMENTO COMERCIAL',subtitle:'Proposta de locação',description:'Apresentamos nossa proposta de locação para tornar seu evento ainda mais especial.',inclusions:[includeMaterials?'Todo o material necessário':'',includeTeam?'Equipe de atendimento':'',otherInclusions.trim()].filter(Boolean).join('\n'),closing:'Agradecemos pela oportunidade! Será um prazer fazer parte do seu evento.'},items:selectedItems,pricing:{delivery_fee:Number(deliveryFee)||0,discount:Number(discount)||0,subtotal,total},notes};
      if (!createdQuoteId || typeof createdQuoteId !== 'string') {
        setError('O orçamento foi registrado, mas o sistema não confirmou seu identificador. Atualize a lista antes de tentar novamente.');
        setShowForm(false);
        await load();
      } else {
        const {error:snapshotError}=await supabase.rpc('save_rental_quote_snapshot',{p_quote_id:createdQuoteId,p_snapshot:snapshot});
        setShowForm(false); setCustomerId('');setItems([]);setAddress('');setNotes('');setIncludeMaterials(false);setIncludeTeam(false);setOtherInclusions('');
        if(snapshotError) {
          setError('Orçamento criado, mas o documento não foi finalizado. Abra o orçamento e tente salvá-lo novamente: '+snapshotError.message);
        } else {
          setNotice('Orçamento criado e documento salvo com sucesso.');
        }
        await load();
      }
    }
    setBusy(false);
  }
  function beginEditQuote(q:Quote) {
    const s=q.quote_snapshot??{};
    const customer=s.customer??{};
    const event=s.event??{};
    const doc=s.document??{};
    const oldItems=s.items??(quoteLines[q.id]??[]).map(line=>({...line,name:line.description,product_id:line.product_id}));
    setEditingQuote(q);setEditCustomerId(q.customer_id??'');setEditCustomerName(customer.name??names[q.customer_id??'']??'');setEditCustomerPhone(formatPhoneInput(customer.phone??''));setEditCustomerEmail(customer.email??'');setEditCustomerDocument(formatCpfInput(customer.document??''));setEditCompanyName(s.company?.name??companyName);setEditCompanyTagline(s.company?.tagline??'Locação de brinquedos para festas e eventos');setEditCompanyInstagram(s.company?.instagram??companySettings.instagram??'');setEditCompanyPhone(formatPhoneInput(s.company?.phone??companySettings.phone??''));setEditCompanyAddress(s.company?.address??companySettings.address??'');
    setEditEventDate(q.event_date??'');setEditEventName(event.name??'');setEditLocal(event.local??q.delivery_address??'');setEditStartTime(q.start_time?.slice(0,5)??'09:00');setEditEndTime(q.end_time?.slice(0,5)??'13:00');setEditDeliveryMethod(q.delivery_method);
    setEditTitle(doc.title??'ORÇAMENTO COMERCIAL');setEditSubtitle(doc.subtitle??'Proposta de locação');setEditDescription(doc.description??'');setEditInclusions(doc.inclusions??'');setEditClosing(doc.closing??'');setEditNotes(q.notes??s.notes??'');
    setEditItemsText(oldItems.map((item:QuoteDocItem)=>[item.description??item.name,item.quantity,item.unit_price,products.find(p=>p.id===item.product_id)?.name??''].join(' | ')).join('\n'));
    setEditDeliveryFee(String(q.delivery_fee??0));setEditDiscount(String(q.discount??0));setError('');
  }
  async function saveQuoteEdit() {
    if(!supabase||!editingQuote||savingEdit)return;
    if(!editCustomerName.trim()||!editEventDate||!editItemsText.trim()){setError('Preencha o cliente, a data do evento e pelo menos um item.');return;}
    const oldItems=editingQuote.quote_snapshot?.items??(quoteLines[editingQuote.id]??[]).map(line=>({...line,name:line.description,product_id:line.product_id}));
    const parsed=editItemsText.split('\n').map((line,index)=>{const [description,qty,price,productLabel]=line.split('|').map(v=>v.trim());if(!description)return null;const previous=oldItems[index];const product=products.find(p=>p.name.toLocaleLowerCase('pt-BR')===(productLabel||description).toLocaleLowerCase('pt-BR'));const productId=product?.id||previous?.product_id;return {product_id:productId,description,name:description,quantity:Math.max(1,Number(qty)||1),unit_price:Math.max(0,Number((price??'0').replace(',','.'))||0)};}).filter(Boolean) as Array<{product_id:string;description:string;name:string;quantity:number;unit_price:number}>;
    if(!parsed.length||parsed.some(item=>!item.product_id||!products.some(p=>p.id===item.product_id))){setError('Cada item precisa corresponder a um produto ou serviço cadastrado. Use: descrição | quantidade | valor unitário | ID do produto.');return;}
    const subtotalEdit=parsed.reduce((sum,item)=>sum+item.quantity*item.unit_price,0);const fee=Math.max(0,Number(editDeliveryFee.replace(',','.'))||0);const discountValue=Math.max(0,Number(editDiscount.replace(',','.'))||0);const totalEdit=Math.max(0,subtotalEdit+fee-discountValue);
    const snapshot:QuoteSnapshot={company:{name:editCompanyName.trim()||companyName,logo_url:companyLogoUrl,logo_path:companySettings.logo_path??'',instagram:editCompanyInstagram.trim(),tagline:editCompanyTagline.trim(),phone:editCompanyPhone.trim(),address:editCompanyAddress.trim(),email:companySettings.email??''},customer:{name:editCustomerName.trim(),phone:editCustomerPhone.trim(),email:editCustomerEmail.trim(),document:onlyCpfDigits(editCustomerDocument)},event:{date:editEventDate,name:editEventName.trim(),local:editLocal.trim(),start_time:editStartTime,end_time:editEndTime,delivery_method:editDeliveryMethod},document:{title:editTitle.trim(),subtitle:editSubtitle.trim(),description:editDescription.trim(),inclusions:editInclusions,closing:editClosing.trim()},items:parsed,pricing:{subtotal:subtotalEdit,delivery_fee:fee,discount:discountValue,total:totalEdit},notes:editNotes.trim()};
    setSavingEdit(true);setError('');
    const {error:saveError}=await supabase.rpc('update_rental_quote_document',{p_quote_id:editingQuote.id,p_customer_id:editCustomerId||null,p_event_date:editEventDate,p_start_time:editStartTime||null,p_end_time:editEndTime||null,p_delivery_method:editDeliveryMethod,p_delivery_address:editLocal.trim(),p_delivery_fee:fee,p_discount:discountValue,p_notes:editNotes.trim(),p_items:parsed.map(item=>({product_id:item.product_id,description:item.description,quantity:item.quantity,unit_price:item.unit_price})),p_snapshot:snapshot});
    setSavingEdit(false);
    if(saveError){setError(saveError.message||'Não foi possível salvar as alterações.');return;}
    setEditingQuote(null);setNotice('Orçamento atualizado.');await load();
  }
  async function convertQuote(id:string) {
    if (!supabase || !companyId) return;
    setError('');
    const { error:err } = await supabase.rpc('convert_rental_quote_to_rental', { p_quote_id: id });
    if (err) setError(err.message || 'Não foi possível converter o orçamento em locação.');
    else { setNotice('Orçamento convertido em locação com sucesso.'); await load(); }
  }
  async function updateStatus(id:string,status:string) {
    if (!supabase) return;
    const {error:err}=await supabase.rpc('update_rental_quote_status',{p_quote_id:id,p_status:status});
    if(err) setError('Não foi possível atualizar a situação do orçamento.');
    else {setNotice('Situação do orçamento atualizada.');await load();}
  }
  async function deleteQuote(quote:Quote) {
    if (!supabase || !companyId || deletingQuote || quote.status === 'converted') return;
    setDeletingQuote(true); setError(''); setNotice('');
    const { data: deleted, error: deleteError } = await supabase.from('rental_quotes').delete().eq('id', quote.id).eq('company_id', companyId).neq('status', 'converted').select('id').maybeSingle();
    setDeletingQuote(false); setDeleteQuoteCandidate(null);
    if (deleteError) { setError('Não foi possível excluir o orçamento. Verifique sua permissão e tente novamente.'); return; }
    if (!deleted) { setError('O orçamento não foi excluído. Ele pode já ter sido convertido em locação ou você não possui permissão.'); return; }
    setNotice('Orçamento excluído.');
    await load();
  }
  async function signOut(){if(!supabase)return;await supabase.auth.signOut();router.push('/login/');}

  return <AppShell companyName={companyName} email={email} role={role} companyId={companyId} basePath={process.env.NEXT_PUBLIC_BASE_PATH??''} signingOut={false} onSignOut={signOut}>
    <section>
      {loading && <p role="status" className="mb-4 rounded-xl border border-purple-100 bg-white px-4 py-3 text-sm text-gray-500">Atualizando orçamentos...</p>}
      <div className="mb-5 flex items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#8054d8]">Comercial</p><h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Orçamentos</h1><p className="mt-2 text-sm text-gray-500">Acompanhe propostas, valores e próximos passos dos seus eventos.</p></div>{!showForm && <CompactListActions searchOpen={searchOpen} onToggleSearch={() => setSearchOpen(value => !value)} onAdd={()=>{setIncludeMaterials(false);setIncludeTeam(false);setOtherInclusions('');setShowForm(true);setError('');setNotice('');}} addLabel="Novo orçamento" />}</div>
      {searchOpen && !showForm && <form onSubmit={submitSearch} className="mb-4 flex flex-col gap-2 rounded-2xl border border-purple-100 bg-white p-3 sm:flex-row"><label htmlFor="quote-search" className="sr-only">Pesquisar orçamentos por número, cliente, situação ou item</label><input id="quote-search" type="search" value={searchDraft} onChange={event=>setSearchDraft(event.target.value)} placeholder="Buscar por número, cliente, situação ou item" className="min-w-0 flex-1 rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100"/><div className="flex gap-2"><button type="submit" className="flex-1 rounded-xl bg-gray-900 px-5 py-3 text-sm font-semibold text-white hover:bg-gray-700 sm:flex-none">Pesquisar</button>{searchTerm&&<button type="button" onClick={clearSearch} className="rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold text-gray-700">Limpar</button>}</div></form>}
      <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-purple-100 bg-white p-4 sm:flex-row sm:items-center sm:justify-between"><div className="flex min-w-0 items-center gap-3"><div className="grid h-16 w-24 shrink-0 place-items-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 p-2">{companyLogoUrl?<img src={companyLogoUrl} alt="Logo da empresa" className="max-h-full max-w-full object-contain"/>:<span className="text-[10px] text-slate-400">Sem logo</span>}</div><div><p className="text-sm font-bold text-slate-800">Logo nos orçamentos</p><p className="mt-1 text-xs text-slate-500">A mesma logo cadastrada para os contratos será usada nos novos e nos orçamentos já existentes. PNG/JPG até 3 MB.</p></div></div>{role==='admin'&&<label className="inline-flex cursor-pointer items-center justify-center rounded-xl border border-purple-200 px-4 py-3 text-xs font-bold text-[#6840bd] hover:bg-purple-50">{logoUploading?'Enviando e salvando...':companyLogoUrl?'Alterar logo':'Adicionar logo'}<input type="file" accept="image/png,image/jpeg" className="sr-only" disabled={logoUploading} onChange={e=>{const file=e.target.files?.[0];if(file)void saveCompanyLogo(file);e.currentTarget.value='';}}/></label>}</div>
      {error && <p role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="mb-4 rounded-xl border border-green-100 bg-green-50 p-3 text-sm text-green-800">{notice}</p>}
      {showForm && <form onSubmit={saveQuote} className="mb-6 space-y-5 rounded-2xl border border-purple-100 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex items-center justify-between"><h2 className="text-lg font-bold">Novo orçamento</h2><button type="button" onClick={()=>{setShowForm(false);setIncludeMaterials(false);setIncludeTeam(false);setOtherInclusions('');}} className="text-sm text-gray-500">Fechar</button></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold text-gray-700">Cliente<AppSelect required value={customerId} onChange={e=>setCustomerId(e.target.value)} className="mt-1 w-full rounded-xl border border-gray-200 p-3 font-normal"><option value="">Selecione</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</AppSelect></label>
          <label className="text-sm font-semibold text-gray-700">Data do evento<input required type="date" value={eventDate} onChange={e=>setEventDate(e.target.value)} className="mt-1 w-full rounded-xl border border-gray-200 p-3 font-normal"/></label>
          <label className="text-sm font-semibold text-gray-700">Válido até<input type="date" min={today()} value={validUntil} onChange={e=>setValidUntil(e.target.value)} className="mt-1 w-full rounded-xl border border-gray-200 p-3 font-normal"/></label>
          <label className="text-sm font-semibold text-gray-700">Horário<input required type="time" value={startTime} onChange={e=>setStartTime(e.target.value)} placeholder="09:00" className="mt-1 w-full rounded-xl border border-gray-200 p-3 font-normal"/></label>
          <label className="text-sm font-semibold text-gray-700">Término<input required type="time" value={endTime} onChange={e=>setEndTime(e.target.value)} placeholder="18:00" className="mt-1 w-full rounded-xl border border-gray-200 p-3 font-normal"/></label>
          <label className="text-sm font-semibold text-gray-700">Entrega ou retirada<AppSelect value={deliveryMethod} onChange={e=>setDeliveryMethod(e.target.value as 'delivery'|'customer_pickup')} className="mt-1 w-full rounded-xl border border-gray-200 p-3 font-normal"><option value="delivery">Entrega</option><option value="customer_pickup">Retirada pelo cliente</option></AppSelect></label>
          {deliveryMethod==='delivery' && <label className="text-sm font-semibold text-gray-700 sm:col-span-2">Endereço de entrega<input required value={address} onChange={e=>setAddress(e.target.value)} className="mt-1 w-full rounded-xl border border-gray-200 p-3 font-normal"/></label>}
        </div>
        <div className="rounded-xl border border-gray-100 p-4"><h3 className="font-bold">Itens do orçamento</h3><div className="mt-3 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_100px_140px_auto]">
          <AppSelect value={productId} onChange={e=>{setProductId(e.target.value);const p=products.find(x=>x.id===e.target.value);setUnitPrice(String(p?(p.item_type==='toy'?p.daily_price:p.event_price??0):''));}} className="min-w-0 w-full rounded-xl border border-gray-200 p-3 text-sm sm:col-span-2 lg:col-span-1"><option value="">Selecione um brinquedo ou serviço</option>{products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</AppSelect>
          <input aria-label="Quantidade" type="number" min="1" value={quantity} onChange={e=>setQuantity(e.target.value)} className="min-w-0 w-full rounded-xl border border-gray-200 p-3 text-sm"/>
          <input aria-label="Preço unitário" type="number" min="0" step="0.01" value={unitPrice} onChange={e=>setUnitPrice(e.target.value)} placeholder="Valor unitário" className="min-w-0 w-full rounded-xl border border-gray-200 p-3 text-sm"/>
          <button type="button" onClick={addItem} className="rounded-xl border border-purple-200 px-4 py-3 text-sm font-semibold text-[#6840bd] sm:col-span-2 lg:col-span-1">Adicionar</button></div>
          <div className="mt-3 divide-y divide-gray-100">{items.map((item,index)=>{const p=products.find(x=>x.id===item.product_id);return <div key={index} className="flex items-center justify-between gap-3 py-3 text-sm"><span>{p?.name} × {item.quantity}</span><span className="font-semibold">{money(item.quantity*item.unit_price)} <button type="button" onClick={()=>setItems(v=>v.filter((_,i)=>i!==index))} className="ml-2 text-red-600">Remover</button></span></div>;})}{!items.length&&<p className="py-3 text-sm text-gray-400">Nenhum item adicionado.</p>}</div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3"><label className="text-sm font-semibold">Taxa de entrega<input type="number" min="0" step="0.01" value={deliveryFee} onChange={e=>setDeliveryFee(e.target.value)} className="mt-1 w-full rounded-xl border border-gray-200 p-3 font-normal"/></label><label className="text-sm font-semibold">Desconto<input type="number" min="0" step="0.01" value={discount} onChange={e=>setDiscount(e.target.value)} className="mt-1 w-full rounded-xl border border-gray-200 p-3 font-normal"/></label><div className="rounded-xl bg-purple-50 p-3"><p className="text-xs text-purple-700">Total do orçamento</p><p className="mt-1 text-2xl font-bold text-gray-900">{money(total)}</p></div></div>
        <section className="rounded-xl border border-purple-100 bg-purple-50/40 p-4"><div><h3 className="font-bold text-gray-800">O que está incluso no serviço?</h3><p className="mt-1 text-xs text-gray-500">Marque somente o que esta locação realmente oferece. Os itens desmarcados não aparecem no PDF.</p></div><div className="mt-3 grid gap-3 sm:grid-cols-2"><label className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white p-3 text-sm font-medium"><input type="checkbox" checked={includeMaterials} onChange={e=>setIncludeMaterials(e.target.checked)} className="h-4 w-4 accent-[#8054d8]"/>Todo o material necessário</label><label className="flex items-center gap-3 rounded-lg border border-gray-200 bg-white p-3 text-sm font-medium"><input type="checkbox" checked={includeTeam} onChange={e=>setIncludeTeam(e.target.checked)} className="h-4 w-4 accent-[#8054d8]"/>Equipe de atendimento</label></div><label className="mt-3 block text-sm font-semibold">Outras inclusões (opcional)<textarea value={otherInclusions} onChange={e=>setOtherInclusions(e.target.value)} rows={2} placeholder="Ex.: montagem, desmontagem, monitor extra..." className="mt-1 w-full rounded-xl border border-gray-200 bg-white p-3 font-normal"/></label></section>
        <label className="block text-sm font-semibold">Observações<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={3} className="mt-1 w-full rounded-xl border border-gray-200 p-3 font-normal"/></label>
        <div className="flex flex-col-reverse justify-end gap-2 sm:flex-row"><button type="button" onClick={()=>setShowForm(false)} className="rounded-xl border border-gray-200 px-5 py-3 text-sm font-semibold">Cancelar</button><button disabled={busy} className="rounded-xl bg-[#8054d8] px-5 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy?'Salvando...':'Salvar orçamento'}</button></div>
      </form>}
      {printQuote&&(()=>{const s=printQuote.quote_snapshot??{};const company=s.company??{name:companyName,logo_url:companyLogoUrl,tagline:'Locação de brinquedos para festas e eventos'};const customer=s.customer??{name:names[printQuote.customer_id??'']??'Cliente'};const event=s.event??{};const doc=s.document??{};const lines=s.items??(quoteLines[printQuote.id]??[]).map(line=>({description:line.description,quantity:line.quantity,unit_price:Number(line.unit_price),subtotal:Number(line.subtotal)}));const pricing=s.pricing??{subtotal:Number(printQuote.subtotal),delivery_fee:Number(printQuote.delivery_fee),discount:Number(printQuote.discount),total:Number(printQuote.total_amount)};return <div className="quote-print-overlay fixed inset-0 z-[160] flex items-center justify-center overflow-y-auto bg-slate-950/50 p-3 sm:p-6" role="dialog" aria-modal="true" aria-labelledby="quote-print-title"><article className="quote-print-document" style={{width:'100%',maxWidth:760,margin:'0 auto',padding:24,border:'3px solid #159fda',borderRadius:28,background:'#f3faff',color:'#123b68',boxShadow:'0 18px 50px rgba(15,45,80,.16)'}}>
<header style={{borderRadius:18,background:'#073d79',padding:'20px 16px',textAlign:'center',color:'#fff'}}>
<h2 id="quote-print-title" style={{margin:0,fontSize:28,fontWeight:900,letterSpacing:'.04em',lineHeight:1.15}}>{doc.title??'ORÇAMENTO'}</h2>
<p style={{margin:'8px 0 0',fontSize:17,fontWeight:800,color:'#ffdf32',letterSpacing:'.02em'}}>{doc.subtitle??'PROPOSTA DE LOCAÇÃO'}</p>
<p style={{margin:'5px 0 0',fontSize:10,color:'#dbeafe'}}>Orçamento #{printQuote.quote_number}</p>
</header>
<div style={{display:'flex',justifyContent:'center',alignItems:'center',padding:'20px 8px 14px'}}>
{(companyLogoUrl||company.logo_url)?<img src={companyLogoUrl||company.logo_url} alt="Logomarca da empresa" style={{display:'block',maxWidth:220,maxHeight:120,width:'auto',height:'auto',objectFit:'contain'}}/>:<div style={{fontSize:22,fontWeight:900,color:'#073d79',textAlign:'center'}}>{company.name??companyName}</div>}
</div>
<section style={{border:'3px solid #d3eaf6',borderRadius:20,background:'#fff',padding:'18px 20px'}}>
<h3 style={{margin:'0 0 12px',fontSize:18,fontWeight:900,textAlign:'center',color:'#073d79',textTransform:'uppercase'}}>Dados do orçamento</h3>
<div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:'8px 16px',fontSize:12,color:'#244b70'}}>
<p style={{margin:0}}><strong>Cliente:</strong> {customer.name??'—'}</p>
<p style={{margin:0}}><strong>Data:</strong> {new Date(printQuote.issue_date+'T00:00:00').toLocaleDateString('pt-BR')}</p>
<p style={{margin:0}}><strong>Evento:</strong> {event.name||'—'}{printQuote.event_date?' · '+new Date(printQuote.event_date+'T00:00:00').toLocaleDateString('pt-BR'):''}</p>
<p style={{margin:0}}><strong>Local:</strong> {event.local??printQuote.delivery_address??'—'}</p>
{(customer.phone||customer.document)&&<p style={{margin:0}}><strong>Contato:</strong> {[customer.phone,customer.document].filter(Boolean).join(' · ')}</p>}
{(event.start_time||printQuote.start_time)&&<p style={{margin:0}}><strong>Horário:</strong> {(event.start_time??printQuote.start_time??'').slice(0,5)||'—'} às {(event.end_time??printQuote.end_time??'').slice(0,5)||'—'}</p>}
</div></section>
<section style={{marginTop:16,border:'3px solid #d3eaf6',borderRadius:20,background:'#fff',padding:'18px 20px'}}>
<h3 style={{margin:0,textAlign:'center',fontSize:19,fontWeight:900,color:'#073d79',textTransform:'uppercase'}}>{doc.description?'DESCRIÇÃO DO PACOTE':'O COMBO INCLUI:'}</h3>
{doc.description&&<p style={{margin:'10px 0 12px',fontSize:12,lineHeight:1.55,color:'#34536f',whiteSpace:'pre-wrap'}}>{doc.description}</p>}
<div style={{marginTop:14,display:'grid',gap:10}}>
{lines.map((line:QuoteDocItem,index:number)=><div key={index} style={{display:'grid',gridTemplateColumns:'minmax(0,1fr) auto',gap:12,alignItems:'center',border:'2px solid #b8d9eb',borderLeft:'7px solid #0878b8',borderRadius:13,background:'#f4faff',padding:'12px 14px'}}>
<div style={{minWidth:0}}>
<p style={{margin:0,fontSize:15,fontWeight:900,lineHeight:1.3,color:'#082f55'}}>{line.description??line.name??'Material'}</p>
<p style={{margin:'5px 0 0',fontSize:12,fontWeight:700,color:'#294b68'}}>Material locado · Quantidade: {line.quantity}</p>
{line.unit_price!==undefined&&<p style={{margin:'4px 0 0',fontSize:11,fontWeight:600,color:'#36556f'}}>Unitário: {money(line.unit_price)}</p>}
</div>
<div style={{minWidth:88,borderRadius:10,background:'#e0effa',padding:'9px 10px',textAlign:'right'}}>
<p style={{margin:0,fontSize:10,fontWeight:800,color:'#244765'}}>SUBTOTAL</p>
<p style={{margin:'3px 0 0',fontSize:14,fontWeight:900,color:'#082f55'}}>{money(line.subtotal??Number(line.quantity)*Number(line.unit_price??0))}</p>
</div>
</div>)}
</div></section>
{doc.inclusions&&<div style={{marginTop:12,border:'1px solid #9bc98e',borderRadius:13,background:'#eaf7e5',padding:'12px 16px',textAlign:'center',fontSize:13,fontWeight:800,color:'#174b25'}}>
<p style={{margin:'0 0 5px',fontSize:11,fontWeight:900,textTransform:'uppercase',letterSpacing:'.04em',color:'#174b25'}}>Incluso no serviço</p>
{doc.inclusions.split(String.fromCharCode(10)).map((v:string)=>v.trim()).filter(Boolean).join('  •  ')}
</div>}
<section style={{marginTop:16,display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:12}}>
<div style={{borderRadius:15,background:'#ffdc2e',border:'2px solid #d2a900',padding:'15px 10px',textAlign:'center',color:'#073d79'}}><p style={{margin:0,fontSize:11,fontWeight:900,textTransform:'uppercase'}}>Valor do combo</p><p style={{margin:'6px 0 0',fontSize:24,fontWeight:900}}>{money(pricing.subtotal??printQuote.subtotal)}</p></div>
<div style={{borderRadius:15,background:'#d9effb',border:'2px solid #159fda',padding:'15px 10px',textAlign:'center',color:'#073d79'}}><p style={{margin:0,fontSize:11,fontWeight:900,textTransform:'uppercase'}}>Frete</p><p style={{margin:'6px 0 0',fontSize:24,fontWeight:900}}>{money(pricing.delivery_fee??0)}</p></div>
</section>
{Number(pricing.discount)>0&&<p style={{margin:'10px 0 0',textAlign:'center',fontSize:12,fontWeight:700,color:'#244b70'}}>Desconto aplicado: − {money(pricing.discount??0)}</p>}
<div style={{marginTop:12,textAlign:'center',fontSize:23,fontWeight:900,color:'#073d79'}}>TOTAL: {money(pricing.total??printQuote.total_amount)}</div>
{s.notes&&<div style={{marginTop:12,borderRadius:10,background:'#fff',padding:12,fontSize:11,color:'#34536f'}}><strong>Observações:</strong><p style={{margin:'5px 0 0',whiteSpace:'pre-wrap'}}>{s.notes}</p></div>}
{doc.closing&&<p style={{margin:'14px 4px 0',fontSize:12,lineHeight:1.5,textAlign:'center',color:'#34536f'}}>{doc.closing}</p>}
<footer style={{marginTop:14,borderTop:'3px solid #d3eaf6',paddingTop:10,textAlign:'center'}}>
{company.instagram&&<p style={{margin:0,fontSize:12,fontWeight:900,color:'#073d79'}}>Instagram: {company.instagram}</p>}
<p style={{margin:'5px 0 0',fontSize:11,fontWeight:600,color:'#294b68'}}>{company.name??companyName} · {company.tagline??'Locação de brinquedos para festas e eventos'}</p>
{company.phone&&<p style={{margin:'4px 0 0',fontSize:10,color:'#56718a'}}>{company.phone}</p>}
</footer>
<div className="quote-print-actions mt-6 flex flex-wrap justify-end gap-2"><button onClick={()=>setPrintQuote(null)} className="rounded-xl border px-4 py-2.5 text-sm font-semibold">Fechar</button><button onClick={()=>window.print()} className="rounded-xl bg-[#8054d8] px-4 py-2.5 text-sm font-semibold text-white">Imprimir / Salvar PDF</button></div>
</article></div>})()}
      {editingQuote&&<div className="fixed inset-0 z-[170] flex items-end justify-center bg-slate-950/60 p-2 backdrop-blur-sm sm:items-center sm:p-5"><section className="flex max-h-[95dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"><header className="flex shrink-0 items-center justify-between border-b px-4 py-4 sm:px-6"><div><h2 className="font-bold">Editar orçamento #{editingQuote.quote_number}</h2><p className="text-xs text-slate-500">As alterações ficam neste documento, sem modificar o cadastro do cliente.</p></div><button onClick={()=>setEditingQuote(null)} className="rounded-lg border px-3 py-2 text-xs">Fechar</button></header><div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        <h3 className="font-bold text-[#6840bd]">Dados da empresa neste orçamento</h3><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold">Nome da empresa<input value={editCompanyName} onChange={e=>setEditCompanyName(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold">Instagram<input value={editCompanyInstagram} onChange={e=>setEditCompanyInstagram(e.target.value)} placeholder="@suaempresa" className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold">Descrição curta<input value={editCompanyTagline} onChange={e=>setEditCompanyTagline(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold">Telefone<input value={editCompanyPhone} onChange={e=>setEditCompanyPhone(formatPhoneInput(e.target.value))} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold sm:col-span-2">Endereço da empresa<input value={editCompanyAddress} onChange={e=>setEditCompanyAddress(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label></div>
        <h3 className="font-bold text-[#6840bd]">Cliente e evento</h3><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold">Nome do cliente<input value={editCustomerName} onChange={e=>setEditCustomerName(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold">Documento<input inputMode="numeric" maxLength={14} value={editCustomerDocument} onChange={e=>setEditCustomerDocument(formatCpfInput(e.target.value))} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold">Telefone<input value={editCustomerPhone} onChange={e=>setEditCustomerPhone(formatPhoneInput(e.target.value))} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold">E-mail<input value={editCustomerEmail} onChange={e=>setEditCustomerEmail(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold">Data do evento<input type="date" value={editEventDate} onChange={e=>setEditEventDate(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold">Nome / tipo do evento<input value={editEventName} onChange={e=>setEditEventName(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold">Horário inicial<input type="time" value={editStartTime} onChange={e=>setEditStartTime(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold">Horário final<input type="time" value={editEndTime} onChange={e=>setEditEndTime(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold sm:col-span-2">Local / endereço<input value={editLocal} onChange={e=>setEditLocal(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold">Entrega ou retirada<AppSelect value={editDeliveryMethod} onChange={e=>setEditDeliveryMethod(e.target.value as 'delivery'|'customer_pickup')} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"><option value="delivery">Entrega</option><option value="customer_pickup">Retirada pelo cliente</option></AppSelect></label></div>
        <h3 className="font-bold text-[#6840bd]">Apresentação do orçamento</h3><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold">Título<input value={editTitle} onChange={e=>setEditTitle(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold">Subtítulo<input value={editSubtitle} onChange={e=>setEditSubtitle(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold sm:col-span-2">Descrição do pacote<textarea rows={3} value={editDescription} onChange={e=>setEditDescription(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold sm:col-span-2">O que está incluso (um item por linha)<textarea rows={3} value={editInclusions} onChange={e=>setEditInclusions(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label></div>
        <h3 className="font-bold text-[#6840bd]">Itens do orçamento</h3><p className="text-xs text-slate-500">Um item por linha: descrição | quantidade | valor unitário | nome do produto no catálogo. Para adicionar um item, informe no último campo o nome exato do produto/serviço cadastrado.</p><textarea rows={6} value={editItemsText} onChange={e=>setEditItemsText(e.target.value)} className="w-full rounded-xl border p-3 font-mono text-xs"/><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-semibold">Frete / entrega (R$)<input value={editDeliveryFee} onChange={e=>setEditDeliveryFee(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold">Desconto (R$)<input value={editDiscount} onChange={e=>setEditDiscount(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold sm:col-span-2">Observações<textarea rows={3} value={editNotes} onChange={e=>setEditNotes(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label><label className="text-xs font-semibold sm:col-span-2">Mensagem de encerramento<textarea rows={2} value={editClosing} onChange={e=>setEditClosing(e.target.value)} className="mt-1 w-full rounded-xl border p-3 text-sm font-normal"/></label></div>
      </div><footer className="flex shrink-0 flex-col-reverse gap-2 border-t bg-white p-4 sm:flex-row sm:justify-end sm:px-6"><button onClick={()=>setEditingQuote(null)} className="rounded-xl border px-4 py-3 text-sm font-semibold">Cancelar</button><button disabled={savingEdit} onClick={()=>void saveQuoteEdit()} className="rounded-xl bg-[#8054d8] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{savingEdit?'Salvando...':'Salvar alterações'}</button></footer></section></div>}
      {deleteQuoteCandidate && <div role="dialog" aria-modal="true" aria-labelledby="delete-quote-title" className="fixed inset-0 z-[180] flex items-center justify-center bg-slate-950/50 p-4"><section className="w-full max-w-md rounded-2xl border border-slate-100 bg-white p-5 shadow-2xl"><div className="flex size-11 items-center justify-center rounded-xl bg-red-50 text-red-600"><svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M4 7h16M10 11v6m4-6v6M5 7l1 14h12l1-14M9 7V4h6v3" strokeLinecap="round" strokeLinejoin="round"/></svg></div><h2 id="delete-quote-title" className="mt-3 text-lg font-bold text-slate-900">Excluir orçamento #{deleteQuoteCandidate.quote_number}?</h2><p className="mt-2 text-sm leading-6 text-slate-600">Esta ação removerá o orçamento e os itens vinculados a ele. Não será possível recuperar o documento. Orçamentos convertidos em locação não podem ser excluídos.</p><div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" disabled={deletingQuote} onClick={()=>setDeleteQuoteCandidate(null)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-700 disabled:opacity-50">Cancelar</button><button type="button" disabled={deletingQuote} onClick={()=>void deleteQuote(deleteQuoteCandidate)} className="rounded-xl bg-red-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50">{deletingQuote?'Excluindo...':'Excluir orçamento'}</button></div></section></div>}
      <div className="space-y-3">{visibleQuotes.map(q=>{const lines=q.quote_snapshot?.items??quoteLines[q.id]??[];return <article key={q.id} className="rounded-xl border border-slate-200/80 bg-white px-3 py-3 shadow-sm transition-shadow hover:shadow-md sm:px-4"><div className="flex flex-row flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Proposta #{q.quote_number}</span><span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusTone[q.status]??'bg-slate-100 text-slate-700'}`}>{statusLabel[q.status]??q.status}</span></div><h2 className="mt-1 truncate text-sm font-semibold text-slate-900">{q.quote_snapshot?.customer?.name??names[q.customer_id??'']??'Cliente'}</h2><div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-500"><span>Emitido em {new Date(q.issue_date+'T00:00:00').toLocaleDateString('pt-BR')}</span>{q.event_date&&<span>Evento em {new Date(q.event_date+'T00:00:00').toLocaleDateString('pt-BR')}</span>}</div></div><div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-3 sm:min-w-[150px] sm:flex-col sm:items-end sm:border-0 sm:pt-0"><span className="text-xs text-slate-500 sm:hidden">Valor total</span><div className="text-right"><p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Valor total</p><p className="mt-0.5 text-base font-bold tracking-tight text-slate-900">{money(q.total_amount)}</p></div></div></div>
        {lines.length>0&&<details className="mt-2 border-t border-slate-100 pt-2"><summary className="cursor-pointer text-xs font-semibold text-[#6840bd]">Ver {lines.length} item(ns) do orçamento</summary><div className="mt-2 grid gap-2 sm:grid-cols-2">{lines.map((line,index)=><div key={index} className="flex min-w-0 items-center justify-between gap-3 text-sm"><span className="min-w-0 truncate text-slate-600">{line.description||'Item'} <span className="text-slate-400">× {line.quantity}</span></span><span className="shrink-0 text-xs font-semibold tabular-nums text-slate-700">{money(line.subtotal??Number(line.quantity)*Number(line.unit_price??0))}</span></div>)}</div></details>}
        <div className="mt-2 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2"><button onClick={()=>setPrintQuote(q)} className="rounded-lg bg-purple-50 px-3 py-2 text-xs font-semibold text-[#6840bd] transition hover:bg-purple-100">Visualizar / PDF</button>{role==='admin'&&q.status!=='converted'&&q.status!=='cancelled'&&<button onClick={()=>beginEditQuote(q)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Editar</button>}{q.status==='draft'&&<button onClick={()=>void updateStatus(q.id,'sent')} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Marcar como enviado</button>}{q.status==='sent'&&<><button onClick={()=>void updateStatus(q.id,'accepted')} className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100">Aprovar</button><button onClick={()=>void updateStatus(q.id,'rejected')} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">Recusar</button></>}{q.status==='accepted'&&<button onClick={()=>void convertQuote(q.id)} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-800">Converter em locação</button>}{role==='admin'&&q.status!=='converted'&&<button onClick={()=>setDeleteQuoteCandidate(q)} className="rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50">Excluir</button>}</div>
       </article>})}{!quotes.length&&<div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center"><div className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-purple-50 text-xl text-[#8054d8]">＋</div><p className="mt-3 text-sm font-semibold text-slate-800">Nenhum orçamento cadastrado</p><p className="mt-1 text-xs text-slate-500">Crie sua primeira proposta para acompanhar valores e eventos por aqui.</p></div>}{quotes.length>0&&!visibleQuotes.length&&<div className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center text-sm text-slate-500">Nenhum orçamento corresponde à sua pesquisa.</div>}</div><Pagination totalCount={filteredQuotes.length} page={page} pageSize={pageSize} onPageChange={setPage}/>
    </section>
  </AppShell>;
}
