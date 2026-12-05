'use client';

/* Supabase query results are dynamically typed across generated schema revisions. */
/* eslint-disable @typescript-eslint/no-explicit-any */

import { supabase } from './supabase';
import { setModuleData } from './module-data-cache';

type Role = 'admin' | 'staff';

async function fetchAll<T>(query: any): Promise<T[]> {
  const rows: T[] = [];
  const size = 1000;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await query.range(offset, offset + size - 1);
    if (error) throw error;
    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < size) return rows;
  }
}

/**
 * Each module warms independently. A slow or failed query in one module must
 * never hold up the cache for another module. The signed-in client keeps RLS
 * enforcement intact; cache keys remain isolated by user + company.
 */
async function preloadCoreData(client: NonNullable<typeof supabase>, companyId: string, scope: string): Promise<void> {
  const [customers, products] = await Promise.all([
    fetchAll<any>(client.from('customers')
      .select('id,company_id,name,phone,email,address,notes,created_at,updated_at,cpf,rg,zip,neighborhood,city_state')
      .eq('company_id', companyId).order('name', { ascending: true }).order('id', { ascending: true })),
    fetchAll<any>(client.from('products')
      .select('id,company_id,name,description,item_type,inventory_mode,total_quantity,daily_price,event_price,active,notes,image_path,created_at,updated_at')
      .eq('company_id', companyId).order('name', { ascending: true }).order('id', { ascending: true })),
  ]);
  setModuleData('customers', 'records', scope, customers);
  setModuleData('customers', 'totalCount', scope, customers.length);
  setModuleData('products', 'records', scope, products);
  setModuleData('products', 'totalCount', scope, products.length);
}

async function preloadRentals(client: NonNullable<typeof supabase>, companyId: string, scope: string): Promise<void> {
  const [rentalRows, rentalCustomers, rentalProducts, members] = await Promise.all([
    fetchAll<any>(client.from('rentals')
      .select('id,company_id,rental_number,customer_id,start_date,end_date,start_time,end_time,status,delivery_method,delivery_address,delivery_fee,discount,total_amount,deposit_amount,notes,created_by,created_at,updated_at')
      .eq('company_id', companyId).order('start_date', { ascending: false }).order('id', { ascending: false })),
    fetchAll<any>(client.from('customers').select('id,name,phone')
      .eq('company_id', companyId).order('name').order('id')),
    fetchAll<any>(client.from('products').select('id,name,item_type,inventory_mode,total_quantity,daily_price,event_price')
      .eq('company_id', companyId).eq('active', true).order('name').order('id')),
    fetchAll<any>(client.from('company_members').select('user_id,role')
      .eq('company_id', companyId).order('user_id')),
  ]);
  const rentalIds = rentalRows.map((r: any) => r.id);
  const memberIds = members.map((m: any) => m.user_id).filter(Boolean);
  const rentalBatches = Array.from({ length: Math.ceil(rentalIds.length / 300) }, (_, index) => rentalIds.slice(index * 300, (index + 1) * 300));
  const memberBatches = Array.from({ length: Math.ceil(memberIds.length / 300) }, (_, index) => memberIds.slice(index * 300, (index + 1) * 300));
  const [itemParts, responsibleParts, profileParts] = await Promise.all([
    Promise.all(rentalBatches.map(ids => fetchAll<any>(client.from('rental_items')
      .select('id,rental_id,product_id,quantity,unit_price,subtotal').eq('company_id', companyId)
      .in('rental_id', ids).order('rental_id').order('id')))),
    Promise.all(rentalBatches.map(ids => fetchAll<any>(client.from('rental_responsibles')
      .select('rental_id,user_id,employee_name_snapshot').eq('company_id', companyId)
      .in('rental_id', ids).order('rental_id').order('user_id')))),
    Promise.all(memberBatches.map(ids => fetchAll<any>(client.from('profiles')
      .select('id,full_name').in('id', ids).order('id')))),
  ]);
  const itemRows = itemParts.flat();
  const responsibleRows = responsibleParts.flat();
  const profileRows = profileParts.flat();
  const customerMap = new Map(rentalCustomers.map((x: any) => [x.id, x]));
  const productMap = new Map(rentalProducts.map((x: any) => [x.id, x]));
  const profileMap = new Map(profileRows.map((x: any) => [x.id, x.full_name]));
  const itemsByRental = new Map<string, any[]>();
  for (const item of itemRows) {
    const product = productMap.get(item.product_id);
    const grouped = itemsByRental.get(item.rental_id) ?? [];
    grouped.push({ ...item, product_name: product?.name ?? 'Item do catálogo', item_type: product?.item_type ?? 'toy' });
    itemsByRental.set(item.rental_id, grouped);
  }
  const responsibleByRental = new Map<string, string[]>();
  for (const responsible of responsibleRows) {
    const grouped = responsibleByRental.get(responsible.rental_id) ?? [];
    grouped.push(responsible.employee_name_snapshot || (responsible.user_id ? profileMap.get(responsible.user_id) : undefined) || 'Funcionário');
    responsibleByRental.set(responsible.rental_id, grouped);
  }
  setModuleData('rentals', 'records', scope, rentalRows.map((r: any) => ({
    ...r, rental_number: Number(r.rental_number),
    customer_name: r.customer_id ? (customerMap.get(r.customer_id)?.name ?? 'Cliente não disponível') : 'Cliente não disponível',
    items: itemsByRental.get(r.id) ?? [],
    responsible_names: responsibleByRental.get(r.id) ?? [],
    responsible_user_ids: responsibleRows.filter((x: any) => x.rental_id === r.id && x.user_id).map((x: any) => x.user_id),
  })));
  setModuleData('rentals', 'customers', scope, rentalCustomers);
  setModuleData('rentals', 'products', scope, rentalProducts);
  setModuleData('rentals', 'members', scope, members);
}

