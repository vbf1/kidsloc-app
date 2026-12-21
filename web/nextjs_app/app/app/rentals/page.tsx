'use client';
import { AppSelect } from '../../../components/ui/app-select';
import { hasModuleData, setModuleData, useModuleData } from '../../../lib/module-data-cache';
import { useCompanyRealtimeRefresh } from '../../../lib/use-company-realtime';
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AppShell } from '../../../components/app-shell';
import { RentalForm } from '../../../components/rental-form';
import { RentalList } from '../../../components/rental-list';
import { CompactListActions } from '../../../components/compact-list-actions';
import { WorkspaceModal } from '../../../components/workspace-modal';
import { SearchablePicker } from '../../../components/searchable-picker';
import {
  EMPTY_RENTAL, matchesRentalSearch, formatRentalWhatsAppMessage, formatRentalPrice, normalizeWhatsAppPhone,
  parseRentalPrice, type RentalCustomer, type RentalFormValues, type RentalItemRecord,
  type RentalMember, type RentalProduct, type RentalRecord, type RentalStatus,
} from '../../../lib/rentals';
import { useResponsivePageSize } from '../../../lib/use-responsive-page-size';
import { supabase } from '../../../lib/supabase';
import { clearWorkspaceSessionCache, getWorkspaceSessionCache, setWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type CompanyRole = 'admin' | 'staff';
type RentalPaymentSummary = { total_amount: number; deposit_amount: number; paid_total: number; deposit_paid: number; deposit_remaining: number; balance_remaining: number; legacy_deposit_missing: boolean; default_deposit_percentage: number; has_financial_transaction: boolean; deposit_registered: boolean; balance_registered: boolean };

const RENTAL_COLUMNS = 'id,company_id,rental_number,customer_id,start_date,end_date,start_time,end_time,status,delivery_method,delivery_address,delivery_fee,discount,total_amount,deposit_amount,notes,created_by,created_at,updated_at';
type PagedQuery<T> = { range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }> };
async function fetchAllRows<T>(query: PagedQuery<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await query.range(offset, offset + 499);
    if (error) throw error;
    const batch = (data ?? []) as T[];
    rows.push(...batch);
    if (batch.length < 500) return rows;
  }
}
type CompanyMemberRow = { user_id: string; role: string };
type RentalBaseRow = Omit<RentalRecord, 'customer_name' | 'items' | 'responsible_names' | 'responsible_user_ids'>;
type RentalItemBaseRow = Omit<RentalItemRecord, 'product_name' | 'item_type'>;


