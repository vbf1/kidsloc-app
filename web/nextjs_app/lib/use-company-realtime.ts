'use client';

import { useEffect, useRef } from 'react';

type RealtimeDetail = { companyId?: string; table?: string };

export function isCompanyRealtimeEventFor(
  companyId: string,
  eventType: string,
  next: Record<string, unknown> | null | undefined,
  previous: Record<string, unknown> | null | undefined,
) {
  const changedCompany = next?.company_id ?? previous?.company_id;
  // Supabase does not apply RLS to DELETE payloads; with RLS enabled, the old
  // record contains only primary keys. Invalidate this company's cached view
  // for such deletes; the subsequent SELECT remains protected by RLS.
  if (eventType === 'DELETE') return !changedCompany || changedCompany === companyId;
  return changedCompany === companyId;
}

export function useCompanyRealtimeRefresh(
  companyId: string | null | undefined,
  tables: readonly string[],
  refresh: () => void,
) {
  const refreshRef = useRef(refresh);
  const tableKey = tables.join('|');

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!companyId) return;
    const acceptedTables = new Set(tableKey.split('|'));
    let refreshTimer: ReturnType<typeof window.setTimeout> | undefined;
    const handleChange = (event: Event) => {
      const detail = (event as CustomEvent<RealtimeDetail>).detail;
      if (detail?.companyId === companyId && detail.table && acceptedTables.has(detail.table)) {
        if (refreshTimer) window.clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(() => refreshRef.current(), 120);
      }
    };
    window.addEventListener('kidsloc:company-data-changed', handleChange);
    return () => {
      window.removeEventListener('kidsloc:company-data-changed', handleChange);
      if (refreshTimer) window.clearTimeout(refreshTimer);
    };
  }, [companyId, tableKey]);
}
