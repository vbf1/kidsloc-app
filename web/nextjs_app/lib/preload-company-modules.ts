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
 * The signed-in client keeps RLS enforcement intact; cache keys remain isolated
 * by user + company. Calendar reuses shared lookups when available and falls
 * back to its own minimal queries if the shared preload fails.
 */
async function preloadCoreData(client: NonNullable<typeof supabase>, companyId: string, scope: string): Promise<{ customers: any[]; products: any[] }> {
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
  return { customers, products };
}

async function preloadCalendar(
  client: NonNullable<typeof supabase>,
  companyId: string,
  scope: string,
  coreDataPromise: Promise<{ customers: any[]; products: any[] }>,
  calendarRentalsPromise: Promise<any[]>,
): Promise<void> {
  const now = new Date();
  const firstDay = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), '01'].join('-');
  const lastDate = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const lastDay = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(lastDate).padStart(2, '0')].join('-');
  const calendarRentals = await calendarRentalsPromise;
  let calendarCustomers: any[];
  let calendarProducts: any[];
  try {
    const coreData = await coreDataPromise;
    calendarCustomers = coreData.customers.map((customer: any) => ({ id: customer.id, name: customer.name }));
    calendarProducts = coreData.products
      .filter((product: any) => product.active === true && ['toy', 'machine'].includes(product.item_type))
      .map((product: any) => ({ id: product.id, name: product.name, total_quantity: product.total_quantity }));
  } catch {
    // Preserve calendar warm-up if the broader shared lookup preload fails.
    [calendarCustomers, calendarProducts] = await Promise.all([
      fetchAll<any>(client.from('customers').select('id,name').eq('company_id', companyId).order('id')),
      fetchAll<any>(client.from('products').select('id,name,total_quantity').eq('company_id', companyId).eq('active', true).in('item_type', ['toy', 'machine']).order('name').order('id')),
    ]);
  }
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

/**
 * Keep startup requests intentionally small. The dashboard loads its own
 * summary, while the two shared lookup datasets and current-month calendar
 * are warmed in the background. Historical and module-specific datasets are
 * fetched by each screen only when the user opens it, avoiding duplicate
 * full-table scans and competition with the first screen on mobile networks.
 */
export async function preloadCompanyModules(userId: string, companyId: string, _role: Role): Promise<void> {
  if (!supabase || !userId || !companyId) return;
  const client = supabase;
  const scope = `${userId}:${companyId}`;

  // Start the shared lookups and current-month rentals together. Calendar reuses
  // the customer/product results instead of scanning those same tables twice.
  const coreDataPromise = preloadCoreData(client, companyId, scope);
  const now = new Date();
  const firstDay = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), '01'].join('-');
  const lastDate = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const lastDay = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(lastDate).padStart(2, '0')].join('-');
  const calendarRentalsPromise = fetchAll<any>(client.from('rentals')
    .select('id,rental_number,customer_id,start_date,end_date,start_time,end_time,status,total_amount')
    .eq('company_id', companyId).neq('status', 'cancelled')
    .lte('start_date', lastDay).gte('end_date', firstDay).order('start_date').order('id'));
  await Promise.allSettled([
    coreDataPromise,
    preloadCalendar(client, companyId, scope, coreDataPromise, calendarRentalsPromise),
  ]);
}