function localDateValue() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}
function formatSaveError(message: string | undefined): string {
  if (message) {
    const known = [
      'Estoque insuficiente', 'Unidades individuais disponíveis insuficientes', 'Equipamento em manutenção no período selecionado',
      'Você não tem permissão', 'Cliente não encontrado nesta empresa',
      'Período da locação inválido', 'Horário da locação inválido',
      'Informe o endereço de entrega', 'Funcionário foi selecionado',
      'Um dos responsáveis não pertence mais à empresa', 'Brinquedo não encontrado ou inativo',
    ];
    const match = known.find((phrase) => message.includes(phrase));
    if (match) return message;
  }
  return 'Não foi possível salvar a locação. Confira os dados, a disponibilidade dos itens e tente novamente.';
}
export default function RentalsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const cachedWorkspace = getWorkspaceSessionCache();
  const workspaceScope = cachedWorkspace ? `${cachedWorkspace.userId}:${cachedWorkspace.companyId}` : '';
  const [email, setEmail] = useState(cachedWorkspace?.email ?? '');
  const [companyName, setCompanyName] = useState(cachedWorkspace?.companyName ?? '');
  const [role, setRole] = useState<CompanyRole | undefined>(cachedWorkspace?.role === 'admin' || cachedWorkspace?.role === 'staff' ? cachedWorkspace.role : undefined);
  const [companyId, setCompanyId] = useState<string | null>(cachedWorkspace?.companyId ?? null);
  const [currentUserId, setCurrentUserId] = useState(cachedWorkspace?.userId ?? '');
  const [accessLoading, setAccessLoading] = useState(!cachedWorkspace);
  const [accessError, setAccessError] = useState('');
  const [rentals, setRentals] = useModuleData<RentalRecord[]>('rentals','records',workspaceScope,[]);
  const [customers, setCustomers] = useModuleData<RentalCustomer[]>('rentals','customers',workspaceScope,[]);
  const [products, setProducts] = useModuleData<RentalProduct[]>('rentals','products',workspaceScope,[]);
  const [members, setMembers] = useModuleData<RentalMember[]>('rentals','members',workspaceScope,[]);
  const [listLoading, setListLoading] = useState(!hasModuleData('rentals', workspaceScope));
  const [listError, setListError] = useState('');
  const [notice, setNotice] = useState('');
  const [defaultDepositPercentage, setDefaultDepositPercentage] = useState(30);
  const [rentalPaymentSummary, setRentalPaymentSummary] = useState<RentalPaymentSummary | null>(null);
  const [rentalPaymentStageConfirmation, setRentalPaymentStageConfirmation] = useState<{ stage: 'deposit' | 'balance'; applyDefault: boolean } | null>(null);
  const [rentalPaymentMethod, setRentalPaymentMethod] = useState('Pix');
  const [rentalPaymentDate, setRentalPaymentDate] = useState(localDateValue());
  const [rentalPaymentLoading, setRentalPaymentLoading] = useState(false);
  const [rentalPaymentSaving, setRentalPaymentSaving] = useState(false);
  const [rentalPaymentError, setRentalPaymentError] = useState('');
  const [rentalPaymentReversal, setRentalPaymentReversal] = useState<'deposit' | 'balance' | null>(null);
  const [rentalPaymentReversalReason, setRentalPaymentReversalReason] = useState('');
  const [portalLink, setPortalLink] = useState('');
  const [portalLinkLoading, setPortalLinkLoading] = useState(false);
  const [portalLinkError, setPortalLinkError] = useState('');
  const [confirmationRental, setConfirmationRental] = useState<RentalRecord | null>(null);
  const [confirmationText, setConfirmationText] = useState('');
  const [rentalToComplete, setRentalToComplete] = useState<RentalRecord | null>(null);
  const [completingRental, setCompletingRental] = useState(false);
  const [completionError, setCompletionError] = useState('');
  const [completionPaymentMethod, setCompletionPaymentMethod] = useState('Outro');
  const [paymentSummaries, setPaymentSummaries] = useState<Record<string, { paid_total: number; balance_remaining: number }>>({});
  const [refreshIndex, setRefreshIndex] = useState(0);
  useCompanyRealtimeRefresh(companyId, ['rentals', 'rental_items', 'rental_item_units', 'rental_responsibles', 'rental_events', 'product_units', 'financial_transactions', 'payments'], () => setRefreshIndex((value) => value + 1));
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | RentalStatus>('all');
  const [sortMode, setSortMode] = useState<'rental_date' | 'created_at'>('rental_date');
  const pageSize = useResponsivePageSize();
  const [pagination, setPagination] = useState({ page: 0, pageSize: 6 });
  const page = pagination.pageSize === pageSize ? pagination.page : 0;
  function setPage(nextPage: number) {
    setPagination({ page: nextPage, pageSize });
  }
  const [formOpen, setFormOpen] = useState(false);
  const [viewingRental, setViewingRental] = useState<RentalRecord | null>(null);
  useEffect(() => {
    const rentalId = searchParams.get('rentalId');
    if (!rentalId || !rentals.length) return;
    const selected = rentals.find((rental) => rental.id === rentalId);
    if (selected) setViewingRental(selected);
  }, [searchParams, rentals]);

  const [editingRental, setEditingRental] = useState<RentalRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const newRentalDraftKey = companyId && currentUserId
    ? `kidsloc:rental-draft:${companyId}:${currentUserId}:new`
    : '';
  const activeRentalDraftKey = !editingRental ? newRentalDraftKey : '';

  useEffect(() => {
    let active = true;
    async function loadAccess() {
      try {
        if (!supabase) { if (active) setAccessError('O acesso ainda não está configurado. Tente novamente mais tarde.'); return; }
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (!active) return;
        if (authError) { setAccessError('Não foi possível validar sua sessão agora. Confira sua conexão e tente novamente.'); return; }
        if (!user) { clearWorkspaceSessionCache(); router.replace('/login/'); return; }
        setCurrentUserId(user.id);
        setEmail(user.email ?? 'E-mail não informado');
        const { data: membership, error: membershipError } = await supabase
          .from('company_members').select('company_id,role,companies(name)').eq('user_id', user.id).limit(1).maybeSingle();
        if (!active) return;
        if (membershipError) { setAccessError('Não foi possível confirmar o vínculo com a empresa. Tente novamente.'); return; }
        if (!membership?.company_id) { router.replace('/app/company/'); return; }
        const relatedCompany = Array.isArray(membership.companies) ? membership.companies[0] : membership.companies;
        const name = relatedCompany && typeof relatedCompany === 'object' && 'name' in relatedCompany ? relatedCompany.name : null;
        if (typeof name !== 'string' || !name.trim()) { setAccessError('Não foi possível identificar a empresa vinculada à sua conta.'); return; }
        setCompanyName(name.trim());
        setRole(membership.role as CompanyRole);
        setCompanyId(membership.company_id);
        const { data: companySettings } = await supabase.rpc('get_company_settings', { p_company_id: membership.company_id });
        if (typeof companySettings?.default_deposit_percentage === 'number' || typeof companySettings?.default_deposit_percentage === 'string') {
          setDefaultDepositPercentage(Number(companySettings.default_deposit_percentage) || 0);
        }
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
    async function loadRentals() {
      setListError('');
      try {
        const [baseRentals, customerRows, productRows, memberRows] = await Promise.all([
          fetchAllRows<RentalBaseRow>(client.from('rentals').select(RENTAL_COLUMNS).eq('company_id', companyId).order('start_date', { ascending: false }).order('id', { ascending: false })),
          fetchAllRows<RentalCustomer>(client.from('customers').select('id,name,phone,address,neighborhood,city_state,zip').eq('company_id', companyId).order('name', { ascending: true }).order('id', { ascending: true })),
          fetchAllRows<RentalProduct>(client.from('products').select('id,name,item_type,inventory_mode,total_quantity,daily_price,event_price').eq('company_id', companyId).eq('active', true).order('name', { ascending: true }).order('id', { ascending: true })),
          fetchAllRows<CompanyMemberRow>(client.from('company_members').select('user_id,role').eq('company_id', companyId).order('user_id', { ascending: true })),
        ]);
        if (!active) return;
        const rentalIds = baseRentals.map((rental) => rental.id);
        const memberIds = memberRows.map((member) => member.user_id);
        const rentalBatches = Array.from({ length: Math.ceil(rentalIds.length / 300) }, (_, index) => rentalIds.slice(index * 300, (index + 1) * 300));
        const memberBatches = Array.from({ length: Math.ceil(memberIds.length / 300) }, (_, index) => memberIds.slice(index * 300, (index + 1) * 300));
        const [itemParts, responsibleParts, profileParts] = await Promise.all([
          Promise.all(rentalBatches.map((ids) => fetchAllRows<RentalItemBaseRow>(client.from('rental_items').select('id,rental_id,product_id,quantity,unit_price,subtotal').eq('company_id', companyId).in('rental_id', ids).order('rental_id').order('id')))),
          Promise.all(rentalBatches.map((ids) => fetchAllRows<{ rental_id: string; user_id: string | null; employee_name_snapshot: string | null }>(client.from('rental_responsibles').select('rental_id,user_id,employee_name_snapshot').eq('company_id', companyId).in('rental_id', ids).order('rental_id').order('user_id')))),
          Promise.all(memberBatches.map((ids) => fetchAllRows<{ id: string; full_name: string | null }>(client.from('profiles').select('id,full_name').in('id', ids).order('id')))),
        ]);
        if (!active) return;
        const itemRows = itemParts.flat();
        const responsibleRows = responsibleParts.flat();
        const profileRows = profileParts.flat();
        const customerById = new Map(customerRows.map((customer) => [customer.id, customer]));
        const productById = new Map(productRows.map((product) => [product.id, product]));
        const profileById = new Map(profileRows.map((profile) => [profile.id, profile.full_name]));
        const itemsByRental = new Map<string, RentalItemRecord[]>();
        for (const item of itemRows) {
          const product = productById.get(item.product_id);
          const next = itemsByRental.get(item.rental_id) ?? [];
          next.push({
            ...item, product_name: product?.name ?? 'Item do catálogo',
            item_type: (product?.item_type ?? 'toy') as RentalItemRecord['item_type'],
          });
          itemsByRental.set(item.rental_id, next);
        }
        const responsibleNamesByRental = new Map<string, string[]>();
        for (const responsible of responsibleRows) {
          const next = responsibleNamesByRental.get(responsible.rental_id) ?? [];
          next.push(responsible.employee_name_snapshot || (responsible.user_id ? profileById.get(responsible.user_id) : undefined) || 'Funcionário');
          responsibleNamesByRental.set(responsible.rental_id, next);
        }
        const rentalRecords = baseRentals.map((rental) => ({
          ...rental,
          rental_number: Number(rental.rental_number),
          customer_name: rental.customer_id ? (customerById.get(rental.customer_id)?.name ?? 'Cliente não disponível') : 'Cliente não disponível',
          items: itemsByRental.get(rental.id) ?? [],
          responsible_names: responsibleNamesByRental.get(rental.id) ?? [],
          responsible_user_ids: responsibleRows.filter((responsible) => responsible.rental_id === rental.id && responsible.user_id).map((responsible) => responsible.user_id as string),
        })) as RentalRecord[];
        const customerData = customerRows;
        const productData = productRows;
        const membersData = memberRows.map((member) => ({
          user_id: member.user_id, role: member.role,
          full_name: profileById.get(member.user_id) || (member.user_id === currentUserId ? email : 'Funcionário'),
        })) as RentalMember[];
        const cached = getWorkspaceSessionCache();
        const scope = cached?.companyId === companyId ? `${cached.userId}:${cached.companyId}` : '';
        setModuleData('rentals','records',scope,rentalRecords);
        setModuleData('rentals','customers',scope,customerData);
        setModuleData('rentals','products',scope,productData);
        setModuleData('rentals','members',scope,membersData);
        setRentals(rentalRecords);
        setCustomers(customerData);
        setProducts(productData);
        setMembers(membersData);
      } catch {
        if (active) setListError('Ocorreu um erro ao carregar as locações. Confira sua conexão e tente novamente.');
      } finally { if (active) setListLoading(false); }
    }
    void loadRentals();
    return () => { active = false; };
  }, [companyId, currentUserId, email, refreshIndex]);

  const filteredRentals = useMemo(() => rentals
    .filter((rental) => (statusFilter === 'all' || rental.status === statusFilter) && matchesRentalSearch(rental, searchTerm))
    .sort((a, b) => {
      if (sortMode === 'created_at') {
        return b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id);
      }
      // Locação: primeiro a data mais próxima no calendário (mais antiga/iminente),
      // para que a locação de hoje apareça antes das próximas datas.
      return a.start_date.localeCompare(b.start_date) || a.id.localeCompare(b.id);
    }), [rentals, searchTerm, statusFilter, sortMode]);
  const pageCount = Math.max(1, Math.ceil(filteredRentals.length / pageSize));
  const visibleRentals = filteredRentals.slice(page * pageSize, (page + 1) * pageSize);
  const visibleRentalIdKey = visibleRentals.map((rental) => rental.id).join('|');

  function openNewRental() {
    const today = localDateValue();
    setEditingRental(null);
    setFormError('');
    setNotice('');
    setFormOpen(true);
    setPage(0);
    setNewFormDefaults({
      ...EMPTY_RENTAL, start_date: today, end_date: today,
      deposit_percentage: String(defaultDepositPercentage),
      responsible_user_ids: currentUserId ? [currentUserId] : [],
    });
  }
  const [newFormDefaults, setNewFormDefaults] = useState<RentalFormValues>(EMPTY_RENTAL);

  // If the browser had to recreate the page, reopen the unfinished rental form.
  useEffect(() => {
    if (!newRentalDraftKey || formOpen || editingRental) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      try {
        if (window.localStorage.getItem(newRentalDraftKey)) setFormOpen(true);
      } catch {
        // Without storage, continue with the regular rentals screen.
      }
    });
    return () => { active = false; };
  }, [newRentalDraftKey, formOpen, editingRental]);

  function openEditRental(rental: RentalRecord) {
    setEditingRental(rental);
    setFormError('');
    setNotice('');
    setFormOpen(true);
    
  }
  function closeForm() {
    if (saving) return;
    try { if (activeRentalDraftKey) window.localStorage.removeItem(activeRentalDraftKey); } catch { /* Ignore unavailable storage. */ }
    setFormOpen(false);
    setEditingRental(null);
    setFormError('');
  }
  async function confirmCompleteRental(settleBalance: boolean) {
    if (!supabase || !companyId || !rentalToComplete || completingRental) return;
    setCompletingRental(true);
    setCompletionError('');
    try {
      if (settleBalance) {
        if (role === 'staff') throw new Error('Seu perfil não tem permissão para registrar recebimentos.');
        const { data: summaryData, error: summaryError } = await supabase.rpc('get_rental_payment_summary', {
          p_company_id: companyId, p_rental_id: rentalToComplete.id,
        });
        if (summaryError) throw summaryError;
        const summary = summaryData as RentalPaymentSummary;
        const remaining = Math.max(0, Number(summary.balance_remaining ?? 0));
        if (remaining > 0) {
          const { error: paymentError } = await supabase.rpc('register_rental_payment_stage', {
            p_company_id: companyId,
            p_rental_id: rentalToComplete.id,
            p_stage: 'balance',
            p_payment_method: completionPaymentMethod,
            p_paid_at: localDateValue(),
            p_apply_default_deposit: false,
          });
          if (paymentError) throw paymentError;
        }
      }
      const { error } = await supabase.rpc('complete_rental', { p_company_id: companyId, p_rental_id: rentalToComplete.id });
      if (error) throw error;
      setNotice(settleBalance
        ? 'Locação #' + rentalToComplete.rental_number + ' concluída e saldo restante registrado como recebido.'
        : 'Locação #' + rentalToComplete.rental_number + ' concluída. O saldo pendente foi mantido no Financeiro.');
      setRentalToComplete(null);
      setViewingRental((current) => current?.id === rentalToComplete.id ? { ...current, status: 'completed' } : current);
      setRefreshIndex((current) => current + 1);
    } catch (error) {
      setCompletionError(error instanceof Error ? error.message : 'Ocorreu um erro ao concluir a locação. Confira sua conexão e tente novamente.');
    } finally { setCompletingRental(false); }
  }

  async function saveRental(values: RentalFormValues) {
    if (!supabase || !companyId || saving) return;
    setSaving(true);
    setFormError('');
    setNotice('');
    const totalAmount = parseRentalPrice(values.total_amount);
    const depositAmount = parseRentalPrice(values.deposit_amount);
    if (depositAmount === null || depositAmount > (totalAmount ?? -1)) { setFormError('O sinal deve ser válido e não pode ser maior que o valor total.'); setSaving(false); return; }
    if (totalAmount === null) { setFormError('Informe um valor total válido.'); setSaving(false); return; }
    const items = values.items.map((item) => ({
      product_id: item.product_id, quantity: Number(item.quantity),
      unit_price: parseRentalPrice(item.unit_price),
    }));
    if (items.some((item) => item.unit_price === null)) {
      setFormError('Confira o preço unitário dos itens.');
      setSaving(false);
      return;
    }
    const commonArgs = {
      p_company_id: companyId,
      p_customer_id: values.customer_id,
      p_start_date: values.start_date,
      p_end_date: values.end_date,
      p_status: values.status,
      p_delivery_method: values.delivery_method,
      p_total_amount: totalAmount,
      p_items: items,
      p_delivery_address: values.delivery_method === 'delivery' ? values.delivery_address.trim() : null,
      p_responsible_user_ids: values.responsible_user_ids,
      p_start_time: values.start_time,
      p_end_time: values.end_time,
    };
    try {
      const atomicArgs = { ...commonArgs, p_deposit_amount: depositAmount };
      let atomicError: { code?: string; message: string } | null = null;
      if (editingRental) {
        const { error } = await supabase.rpc('update_rental_with_items_and_deposit', {
          ...atomicArgs, p_rental_id: editingRental.id,
        });
        atomicError = error;
      } else {
        const { error } = await supabase.rpc('create_rental_with_items_and_deposit', atomicArgs);
        atomicError = error;
      }

      // Production may not have received this new migration yet. Fall back only
      // when PostgREST confirms the atomic RPC is absent from the schema cache.
      if (atomicError?.code === 'PGRST202') {
        let legacyRentalId = editingRental?.id ?? null;
        if (editingRental) {
          const { error } = await supabase.rpc('update_rental_with_items', {
            ...commonArgs, p_rental_id: editingRental.id,
          });
          if (error) { setFormError(formatSaveError(error.message)); return; }
        } else {
          const { data, error } = await supabase.rpc('create_rental_with_items', commonArgs);
          if (error) { setFormError(formatSaveError(error.message)); return; }
          legacyRentalId = typeof data === 'string' ? data : null;
        }
        if (!legacyRentalId) {
          setFormError('A locação foi salva, mas não foi possível identificar o registro para atualizar o sinal. Abra a locação e tente novamente.');
          return;
        }
        const { error: depositError } = await supabase.rpc('set_rental_deposit_amount', {
          p_company_id: companyId, p_rental_id: legacyRentalId, p_deposit_amount: depositAmount,
        });
        if (depositError) {
          setFormError('A locação foi salva, mas o sinal não foi atualizado: ' + depositError.message);
          return;
        }
      } else if (atomicError) {
        setFormError(formatSaveError(atomicError.message));
        return;
      }
      try { if (activeRentalDraftKey) window.localStorage.removeItem(activeRentalDraftKey); } catch { /* Ignore unavailable storage. */ }
      setNotice(editingRental ? 'Locação atualizada com sucesso.' : 'Locação criada com sucesso. A confirmação pelo WhatsApp fica disponível nos detalhes da locação.');
      setFormOpen(false);
      setEditingRental(null);
      setPage(0);
      
      setRefreshIndex((current) => current + 1);
    } catch {
      setFormError('Ocorreu um erro ao salvar a locação. Confira sua conexão e tente novamente.');
    } finally { setSaving(false); }
  }

  useEffect(() => {
    if (!companyId || !supabase || role === 'staff' || !visibleRentalIdKey) return;
    let active = true;
    const rentalIds = visibleRentalIdKey.split('|').filter(Boolean);
    Promise.all(rentalIds.map(async (rentalId) => {
      const { data, error } = await supabase!.rpc('get_rental_payment_summary', {
        p_company_id: companyId, p_rental_id: rentalId,
      });
      return { rentalId, summary: error ? null : data as RentalPaymentSummary };
    })).then((results) => {
      if (!active) return;
      const next: Record<string, { paid_total: number; balance_remaining: number }> = {};
      results.forEach(({ rentalId, summary }) => {
        if (summary) next[rentalId] = {
          paid_total: Number(summary.paid_total ?? 0),
          balance_remaining: Number(summary.balance_remaining ?? 0),
        };
      });
      setPaymentSummaries(next);
    });
    return () => { active = false; };
  }, [companyId, role, visibleRentalIdKey, refreshIndex]);

  useEffect(() => {
    if (!viewingRental || !companyId || !supabase || role === 'staff') return;
    let active = true;
    supabase.rpc('get_rental_payment_summary', {
      p_company_id: companyId, p_rental_id: viewingRental.id,
    }).then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setRentalPaymentSummary(null);
        setRentalPaymentError(error.message);
      } else {
        setRentalPaymentSummary(data as RentalPaymentSummary);
      }
      setRentalPaymentLoading(false);
    });
    return () => { active = false; };
  }, [viewingRental?.id, companyId, role, refreshIndex]);

  function openRentalPaymentStage(stage: 'deposit' | 'balance', applyDefault = false) {
    setRentalPaymentError('');
    setRentalPaymentMethod('Pix');
    setRentalPaymentDate(localDateValue());
    setRentalPaymentStageConfirmation({ stage, applyDefault });
  }

  async function registerRentalPaymentStage() {
    const confirmation = rentalPaymentStageConfirmation;
    if (!supabase || !companyId || !viewingRental || !confirmation || rentalPaymentSaving) return;
    setRentalPaymentSaving(true);
    setRentalPaymentError('');
    try {
      const { error } = await supabase.rpc('register_rental_payment_stage', {
        p_company_id: companyId,
        p_rental_id: viewingRental.id,
        p_stage: confirmation.stage,
        p_payment_method: rentalPaymentMethod,
        p_paid_at: rentalPaymentDate,
        p_apply_default_deposit: confirmation.applyDefault,
      });
      if (error) {
        setRentalPaymentError(error.message);
        return;
      }
      const { data, error: summaryError } = await supabase.rpc('get_rental_payment_summary', {
        p_company_id: companyId, p_rental_id: viewingRental.id,
      });
      if (summaryError) setRentalPaymentError(summaryError.message);
      else setRentalPaymentSummary(data as RentalPaymentSummary);
      setNotice(confirmation.stage === 'deposit' ? 'Sinal registrado no Financeiro.' : 'Quitação registrada no Financeiro.');
      setRentalPaymentStageConfirmation(null);
      setRefreshIndex((value) => value + 1);
    } catch {
      setRentalPaymentError('Não foi possível registrar o recebimento. Tente novamente.');
    } finally {
      setRentalPaymentSaving(false);
    }
  }

  async function reverseRentalPaymentStage(stage: 'deposit' | 'balance') {
    if (!supabase || !companyId || !viewingRental || rentalPaymentSaving) return;
    setRentalPaymentSaving(true);
    setRentalPaymentError('');
    try {
      const { error } = await supabase.rpc('reverse_rental_payment_stage', {
        p_company_id: companyId,
        p_rental_id: viewingRental.id,
        p_stage: stage,
        p_reason: rentalPaymentReversalReason.trim() || null,
      });
      if (error) {
        setRentalPaymentError(error.message);
        return;
      }
      const { data, error: summaryError } = await supabase.rpc('get_rental_payment_summary', {
        p_company_id: companyId, p_rental_id: viewingRental.id,
      });
      if (summaryError) setRentalPaymentError(summaryError.message);
      else setRentalPaymentSummary(data as RentalPaymentSummary);
      setNotice(stage === 'deposit' ? 'Pagamento do sinal desfeito. O valor voltou para o saldo a receber.' : 'Quitação desfeita. O saldo voltou para o financeiro.');
      setRentalPaymentReversal(null);
      setRentalPaymentReversalReason('');
      setRefreshIndex((value) => value + 1);
    } catch {
      setRentalPaymentError('Não foi possível desfazer o pagamento. Tente novamente.');
    } finally {
      setRentalPaymentSaving(false);
    }
  }

  async function createCustomerPortalLink() {
    if (!supabase || !viewingRental || portalLinkLoading) return;
    setPortalLinkLoading(true);
    setPortalLinkError('');
    setPortalLink('');
    try {
      const { data, error } = await supabase.functions.invoke('rental-customer-portal', {
        body: { action: 'create', rental_id: viewingRental.id },
      });
      if (error || !data?.token) {
        setPortalLinkError(data?.error ?? error?.message ?? 'Não foi possível gerar o link. Tente novamente.');
        return;
      }
      const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? '/kidsloc-app').replace(/\/$/, '');
      setPortalLink(window.location.origin + basePath + '/reserva/#token=' + encodeURIComponent(data.token));
      setNotice('Link do portal gerado. Ele é válido por 180 dias.');
    } catch {
      setPortalLinkError('Ocorreu um erro ao gerar o link. Confira sua conexão e tente novamente.');
    } finally {
      setPortalLinkLoading(false);
    }
  }

  async function copyCustomerPortalLink() {
    if (!portalLink) return;
    try {
      await navigator.clipboard.writeText(portalLink);
      setNotice('Link do portal copiado. Você já pode enviar ao cliente.');
    } catch {
      setPortalLinkError('Não foi possível copiar automaticamente. Selecione e copie o endereço exibido.');
    }
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(0);
    setSearchTerm(searchDraft.trim());
    setNotice('');
  }
  function clearFilters() {
    setSearchOpen(false);
    setSearchDraft('');
    setSearchTerm('');
    setStatusFilter('all');
    setPage(0);
    setNotice('');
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
  if (accessError) return <main className="grid min-h-screen place-items-center bg-[#f8f7fc] px-5"><section className="w-full max-w-md rounded-2xl border border-purple-100 bg-white p-6 shadow-sm"><h1 className="text-xl font-bold">Não foi possível abrir Locações</h1><p role="alert" className="mt-3 text-sm leading-6 text-gray-600">{accessError}</p><button type="button" onClick={() => window.location.reload()} className="mt-5 rounded-xl bg-[#8054d8] px-4 py-3 text-sm font-semibold text-white">Tentar novamente</button></section></main>;
  if (!companyId) return null;

  return (
    <AppShell companyName={companyName} email={email} role={role} companyId={companyId ?? undefined} basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={signingOut} onSignOut={signOut}>
      <section className="kl-workspace-refresh" aria-labelledby="rentals-title">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#8054d8]">Gestão da empresa</p><h1 id="rentals-title" className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Locações</h1><p className="mt-2 text-sm text-gray-500">Acompanhe reservas, períodos, itens e funcionários responsáveis.</p></div>
          {!formOpen && <CompactListActions searchOpen={searchOpen} onToggleSearch={() => setSearchOpen((value) => !value)} onAdd={openNewRental} addLabel="Nova locação" />}
        </div>
        {notice && !formOpen && <div role="status" className="mb-4 rounded-xl border border-green-100 bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</div>}
        <WorkspaceModal zIndex={150} open={Boolean(rentalPaymentStageConfirmation)} title={rentalPaymentStageConfirmation?.stage === 'deposit' ? (rentalPaymentStageConfirmation.applyDefault ? 'Aplicar sinal padrão nesta locação?' : 'Confirmar pagamento do sinal') : 'Confirmar quitação do saldo'} description={rentalPaymentStageConfirmation?.applyDefault ? 'Esta locação foi criada antes do controle de sinal. O valor só será preenchido depois da sua confirmação.' : 'Informe como o cliente realizou o pagamento antes de confirmar.'} onClose={() => { if (!rentalPaymentSaving) setRentalPaymentStageConfirmation(null); }} size="md">
          <div className="space-y-4">
            {rentalPaymentStageConfirmation?.applyDefault && <div className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
              <p>Percentual padrão atual: <strong>{rentalPaymentSummary?.default_deposit_percentage ?? defaultDepositPercentage}%</strong></p>
              <p className="mt-1">Valor que falta registrar como sinal: <strong>{new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Math.max(0, Math.round((Number(rentalPaymentSummary?.total_amount ?? viewingRental?.total_amount ?? 0) * Number(rentalPaymentSummary?.default_deposit_percentage ?? defaultDepositPercentage))/100*100)/100 - Number(rentalPaymentSummary?.paid_total ?? 0)))}</strong></p>
              <p className="mt-2 text-xs">Essa alteração será aplicada somente a esta locação antiga. As demais não serão modificadas.</p>
            </div>}
            <div className="space-y-3">
              <label className="block text-sm font-medium text-amber-950">Forma de pagamento<AppSelect value={rentalPaymentMethod} onChange={(event) => setRentalPaymentMethod(event.target.value)} className="mt-1 w-full rounded-xl border border-gray-200 bg-white p-3 text-sm"><option value="Pix">Pix</option><option value="Dinheiro">Dinheiro</option><option value="Cartão de crédito">Cartão de crédito</option><option value="Cartão de débito">Cartão de débito</option><option value="Transferência bancária">Transferência bancária</option><option value="Outro">Outro</option></AppSelect></label>
              <label className="block text-sm font-medium text-amber-950">Data do pagamento<input type="date" required value={rentalPaymentDate} onChange={(event) => setRentalPaymentDate(event.target.value)} className="mt-1 w-full rounded-xl border border-gray-200 bg-white p-3 text-sm" /></label>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={() => setRentalPaymentStageConfirmation(null)} className="rounded-xl border px-4 py-3 text-sm">Cancelar</button>
              <button type="button" disabled={rentalPaymentSaving || !rentalPaymentMethod || !rentalPaymentDate} onClick={() => void registerRentalPaymentStage()} className="rounded-xl bg-[#8054d8] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{rentalPaymentSaving?'Registrando...':rentalPaymentStageConfirmation?.applyDefault?'Aplicar sinal e registrar pagamento':'Confirmar recebimento'}</button></div>
            </div>
          </div>
        </WorkspaceModal>
        <WorkspaceModal zIndex={140} open={Boolean(rentalPaymentReversal)} title={rentalPaymentReversal === 'deposit' ? 'Desfazer pagamento do sinal?' : 'Desfazer quitação do saldo?'} description="O recebimento será marcado como estornado, sem apagar o histórico. O valor voltará a constar como pendente no financeiro." onClose={() => { if (!rentalPaymentSaving) setRentalPaymentReversal(null); }} size="md">
          <div className="space-y-4">
            <p className="text-sm leading-6 text-gray-600">Use esta opção se o pagamento foi registrado por engano ou se o valor foi devolvido ao cliente.</p>
            <label className="block text-sm font-medium text-gray-700">Motivo (opcional)<input value={rentalPaymentReversalReason} onChange={(event) => setRentalPaymentReversalReason(event.target.value)} maxLength={300} placeholder="Ex.: pagamento lançado por engano ou valor devolvido" className="mt-1 w-full rounded-xl border border-gray-200 p-3" /></label>
            {rentalPaymentError && <p role="alert" className="text-sm text-red-700">{rentalPaymentError}</p>}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" disabled={rentalPaymentSaving} onClick={() => setRentalPaymentReversal(null)} className="rounded-xl border px-4 py-3 text-sm">Manter pagamento</button>
              <button type="button" disabled={rentalPaymentSaving} onClick={() => rentalPaymentReversal && void reverseRentalPaymentStage(rentalPaymentReversal)} className="rounded-xl bg-amber-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{rentalPaymentSaving ? 'Atualizando...' : 'Confirmar estorno'}</button>
            </div>
          </div>
        </WorkspaceModal>
        <WorkspaceModal open={formOpen} title={editingRental ? 'Editar locação #' + editingRental.rental_number : 'Nova locação'} description="Organize cliente, período, equipamentos, valores e responsáveis." onClose={closeForm} size="xl">
          <RentalForm key={editingRental?.id ?? 'new-rental'} initialValues={editingRental ? {
            customer_id: editingRental.customer_id ?? '',
            start_date: editingRental.start_date, end_date: editingRental.end_date,
            start_time: editingRental.start_time?.slice(0,5) ?? '09:00',
            end_time: editingRental.end_time?.slice(0,5) ?? '18:00',
            status: editingRental.status, delivery_method: editingRental.delivery_method,
            delivery_address: editingRental.delivery_address ?? '',
            total_amount: String(editingRental.total_amount).replace('.', ','),
            deposit_amount: String(editingRental.deposit_amount ?? 0).replace('.', ','),
            deposit_percentage: Number(editingRental.total_amount) > 0 ? (Number(editingRental.deposit_amount ?? 0) / Number(editingRental.total_amount) * 100).toFixed(2).replace('.', ',') : '0',
            responsible_user_ids: editingRental.responsible_user_ids, items: editingRental.items.map((item) => ({
              product_id: item.product_id, quantity: String(item.quantity),
              unit_price: String(item.unit_price).replace('.', ','),
            })),
          } : newFormDefaults} isEditing={Boolean(editingRental)} saving={saving} error={formError}
            customers={customers} products={products} members={members} currentUserId={currentUserId} draftStorageKey={activeRentalDraftKey}
            onCancel={closeForm} onSubmit={saveRental} />
        </WorkspaceModal>
        <WorkspaceModal open={Boolean(viewingRental)} title={viewingRental ? 'Locação #' + viewingRental.rental_number : 'Detalhes da locação'} description="Resumo completo do registro selecionado." onClose={() => { setViewingRental(null); setRentalPaymentSummary(null); setRentalPaymentError(''); setRentalPaymentLoading(false); if (searchParams.has('rentalId')) router.replace('/app/rentals/'); }} size="lg">
          {viewingRental && <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-purple-50 p-4">
              <div><p className="text-xs font-semibold uppercase tracking-wide text-purple-600">Cliente</p><h3 className="mt-1 text-xl font-bold text-gray-900">{viewingRental.customer_name}</h3></div>
              <span className="rounded-full bg-white px-3 py-1.5 text-xs font-bold text-purple-700">{viewingRental.status === 'completed' ? 'Concluída' : viewingRental.status === 'confirmed' ? 'Confirmada' : viewingRental.status === 'ongoing' ? 'Em andamento' : viewingRental.status === 'cancelled' ? 'Cancelada' : 'Pendente'}</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-gray-100 p-4"><p className="text-xs text-gray-500">Período</p><p className="mt-1 font-semibold text-gray-900">{viewingRental.start_date} – {viewingRental.end_date}</p><p className="mt-1 text-sm text-gray-500">{viewingRental.start_time?.slice(0,5) ?? '—'} às {viewingRental.end_time?.slice(0,5) ?? '—'}</p></div>
              <div className="rounded-xl border border-gray-100 p-4"><p className="text-xs text-gray-500">Entrega ou retirada</p><p className="mt-1 font-semibold text-gray-900">{viewingRental.delivery_method === 'delivery' ? 'Entrega' : 'Retirada'}</p>{viewingRental.delivery_method === 'delivery' && viewingRental.delivery_address?.trim() && <div className="mt-2 space-y-2">
                  <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(viewingRental.delivery_address.trim())}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-2 text-sm font-semibold text-[#6840bd] underline decoration-purple-200 underline-offset-2 hover:text-[#4f2c9b]">
                    <span aria-hidden="true">📍</span><span>{viewingRental.delivery_address}</span>
                  </a>
                  <div className="flex flex-wrap gap-2">
                    <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(viewingRental.delivery_address.trim())}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-white px-3 py-2 text-xs font-semibold text-[#6840bd] hover:bg-purple-50">Abrir no Maps ↗</a>
                    <a href={`https://waze.com/ul?q=${encodeURIComponent(viewingRental.delivery_address.trim())}&navigate=yes`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50">Abrir no Waze ↗</a>
                  </div>
                </div>}</div>
            </div>
            <div><h3 className="mb-2 text-sm font-bold uppercase tracking-wide text-purple-700">Itens da locação</h3><div className="divide-y divide-gray-100 rounded-xl border border-gray-100">{viewingRental.items.map(item => <div key={item.id} className="flex justify-between gap-3 p-3 text-sm"><span className="text-gray-700">{item.product_name} × {item.quantity}</span><strong className="text-gray-900">{item.unit_price === 0 ? 'Incluído no combo' : 'R$ ' + Number(item.subtotal).toFixed(2).replace('.', ',')}</strong></div>)}</div></div>
            <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-xl bg-gray-50 p-4"><p className="text-xs text-gray-500">Responsáveis</p><p className="mt-1 text-sm font-semibold text-gray-900">{viewingRental.responsible_names.join(', ') || 'Não definidos'}</p></div><div className="rounded-xl bg-gray-50 p-4"><p className="text-xs text-gray-500">Valor total</p><p className="mt-1 text-2xl font-bold text-gray-900">R$ {Number(viewingRental.total_amount).toFixed(2).replace('.', ',')}</p><p className="mt-2 text-xs text-gray-500">Sinal configurado: <strong className="text-gray-800">R$ {Number(viewingRental.deposit_amount ?? 0).toFixed(2).replace('.', ',')}</strong></p></div></div>
            {role !== 'staff' && <section className="space-y-3 rounded-xl border border-purple-100 bg-purple-50/60 p-4">
              <div><h3 className="text-sm font-bold text-purple-950">Portal exclusivo do cliente · Premium</h3><p className="mt-1 text-xs leading-5 text-purple-800">Gere um link individual para o cliente consultar os itens contratados, fotos, datas, endereço, valores e contrato disponível. O link expira em 180 dias; gerar outro desativa o anterior.</p></div>
              {portalLink ? <div className="space-y-2">
                <label htmlFor="customer-portal-link" className="block text-xs font-semibold text-purple-900">Link individual desta locação</label>
                <input id="customer-portal-link" readOnly value={portalLink} onFocus={(event) => event.currentTarget.select()} className="w-full rounded-lg border border-purple-200 bg-white px-3 py-2.5 text-xs text-slate-700" />
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void copyCustomerPortalLink()} className="rounded-xl bg-[#6840bd] px-4 py-2.5 text-sm font-semibold text-white">Copiar link</button>
                  <button type="button" onClick={() => void createCustomerPortalLink()} disabled={portalLinkLoading} className="rounded-xl border border-purple-200 bg-white px-4 py-2.5 text-sm font-semibold text-purple-800 disabled:opacity-50">{portalLinkLoading ? 'Gerando...' : 'Gerar novo link'}</button>
                </div>
              </div> : <button type="button" onClick={() => void createCustomerPortalLink()} disabled={portalLinkLoading} className="rounded-xl bg-[#6840bd] px-4 py-3 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-50">{portalLinkLoading ? 'Gerando link seguro...' : 'Gerar link do portal do cliente'}</button>}
              {portalLinkError && <p role="alert" className="rounded-lg border border-red-100 bg-red-50 p-3 text-xs text-red-700">{portalLinkError}</p>}
            </section>}
            {role !== 'staff' && <section className="space-y-3 rounded-xl border border-emerald-100 bg-emerald-50/50 p-4">
              <div><h3 className="text-sm font-bold text-emerald-900">Pagamentos da locação</h3><p className="mt-1 text-xs text-emerald-800">Registre o sinal ou quite o saldo com um toque, sem digitar valores.</p></div>
              {rentalPaymentLoading ? <p className="text-sm text-gray-600">Consultando pagamentos...</p> : rentalPaymentSummary ? <div className="grid gap-2 sm:grid-cols-3">
                <div><p className="text-xs text-gray-500">Já recebido</p><strong className="text-sm text-gray-900">R$ {Number(rentalPaymentSummary.paid_total).toFixed(2).replace('.', ',')}</strong></div>
                <div><p className="text-xs text-gray-500">Sinal pendente</p><strong className="text-sm text-gray-900">R$ {Number(rentalPaymentSummary.deposit_remaining).toFixed(2).replace('.', ',')}</strong></div>
                <div><p className="text-xs text-gray-500">Saldo para quitar</p><strong className="text-sm text-gray-900">R$ {Number(rentalPaymentSummary.balance_remaining).toFixed(2).replace('.', ',')}</strong></div>
              </div> : <p className="text-sm text-gray-600">Não foi possível consultar os pagamentos. {rentalPaymentError}</p>}
              {rentalPaymentError && rentalPaymentSummary && <p role="alert" className="text-sm text-red-700">{rentalPaymentError}</p>}
              <div className="grid grid-cols-2 items-stretch gap-2">
                {rentalPaymentSummary?.deposit_registered ? (
                  <button type="button" disabled={rentalPaymentSaving || rentalPaymentLoading} onClick={() => { setRentalPaymentReversal('deposit'); setRentalPaymentReversalReason(''); }} className="flex min-h-11 w-full items-center justify-center rounded-lg border border-amber-300 bg-amber-50 px-2 py-2 text-center text-xs font-semibold leading-tight text-amber-900 disabled:opacity-40 sm:text-sm">Desfazer pagamento do sinal</button>
                ) : (
                  <button type="button" disabled={rentalPaymentSaving || rentalPaymentLoading || !rentalPaymentSummary || (rentalPaymentSummary.legacy_deposit_missing ? Math.max(0, Math.round(rentalPaymentSummary.total_amount * rentalPaymentSummary.default_deposit_percentage)/100*100)/100 - rentalPaymentSummary.paid_total <= 0 : rentalPaymentSummary.deposit_remaining <= 0) || viewingRental.status === 'cancelled'} onClick={() => openRentalPaymentStage('deposit', Boolean(rentalPaymentSummary?.legacy_deposit_missing))} className="flex min-h-11 w-full items-center justify-center rounded-lg bg-emerald-700 px-2 py-2 text-center text-xs font-semibold leading-tight text-white disabled:opacity-40 sm:text-sm">Pagou sinal</button>
                )}
                {rentalPaymentSummary?.balance_registered ? (
                  <button type="button" disabled={rentalPaymentSaving || rentalPaymentLoading} onClick={() => { setRentalPaymentReversal('balance'); setRentalPaymentReversalReason(''); }} className="flex min-h-11 w-full items-center justify-center rounded-lg border border-amber-300 bg-amber-50 px-2 py-2 text-center text-xs font-semibold leading-tight text-amber-900 disabled:opacity-40 sm:text-sm">Desfazer quitação do saldo</button>
                ) : (
                  <button type="button" disabled={rentalPaymentSaving || rentalPaymentLoading || !rentalPaymentSummary || rentalPaymentSummary.balance_remaining <= 0 || viewingRental.status === 'cancelled'} onClick={() => openRentalPaymentStage('balance')} className="flex min-h-11 w-full items-center justify-center rounded-lg bg-[#8054d8] px-2 py-2 text-center text-xs font-semibold leading-tight text-white disabled:opacity-40 sm:text-sm">Quitou saldo restante</button>
                )}
                {rentalPaymentSaving && <span className="self-center text-xs text-gray-500">Atualizando pagamento...</span>}
              </div>
            </section>}
            <div className="grid grid-cols-2 gap-2 border-t border-gray-100 pt-4">
              <button type="button" onClick={() => { const customer = customers.find((item) => item.id === viewingRental.customer_id); setConfirmationText(formatRentalWhatsAppMessage({ companyName, customerName: viewingRental.customer_name, startDate: viewingRental.start_date, endDate: viewingRental.end_date, startTime: viewingRental.start_time?.slice(0,5) ?? '—', endTime: viewingRental.end_time?.slice(0,5) ?? '—', items: viewingRental.items.map((item) => ({ name: item.product_name, quantity: item.quantity })), deliveryMethod: viewingRental.delivery_method, deliveryAddress: viewingRental.delivery_address ?? '', totalAmount: Number(viewingRental.total_amount) })); setConfirmationRental(viewingRental); }} className="order-2 flex min-h-11 w-full items-center justify-center rounded-lg bg-green-600 px-3 py-2 text-center text-xs font-semibold leading-tight text-white shadow-sm hover:bg-green-700 sm:text-sm">Preparar confirmação</button>
              <button type="button" onClick={() => setViewingRental(null)} className="order-3 col-span-2 flex min-h-10 w-full items-center justify-center rounded-lg border border-gray-200 px-3 py-2 text-center text-xs font-semibold text-gray-700 sm:text-sm">Fechar</button>
              <button type="button" onClick={() => { const selected = viewingRental; setViewingRental(null); openEditRental(selected); }} className="order-1 flex min-h-11 w-full items-center justify-center rounded-lg bg-[#8054d8] px-3 py-2 text-center text-xs font-semibold text-white sm:text-sm">Editar locação</button>
            </div>
          </div>}
        </WorkspaceModal>
        <WorkspaceModal open={Boolean(confirmationRental)} title="Confirmar locação pelo WhatsApp" description="Revise e personalize a mensagem antes de abrir o WhatsApp." onClose={() => setConfirmationRental(null)} size="lg">
          {confirmationRental && (() => {
            const customer = customers.find((item) => item.id === confirmationRental.customer_id);
            const phone = normalizeWhatsAppPhone(customer?.phone);
            return <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-2xl bg-gradient-to-r from-[#f1eaff] to-[#f8f5ff] p-4">
                <div className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white text-[#8054d8] shadow-sm"><span className="text-xl">✉</span></div>
                <div><p className="text-sm font-bold text-gray-900">{confirmationRental.customer_name}</p><p className="text-xs text-gray-500">Locação #{confirmationRental.rental_number} · {phone ? '+' + phone : 'Telefone não cadastrado'}</p></div>
              </div>
              <label htmlFor="rental-confirmation-message" className="block text-sm font-semibold text-gray-800">Mensagem para o cliente</label>
              <textarea id="rental-confirmation-message" value={confirmationText} onChange={(event) => setConfirmationText(event.target.value)} rows={12} className="block w-full resize-y rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm leading-6 text-gray-700 outline-none transition focus:border-[#8054d8] focus:ring-4 focus:ring-purple-100" />
              <div className="flex items-center justify-between text-xs text-gray-400"><span>Você pode editar qualquer informação antes de enviar.</span><span>{confirmationText.length} caracteres</span></div>
              <div className="rounded-xl border border-green-100 bg-green-50/70 p-4">
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-green-800">Prévia da mensagem</p>
                <div className="whitespace-pre-wrap rounded-xl rounded-tl-sm bg-white p-4 text-sm leading-6 text-gray-700 shadow-sm">{confirmationText || 'Digite a mensagem que deseja enviar.'}</div>
              </div>
              {!phone && <p role="alert" className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Cadastre um telefone válido para este cliente antes de enviar a confirmação.</p>}
              <div className="flex flex-col-reverse justify-end gap-2 border-t border-gray-100 pt-4 sm:flex-row">
                <button type="button" onClick={() => setConfirmationRental(null)} className="rounded-xl border border-gray-200 px-5 py-3 text-sm font-semibold text-gray-700">Fechar</button>
                <button type="button" disabled={!phone || !confirmationText.trim()} onClick={() => window.open('https://wa.me/' + phone + '?text=' + encodeURIComponent(confirmationText), '_blank', 'noopener,noreferrer')} className="rounded-xl bg-[#16a34a] px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-40">Abrir WhatsApp para enviar</button>
              </div>
            </div>;
          })()}
        </WorkspaceModal>
        <WorkspaceModal open={Boolean(rentalToComplete)} title="Finalizar locação" description="Escolha como deseja tratar o saldo restante desta locação." onClose={() => { if (!completingRental) { setRentalToComplete(null); setCompletionError(''); } }} size="md" zIndex={180}>
          {rentalToComplete && <div className="space-y-4">
            <div className="rounded-xl border border-green-100 bg-green-50 p-4">
              <p className="font-semibold text-gray-900">Locação #{rentalToComplete.rental_number}</p>
              <p className="mt-1 text-sm text-gray-700">{rentalToComplete.customer_name}</p>
              <p className="mt-2 text-xs text-gray-600">Valor total: <strong>{formatRentalPrice(rentalToComplete.total_amount)}</strong></p>
              {role !== 'staff' && <div className="mt-2 space-y-1 text-xs text-gray-700">
                <p>Já recebido: <strong>{paymentSummaries[rentalToComplete.id] ? formatRentalPrice(paymentSummaries[rentalToComplete.id].paid_total) : 'Consultando...'}</strong></p>
                <p>Saldo restante: <strong>{paymentSummaries[rentalToComplete.id] ? formatRentalPrice(paymentSummaries[rentalToComplete.id].balance_remaining) : 'Consultando...'}</strong></p>
              </div>}
            </div>
            {role !== 'staff' && <label className="block text-sm font-semibold text-gray-700">Forma de recebimento usada na quitação<AppSelect value={completionPaymentMethod} onChange={(event) => setCompletionPaymentMethod(event.target.value)} className="mt-1 w-full rounded-xl border border-gray-200 bg-white p-3 text-sm"><option>Pix</option><option>Dinheiro</option><option>Cartão</option><option>Transferência</option><option>Outro</option></AppSelect></label>}
            {completionError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{completionError}</p>}
            <div className="grid gap-2 border-t border-gray-100 pt-4">
              {role !== 'staff' && <button type="button" disabled={completingRental} onClick={() => void confirmCompleteRental(true)} className="rounded-xl bg-green-700 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-green-800 disabled:cursor-wait disabled:opacity-60">{completingRental ? 'Finalizando...' : 'Finalizar e quitar saldo restante'}</button>}
              <button type="button" disabled={completingRental} onClick={() => void confirmCompleteRental(false)} className="rounded-xl border border-purple-200 bg-white px-5 py-3 text-sm font-semibold text-[#6840bd] hover:bg-purple-50 disabled:cursor-wait disabled:opacity-60">Finalizar sem quitar (manter pendente)</button>
              <button type="button" disabled={completingRental} onClick={() => { setRentalToComplete(null); setCompletionError(''); }} className="rounded-xl px-5 py-2 text-sm font-semibold text-gray-600 disabled:opacity-50">Cancelar</button>
            </div>
            {role !== 'staff' && <p className="text-[11px] leading-5 text-gray-500">A quitação será registrada no Financeiro com a forma de recebimento selecionada. Se o cliente pagar depois, escolha “Finalizar sem quitar”.</p>}
          </div>}
        </WorkspaceModal>
        {searchOpen && <form onSubmit={submitSearch} className="mb-4 rounded-2xl border border-purple-100 bg-white p-3">
          <label htmlFor="rental-search" className="sr-only">Pesquisar locações</label>
          <input id="rental-search" type="search" value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Buscar por número, cliente, item ou responsável" className="block w-full rounded-xl border border-gray-200 px-4 py-3 text-sm outline-none focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100" />
          <div className="mt-3 flex flex-col gap-3 border-t border-gray-100 pt-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="w-full min-w-0 text-xs font-semibold text-gray-500 sm:w-auto sm:min-w-48">Situação
              <div className="mt-1"><SearchablePicker title="Filtrar por situação" value={statusFilter} options={[
                { value: 'all', label: 'Todas' }, { value: 'pending', label: 'Pendentes' }, { value: 'confirmed', label: 'Confirmadas' },
                { value: 'ongoing', label: 'Em andamento' }, { value: 'completed', label: 'Concluídas' }, { value: 'cancelled', label: 'Canceladas' },
              ]} placeholder="Todas" searchPlaceholder="Buscar situação..." emptyText="Nenhuma situação encontrada." onChange={(value) => { setStatusFilter(value as 'all' | RentalStatus); setPage(0); }} /></div>
            </div>
            <div className="flex gap-2">
              <button type="submit" className="flex-1 rounded-xl bg-gray-900 px-5 py-3 text-sm font-semibold text-white transition hover:bg-gray-700 sm:flex-none">Pesquisar</button>
              <button type="button" onClick={clearFilters} className="rounded-xl border border-gray-200 px-4 py-3 text-sm font-semibold text-gray-700">Limpar</button>
            </div>
          </div>
        </form>}
        {listError && <div className="mb-4 flex flex-col gap-3 rounded-xl border border-red-100 bg-red-50 p-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between"><p role="alert">{listError}</p><button type="button" onClick={() => setRefreshIndex((current) => current + 1)} className="font-semibold underline">Tentar novamente</button></div>}
        <RentalList rentals={visibleRentals} loading={listLoading} totalCount={filteredRentals.length} paymentSummaries={paymentSummaries} showPaymentSummary={role !== 'staff'} page={page} pageSize={pageSize} sortMode={sortMode} onSortModeChange={(mode) => { setSortMode(mode); setPage(0); }}
          onPageChange={(next) => setPage(Math.max(0, Math.min(next, pageCount - 1)))} onEdit={openEditRental} onComplete={(rental) => { setCompletionError(''); setRentalToComplete(rental); }} onView={(rental) => { setRentalPaymentSummary(null); setRentalPaymentError(''); setPortalLink(''); setPortalLinkError(''); setRentalPaymentLoading(Boolean(companyId && supabase && role !== 'staff')); setViewingRental(rental); }} />
        {!listLoading && filteredRentals.length > 0 && <p className="mt-3 text-right text-xs text-gray-400">Exibindo somente locações às quais sua conta tem acesso.</p>}
      </section>
    </AppShell>
  );
}
