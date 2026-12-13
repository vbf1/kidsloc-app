'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { supabase } from '../lib/supabase';
import { clearWorkspaceSessionCache } from '../lib/workspace-session-cache';
import { isCompanyRealtimeEventFor } from '../lib/use-company-realtime';
import { clearModuleDataCache } from '../lib/module-data-cache';
import { AppNavigation } from './app-navigation';
import { WebPushControl } from './web-push-control';

type CompanyRole = 'platform_owner' | 'admin' | 'staff';
const logoSrc = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/kidsloc-logo.jpg`;

const REALTIME_TABLES = [
  'company_members', 'customers', 'products', 'product_units', 'rentals',
  'rental_items', 'rental_item_units', 'rental_responsibles', 'rental_events',
  'rental_quotes', 'rental_quote_items', 'rental_contracts',
  'financial_transactions', 'payments', 'leads', 'lead_activities',
  'rental_preparation_items', 'company_preparation_templates', 'company_team_tasks',
  'delivery_runs', 'delivery_run_stops', 'maintenance_attachments',
  'customer_message_templates', 'customer_message_logs',
  'lead_pipeline_stages', 'documents', 'maintenance_records', 'stock_movements',
  'occurrence_reports', 'occurrence_photos', 'team_conversations',
  'team_conversation_members', 'team_messages', 'company_notifications',
] as const;

type AppShellProps = {
  companyName: string;
  email: string;
  role?: CompanyRole;
  companyId?: string;
  basePath: string;
  signingOut: boolean;
  onSignOut: () => void;
  children: ReactNode;
};

export function AppShell({
  companyName,
  email,
  role,
  companyId,
  basePath,
  signingOut,
  onSignOut,
  children,
}: AppShellProps) {
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);

  useEffect(() => {
    if (!companyId || !supabase) return;
    const client = supabase;
    let active = true;
    const refreshCount = async () => {
      const { count, error } = await client.from('company_notifications')
        .select('id', { count: 'exact', head: true })
        .eq('company_id', companyId)
        .is('read_at', null);
      if (active && !error) setUnreadNotificationCount(count ?? 0);
    };
    void refreshCount();
    const channel = client.channel(`notification-badge-${companyId}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'company_notifications',
        filter: `company_id=eq.${companyId}`,
      }, () => { void refreshCount(); })
      .subscribe();
    return () => {
      active = false;
      void client.removeChannel(channel);
    };
  }, [companyId]);

  useEffect(() => {
    const applyScale = (choice: string | null) => {
      const scale = choice === 'small' || choice === 'large' ? choice : 'medium';
      document.documentElement.dataset.uiScale = scale;
    };
    applyScale(window.localStorage.getItem('kidsloc-ui-scale'));
    const onScaleChange = (event: Event) => applyScale((event as CustomEvent<string>).detail);
    window.addEventListener('kidsloc:ui-scale-change', onScaleChange);
    return () => window.removeEventListener('kidsloc:ui-scale-change', onScaleChange);
  }, []);

  useEffect(() => {
    const apply = (choice: string | null) => {
      if (choice === 'dark' || choice === 'light') document.documentElement.dataset.theme = choice;
      else delete document.documentElement.dataset.theme;
    };
    apply(window.localStorage.getItem('kidsloc-theme'));
    const onThemeChange = (event: Event) => {
      const choice = (event as CustomEvent<string>).detail;
      apply(choice);
    };
    window.addEventListener('kidsloc:theme-change', onThemeChange);
    return () => window.removeEventListener('kidsloc:theme-change', onThemeChange);
  }, []);

  // Dentro do APK, compartilha somente o token de acesso da sessão ativa
  // com a ponte nativa para registrar FCM. Não compartilha refresh tokens.
  useEffect(() => {
    if (!companyId || !supabase) return;
    const bridge = (window as Window & {
      KidsLocNative?: { postMessage: (message: string) => void };
    }).KidsLocNative;
    if (!bridge) return;
    const sendSession = (session: {
      access_token: string;
      user: { id: string };
    } | null) => {
      if (!session?.access_token || !session.user?.id) return;
      bridge.postMessage(JSON.stringify({
        type: 'session',
        companyId,
        userId: session.user.id,
        accessToken: session.access_token,
      }));
    };
    let active = true;
    void supabase.auth.getSession().then(({ data, error }) => {
      if (active && !error) sendSession(data.session);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) sendSession(session);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [companyId]);

  useEffect(() => {
    if (!companyId || !supabase) return;
    const client = supabase;
    const pendingTables = new Set<string>();
    let refreshTimer: ReturnType<typeof setTimeout> | undefined;
    const channel = client.channel(`kidsloc-company-${companyId}-realtime`);
    for (const table of REALTIME_TABLES) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => {
        const next = payload.new as Record<string, unknown>;
        const previous = payload.old as Record<string, unknown>;
        if (!isCompanyRealtimeEventFor(companyId, payload.eventType, next, previous)) return;
        pendingTables.add(table);
        if (refreshTimer) clearTimeout(refreshTimer);
        refreshTimer = setTimeout(() => {
          for (const changedTable of pendingTables) {
            window.dispatchEvent(new CustomEvent('kidsloc:company-data-changed', {
              detail: { companyId, table: changedTable },
            }));
          }
          pendingTables.clear();
        }, 180);
      });
    }
    channel.subscribe();
    return () => {
      if (refreshTimer) clearTimeout(refreshTimer);
      void client.removeChannel(channel);
    };
  }, [companyId]);

  return (
    <div className="app-shell-root min-h-screen bg-[#f8f7fc] text-gray-900">
      <header className="border-b border-purple-100 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6 sm:py-4 lg:px-8">
          <Link href="/app/" className="flex min-w-0 flex-1 items-center gap-3" aria-label="KidsLoc, página inicial">
            <Image src={logoSrc} alt="KidsLoc App" width={64} height={64} priority className="size-12 shrink-0 rounded-xl object-contain sm:size-14" />
            <span className="min-w-0 truncate text-sm font-semibold leading-tight text-gray-700 sm:text-base" aria-label="Empresa atual">{companyName}</span>
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/app/notifications/"
              aria-label={unreadNotificationCount > 0 ? `Notificações, ${unreadNotificationCount} não lidas` : 'Notificações'}
              className="relative inline-flex size-10 items-center justify-center rounded-xl border border-purple-100 bg-white text-purple-700 transition hover:bg-purple-50 focus:outline-none focus:ring-4 focus:ring-purple-100"
            >
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z" />
                <path d="M10 21h4" />
              </svg>
              {unreadNotificationCount > 0 && <span className="absolute -right-1 -top-1 flex min-w-5 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold leading-5 text-white">{unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}</span>}
            </Link>

            <button type="button" onClick={() => {
                (window as Window & { KidsLocNative?: { postMessage: (message: string) => void } })
                  .KidsLocNative?.postMessage(JSON.stringify({ type: 'logout' }));
                clearWorkspaceSessionCache();
                clearModuleDataCache();
                onSignOut();
              }} disabled={signingOut}
              className="shrink-0 rounded-xl border border-gray-200 px-3 py-2.5 text-sm font-semibold text-gray-700 transition hover:border-purple-200 hover:bg-purple-50 disabled:cursor-not-allowed disabled:opacity-50 sm:px-4">
              {signingOut ? 'Saindo...' : 'Sair'}
            </button>
          </div>
        </div>
      </header>
      <div className="app-shell-layout mx-auto grid max-w-7xl gap-5 px-3 py-5 pb-24 sm:px-6 sm:py-6 lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-6 lg:py-8 lg:pb-8 lg:px-8">
        <aside className="app-shell-sidebar min-w-0 lg:sticky lg:top-6 lg:self-start">
          <div className="mb-4 hidden rounded-2xl border border-purple-100 bg-white p-4 lg:block">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Empresa</p>
            <p className="mt-1 break-words font-bold text-gray-900">{companyName}</p>
            <p className="mt-2 break-all text-xs leading-5 text-gray-500">{email}</p>
          </div>
          <AppNavigation basePath={basePath} role={role} companyId={companyId} />
        </aside>
        <main className="app-shell-main min-w-0">
          {companyId && <WebPushControl companyId={companyId} basePath={basePath} />}
          {children}
        </main>
      </div>
    </div>
  );
}