async function preloadCalendar(client: NonNullable<typeof supabase>, companyId: string, scope: string): Promise<void> {
  const now = new Date();
  const firstDay = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), '01'].join('-');
  const lastDate = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const lastDay = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(lastDate).padStart(2, '0')].join('-');
  const [calendarRentals, calendarCustomers, calendarProducts] = await Promise.all([
    fetchAll<any>(client.from('rentals')
      .select('id,rental_number,customer_id,start_date,end_date,start_time,end_time,status,total_amount')
      .eq('company_id', companyId).neq('status', 'cancelled')
      .lte('start_date', lastDay).gte('end_date', firstDay).order('start_date').order('id')),
    fetchAll<any>(client.from('customers').select('id,name')
      .eq('company_id', companyId).order('id')),
    fetchAll<any>(client.from('products').select('id,name,total_quantity')
      .eq('company_id', companyId).eq('active', true)
      .in('item_type', ['toy', 'machine']).order('name').order('id')),
  ]);
  const rentalIds = calendarRentals.map((r: any) => r.id);
  const batches = Array.from({ length: Math.ceil(rentalIds.length / 300) }, (_, index) => rentalIds.slice(index * 300, (index + 1) * 300));
  const itemParts = await Promise.all(batches.map(ids => fetchAll<any>(client.from('rental_items')
    .select('rental_id,product_id,quantity').eq('company_id', companyId)
    .in('rental_id', ids).order('rental_id').order('product_id'))));
  setModuleData('calendar', 'rentals', scope, calendarRentals);
  setModuleData('calendar', 'customers', scope, Object.fromEntries(calendarCustomers.map((x: any) => [x.id, x.name])));
  setModuleData('calendar', 'products', scope, calendarProducts);
  setModuleData('calendar', 'rentalItems', scope, itemParts.flat());
}

async function preloadQuotes(client: NonNullable<typeof supabase>, companyId: string, scope: string): Promise<void> {
  const [quoteCustomers, quoteProducts, quoteRows] = await Promise.all([
    fetchAll<any>(client.from('customers').select('id,name,phone')
      .eq('company_id', companyId).order('name').order('id')),
    fetchAll<any>(client.from('products').select('id,name,daily_price,event_price,item_type')
      .eq('company_id', companyId).eq('active', true).order('name').order('id')),
    fetchAll<any>(client.from('rental_quotes')
      .select('id,quote_number,customer_id,status,issue_date,valid_until,event_date,start_time,end_time,delivery_method,delivery_address,delivery_fee,discount,subtotal,total_amount,notes')
      .eq('company_id', companyId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(200)),
  ]);
  const ids = quoteRows.map((q: any) => q.id);
  const lineParts = ids.length
    ? await Promise.all(Array.from({ length: Math.ceil(ids.length / 300) }, (_, index) => ids.slice(index * 300, (index + 1) * 300))
      .map(batchIds => fetchAll<any>(client.from('rental_quote_items')
        .select('quote_id,description,quantity,unit_price,subtotal')
        .eq('company_id', companyId).in('quote_id', batchIds).order('quote_id').order('product_id'))))
    : [];
  const grouped: Record<string, any[]> = {};
  for (const line of lineParts.flat()) (grouped[line.quote_id] ??= []).push(line);
  setModuleData('quotes', 'customers', scope, quoteCustomers);
  setModuleData('quotes', 'products', scope, quoteProducts);
  setModuleData('quotes', 'quotes', scope, quoteRows);
  setModuleData('quotes', 'quoteLines', scope, grouped);
  setModuleData('quotes', 'names', scope, Object.fromEntries(quoteCustomers.map((x: any) => [x.id, x.name])));
}

async function preloadFinance(client: NonNullable<typeof supabase>, companyId: string, scope: string, role: Role): Promise<void> {
  if (role !== 'admin') return;
  // Keep the warm cache consistent with the full Finance screen. Partial cache
  // results can otherwise briefly replace complete totals/history after navigation.
  const [txRows, paymentRows] = await Promise.all([
    fetchAll<any>(client.from('financial_transactions')
      .select('id,transaction_type,category,description,amount,due_date,paid_at,status,rental_id')
      .eq('company_id', companyId).order('due_date', { ascending: false }).order('id', { ascending: false })),
    fetchAll<any>(client.from('payments')
      .select('id,transaction_id,rental_id,amount,paid_at,payment_method,notes,reversed_at,reversal_reason')
      .eq('company_id', companyId).order('paid_at', { ascending: false }).order('id', { ascending: false })),
  ]);
  const rentalIds = [...new Set([...txRows.map((x: any) => x.rental_id), ...paymentRows.map((x: any) => x.rental_id)].filter(Boolean))] as string[];
  const rentalRows: any[] = [];
  for (let offset = 0; offset < rentalIds.length; offset += 300) {
    const batch = await client.from('rentals').select('id,rental_number,customer_id')
      .eq('company_id', companyId).in('id', rentalIds.slice(offset, offset + 300));
    if (batch.error) throw batch.error;
    rentalRows.push(...(batch.data ?? []));
  }
  const customerIds = [...new Set(rentalRows.map((x: any) => x.customer_id).filter(Boolean))] as string[];
  const customerRows: any[] = [];
  for (let offset = 0; offset < customerIds.length; offset += 300) {
    const batch = await client.from('customers').select('id,name')
      .eq('company_id', companyId).in('id', customerIds.slice(offset, offset + 300));
    if (batch.error) throw batch.error;
    customerRows.push(...(batch.data ?? []));
  }
  const names = Object.fromEntries(customerRows.map((x: any) => [x.id, x.name]));
  const rentalInfo = Object.fromEntries(rentalRows.map((x: any) => [
    x.id, { rentalNumber: x.rental_number, customerName: names[x.customer_id] ?? 'Cliente não identificado' },
  ]));
  setModuleData('finance', 'transactions', scope, txRows);
  setModuleData('finance', 'payments', scope, paymentRows);
  setModuleData('finance', 'rentalInfo', scope, rentalInfo);
}

async function preloadContracts(client: NonNullable<typeof supabase>, companyId: string, scope: string): Promise<void> {
  const [contractRentals, contractCustomers, contracts, products] = await Promise.all([
    fetchAll<any>(client.from('rentals')
      .select('id,rental_number,customer_id,start_date,end_date,start_time,end_time,status,delivery_method,delivery_address,total_amount,discount,delivery_fee')
      .eq('company_id', companyId).neq('status', 'cancelled')
      .order('start_date', { ascending: false }).order('id', { ascending: false }).limit(300)),
    fetchAll<any>(client.from('customers').select('id,name,phone,email,address,cpf,rg,zip,neighborhood,city_state')
      .eq('company_id', companyId).order('id')),
    fetchAll<any>(client.from('rental_contracts')
      .select('id,contract_number,rental_id,status,created_at,contract_snapshot,token_expires_at,signed_at,signer_name,signer_document,signature_svg')
      .eq('company_id', companyId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(300)),
    fetchAll<any>(client.from('products').select('id,name').eq('company_id', companyId).order('id')),
  ]);
  const ids = contractRentals.map((r: any) => r.id);
  const itemParts = ids.length
    ? await Promise.all(Array.from({ length: Math.ceil(ids.length / 300) }, (_, index) => ids.slice(index * 300, (index + 1) * 300))
      .map(batchIds => fetchAll<any>(client.from('rental_items')
        .select('rental_id,product_id,quantity,unit_price,subtotal')
        .eq('company_id', companyId).in('rental_id', batchIds).order('rental_id').order('product_id'))))
    : [];
  const productNames = new Map(products.map((x: any) => [x.id, x.name]));
  const grouped: Record<string, any[]> = {};
  for (const item of itemParts.flat()) (grouped[item.rental_id] ??= []).push({
    ...item, name: productNames.get(item.product_id) ?? 'Item removido',
  });
  setModuleData('contracts', 'rentals', scope, contractRentals);
  setModuleData('contracts', 'customers', scope, Object.fromEntries(contractCustomers.map((x: any) => [x.id, x])));
  setModuleData('contracts', 'contracts', scope, contracts);
  setModuleData('contracts', 'itemsByRental', scope, grouped);
}

async function preloadReports(client: NonNullable<typeof supabase>, companyId: string, scope: string, role: Role): Promise<void> {
if (role === 'admin') {
    const reportResults = await Promise.all([
      fetchAll<any>(client.from('financial_transactions').select('id,transaction_type,amount,status,due_date,paid_at,category').eq('company_id', companyId).order('id', { ascending: true }).neq('status', 'cancelled')),
      fetchAll<any>(client.from('payments').select('transaction_id,amount,paid_at,reversed_at').eq('company_id', companyId).order('id', { ascending: true })),
      fetchAll<any>(client.from('rentals').select('id,rental_number,start_date,end_date,status,total_amount').eq('company_id', companyId).order('id', { ascending: true }).neq('status', 'cancelled')),
      fetchAll<any>(client.from('products').select('id,name').eq('company_id', companyId).order('id', { ascending: true })),
      fetchAll<any>(client.from('rental_items').select('rental_id,product_id,quantity,subtotal').eq('company_id', companyId).order('id', { ascending: true })),
    ]);
    setModuleData('reports', 'transactions', scope, reportResults[0]);
    setModuleData('reports', 'payments', scope, reportResults[1]);
    setModuleData('reports', 'rentals', scope, reportResults[2]);
    setModuleData('reports', 'products', scope, reportResults[3]);
    setModuleData('reports', 'items', scope, reportResults[4]);
  }
}


async function preloadTeam(client: NonNullable<typeof supabase>, userId: string, companyId: string, scope: string): Promise<void> {
  const memberships = await fetchAll<any>(client.from('company_members')
    .select('company_id,role').eq('user_id', userId).order('company_id'));
  const companyIds = memberships.map((item: any) => item.company_id);
  if (!companyIds.length) {
    setModuleData('team', 'companies', scope, []);
    setModuleData('team', 'members', scope, []);
    return;
  }
  const [companies, members] = await Promise.all([
    fetchAll<any>(client.from('companies').select('id,name').in('id', companyIds).order('name').order('id')),
    fetchAll<any>(client.from('company_members').select('id,user_id,role,created_at')
      .eq('company_id', companyId).order('created_at').order('id')),
  ]);
  const memberIds = [...new Set(members.map((item: any) => item.user_id).filter(Boolean))] as string[];
  const profileParts = await Promise.all(
    Array.from({ length: Math.ceil(memberIds.length / 300) }, (_, index) => memberIds.slice(index * 300, (index + 1) * 300))
      .map(ids => fetchAll<any>(client.from('profiles').select('id,full_name,phone').in('id', ids).order('id'))),
  );
  const profileById = new Map(profileParts.flat().map((profile: any) => [profile.id, profile]));
  const companyRows = companies.map((company: any) => ({
    id: company.id,
    name: company.name,
    role: memberships.find((item: any) => item.company_id === company.id)?.role as Role,
  }));
  const memberRows = members.map((member: any) => {
    const profile = profileById.get(member.user_id);
    return {
      ...member,
      role: member.role as Role,
      name: profile?.full_name || 'Usuário sem nome',
      phone: profile?.phone ?? null,
    };
  });
  setModuleData('team', 'companies', scope, companyRows);
  setModuleData('team', 'members', scope, memberRows);
}

async function preloadLeadFesta(client: NonNullable<typeof supabase>, companyId: string, scope: string, role: Role): Promise<void> {
  if (role !== 'admin') return;
  const { data: available, error: accessError } = await client.rpc('leadfesta_is_available', { p_company_id: companyId });
  if (accessError || available !== true) return;
  const [stages, leads] = await Promise.all([
    fetchAll<any>(client.from('lead_pipeline_stages').select('id,company_id,name,color,position,is_won,is_lost')
      .eq('company_id', companyId).order('position').order('id')),
    fetchAll<any>(client.from('leads').select('id,company_id,stage_id,name,phone,email,contact_company,source,estimated_value,expected_close_date,next_contact_at,notes,converted_customer_id,created_at,updated_at')
      .eq('company_id', companyId).order('updated_at', { ascending: false }).order('id', { ascending: false })),
  ]);
  setModuleData('leads', 'stages', scope, stages);
  setModuleData('leads', 'records', scope, leads);
}

export async function preloadCompanyModules(userId: string, companyId: string, role: Role): Promise<void> {
  if (!supabase || !userId || !companyId) return;
  const client = supabase;
  const scope = `${userId}:${companyId}`;

  const tasks = [
    preloadCoreData(client, companyId, scope),
    preloadRentals(client, companyId, scope),
    preloadCalendar(client, companyId, scope),
    preloadQuotes(client, companyId, scope),
    ...(role === 'admin' ? [
      preloadFinance(client, companyId, scope, role),
      preloadReports(client, companyId, scope, role),
    ] : []),
    preloadContracts(client, companyId, scope),
    ...(role === 'admin' ? [
      preloadTeam(client, userId, companyId, scope),
      preloadLeadFesta(client, companyId, scope, role),
    ] : []),
  ];

  // allSettled lets successful modules become usable even when another module
  // is unavailable or temporarily fails; destination pages retain their own
  // authenticated fallback requests.
  await Promise.allSettled(tasks);
}
