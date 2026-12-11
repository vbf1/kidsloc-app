'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { supabase } from '../lib/supabase';

type CompanyRole = 'platform_owner' | 'admin' | 'staff';
type AppNavigationProps = { basePath: string; role?: CompanyRole; companyId?: string };
type NavItem = {
  label: string;
  shortLabel: string;
  href: string;
  active: boolean;
  icon: 'home' | 'users' | 'toy' | 'calendar' | 'team' | 'funnel' | 'map-pin' | 'chart' | 'settings' | 'wrench' | 'crown' | 'message-square' | 'bell';
};

function NavIcon({ name }: { name: NavItem['icon'] }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px] shrink-0" {...common}>
      {name === 'bell' && <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9Z"/><path d="M10 21h4"/></>}{name === 'wrench' && <><path d="m14.7 6.3 3 3M4 20l7.5-7.5M14 4a5 5 0 0 0 6 6l-4 4-6-6 4-4Z"/><path d="m13 11 6 6-2 2-6-6"/></>}{name === 'crown' && <><path d="m2 7 5 4 5-7 5 7 5-4-2 13H4L2 7Z"/><path d="M4 20h16"/></>}{name === 'message-square' && <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-4.4A2.5 2.5 0 0 1 4 13.5z"/><path d="M8 8h8M8 11.5h5"/></>}{name === 'home' && <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>}
      {name === 'users' && <><circle cx="9" cy="8" r="3" /><path d="M3.5 20v-1.5A5.5 5.5 0 0 1 9 13h1" /><path d="M16 11a3 3 0 1 0-2.5-4.7M14 14a5 5 0 0 1 6.5 4.8V20h-5" /></>}
      {name === 'toy' && <><path d="M5 9.5 12 5l7 4.5v9a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5z" /><path d="M9 20v-6h6v6M8 9h.01M16 9h.01" /></>}
      {name === 'calendar' && <><rect x="3.5" y="5" width="17" height="16" rx="2" /><path d="M7.5 3v4M16.5 3v4M3.5 10h17M8 14h3M8 17h3" /></>}
      {name === 'team' && <><circle cx="9" cy="8" r="3" /><path d="M3.5 20v-1.5A5.5 5.5 0 0 1 9 13h.5M16 13v7M12.5 16.5h7" /><path d="M16 10a2.5 2.5 0 1 0-1.5-4.5" /></>}
      {name === 'funnel' && <><path d="M3 4h18l-7 8v6l-4 2v-8L3 4z" /><path d="M7 7h10" /></>}
      {name === 'map-pin' && <><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>}{name === 'chart' && <><path d="M4 19V5M4 19h17"/><path d="m7 15 4-4 3 2 6-7"/></>}{name === 'settings' && <><circle cx="12" cy="12" r="3"/><path d="m19.4 15 .1.1a1.7 1.7 0 0 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 0 1-3.4 0v-.2a1.7 1.7 0 0 0-2.9-1.2l-.1.1a1.7 1.7 0 0 1-2.4-2.4l.1-.1a1.7 1.7 0 0 0-1.2-2.9H4a1.7 1.7 0 0 1 0-3.4h.2a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a1.7 1.7 0 0 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V2a1.7 1.7 0 0 1 3.4 0v.2a1.7 1.7 0 0 0 2.9 1.2l.1-.1a1.7 1.7 0 0 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a1.7 1.7 0 0 1 0 3.4h-.2a1.7 1.7 0 0 0-1.2 2.9Z"/></>}
    </svg>
  );
}

function MoreIcon({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      {open ? <path d="m6 6 12 12M18 6 6 18" /> : <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>}
    </svg>
  );
}

function toNextHref(href: string, basePath: string): string {
  return basePath && href.startsWith(basePath)
    ? href.slice(basePath.length) || '/'
    : href;
}

export function AppNavigation({ basePath, role, companyId }: AppNavigationProps) {
  const pathname = usePathname() ?? '';
  const [leadFestaEnabled, setLeadFestaEnabled] = useState(false);
  const [premiumStatus, setPremiumStatus] = useState<{ companyId: string; active: boolean | null } | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    const client = supabase;
    if (!companyId || (role !== 'admin' && role !== 'staff') || !client) {
      return;
    }
    let active = true;
    const refreshPremiumStatus = async () => {
      const { data, error } = await client.rpc('get_company_subscription_status', { p_company_id: companyId });
      if (!active) return;
      const row = Array.isArray(data) ? data[0] : data;
      const confirmed = !error && typeof row?.premium_access === 'boolean';
      setPremiumStatus({ companyId, active: confirmed ? row.premium_access : null });
    };
    void refreshPremiumStatus();
    const refreshOnFocus = () => { if (document.visibilityState === 'visible') void refreshPremiumStatus(); };
    window.addEventListener('focus', refreshOnFocus);
    document.addEventListener('visibilitychange', refreshOnFocus);
    return () => {
      active = false;
      window.removeEventListener('focus', refreshOnFocus);
      document.removeEventListener('visibilitychange', refreshOnFocus);
    };
  }, [companyId, role]);

  useEffect(() => {
    let active = true;
    if (companyId && (role === 'platform_owner' || role === 'admin') && supabase) {
      void supabase.rpc('leadfesta_is_available', { p_company_id: companyId }).then(({ data, error }) => {
        if (active) setLeadFestaEnabled(!error && data === true);
      });
    }
    return () => { active = false; };
  }, [companyId, role]);

  useEffect(() => {
    if (!moreOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMoreOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [moreOpen]);

  const supportWhatsAppUrl = 'https://wa.me/5531999857343?text=' + encodeURIComponent('Olá! Preciso de suporte com o KidsLoc. Poderiam me ajudar?');

  const premiumStatusForCompany = premiumStatus && premiumStatus.companyId === companyId ? premiumStatus.active : null;
  const premiumActive = premiumStatusForCompany === true;
  const premiumInactiveConfirmed = premiumStatusForCompany === false;

  const isCustomers = pathname.endsWith('/app/customers') || pathname.endsWith('/app/customers/');
  const isProducts = pathname.endsWith('/app/products') || pathname.endsWith('/app/products/');
  const isRentals = pathname.endsWith('/app/rentals') || pathname.endsWith('/app/rentals/');
  const isQuotes = pathname.endsWith('/app/quotes') || pathname.endsWith('/app/quotes/');
  const isFinance = pathname.endsWith('/app/finance') || pathname.endsWith('/app/finance/');
  const isContracts = pathname.endsWith('/app/contracts') || pathname.endsWith('/app/contracts/');
  const isNotifications = pathname.endsWith('/app/notifications') || pathname.endsWith('/app/notifications/');
  const isCalendar = pathname.endsWith('/app/calendar') || pathname.endsWith('/app/calendar/');
  const isTeam = pathname.endsWith('/equipe') || pathname.endsWith('/equipe/');
  const isSettings = pathname.endsWith('/app/settings') || pathname.endsWith('/app/settings/');
  const isCommunications = pathname.endsWith('/app/communications') || pathname.endsWith('/app/communications/');
  const isMaintenance = pathname.endsWith('/app/maintenance') || pathname.endsWith('/app/maintenance/');
  const isLogistics = pathname.endsWith('/app/logistics') || pathname.endsWith('/app/logistics/');
  const isFollowups = pathname.endsWith('/app/followups') || pathname.endsWith('/app/followups/');
  const isInsights = pathname.endsWith('/app/insights') || pathname.endsWith('/app/insights/');
  const isMessageSchedules = pathname.endsWith('/app/message-schedules') || pathname.endsWith('/app/message-schedules/');
  const isTeamTasks = pathname.endsWith('/app/team-tasks') || pathname.endsWith('/app/team-tasks/');
  const isPlans = pathname.endsWith('/app/plans') || pathname.endsWith('/app/plans/');
  const isLeadFesta = (pathname.endsWith('/app/leads') || pathname.endsWith('/app/leads/')) && !pathname.includes('/prospeccao');
  const isProspecting = pathname.includes('/app/leads/prospeccao');
  const isDashboard = !isCustomers && !isProducts && !isRentals && !isQuotes && !isFinance && !isContracts && !isNotifications && !isCalendar && !isTeam && !isLeadFesta && !isProspecting && !isSettings && !isMaintenance && !isLogistics && !isFollowups && !isInsights && !isMessageSchedules && !isTeamTasks && !isPlans && !isCommunications;

  const companyItems: NavItem[] = role === 'platform_owner'
    ? [{ label: 'Administração', shortLabel: 'Admin', href: basePath + '/app/admin/', active: pathname.includes('/app/admin'), icon: 'home' }]
    : [
      { label: 'Visão geral', shortLabel: 'Início', href: basePath + '/app/', active: isDashboard, icon: 'home' },
      { label: 'Locações e agenda', shortLabel: 'Agenda', href: basePath + '/app/rentals/', active: isRentals || isCalendar, icon: 'calendar' },
      { label: 'Clientes', shortLabel: 'Clientes', href: basePath + '/app/customers/', active: isCustomers, icon: 'users' },
      { label: 'Comunicação com clientes', shortLabel: 'Comunicação', href: basePath + '/app/communications/', active: isCommunications || isMessageSchedules || isFollowups, icon: 'message-square' },
      { label: 'Brinquedos e serviços', shortLabel: 'Brinquedos', href: basePath + '/app/products/', active: isProducts, icon: 'toy' },
      { label: 'Manutenção', shortLabel: 'Manutenção', href: basePath + '/app/maintenance/', active: isMaintenance, icon: 'wrench' },
      { label: 'Orçamentos', shortLabel: 'Orçamentos', href: basePath + '/app/quotes/', active: isQuotes, icon: 'toy' },
      ...(role === 'admin' ? [{ label: 'Financeiro e relatórios', shortLabel: 'Financeiro', href: basePath + '/app/finance/', active: isFinance || pathname.endsWith('/app/reports') || pathname.endsWith('/app/reports/'), icon: 'chart' as const }] : []),
      { label: 'Contratos', shortLabel: 'Contratos', href: basePath + '/app/contracts/', active: isContracts, icon: 'toy' },
      { label: 'Notificações', shortLabel: 'Avisos', href: basePath + '/app/notifications/', active: isNotifications, icon: 'bell' },
      ...(premiumActive ? [
        { label: 'Logística e rotas', shortLabel: 'Rotas', href: basePath + '/app/logistics/', active: isLogistics, icon: 'map-pin' as const },
        ...(role === 'admin' ? [{ label: 'Inteligência gerencial', shortLabel: 'Insights', href: basePath + '/app/insights/', active: isInsights, icon: 'chart' as const }] : []),
        { label: 'Tarefas da equipe', shortLabel: 'Tarefas', href: basePath + '/app/team-tasks/', active: isTeamTasks, icon: 'team' as const },
      ] : []),
    ];
  const items: NavItem[] = [
    ...companyItems,
    ...(leadFestaEnabled ? [
      { label: 'LeadFesta', shortLabel: 'Leads', href: basePath + '/app/leads/', active: isLeadFesta || isProspecting, icon: 'funnel' as const },
    ] : []),
    ...(role === 'admin' ? [
      { label: 'Gerenciar equipe', shortLabel: 'Equipe', href: basePath + '/equipe/', active: isTeam, icon: 'team' as const },
      ...(role === 'admin' && premiumInactiveConfirmed ? [{ label: 'Plano Premium', shortLabel: 'Premium', href: basePath + '/app/plans/', active: isPlans, icon: 'crown' as const }] : []),
    ] : []),
    ...(role !== 'platform_owner' ? [{ label: 'Configurações', shortLabel: 'Config.', href: basePath + '/app/settings/', active: isSettings, icon: 'settings' as const }] : []),
  ];

  const primaryItems = items.slice(0, 3);
  const moreItems = items.slice(3);
  const moreIsActive = moreItems.some((item) => item.active);

  return (
    <nav aria-label="Navegação principal">
      <div className="hidden lg:block">
        <p className="mb-3 px-3 text-[11px] font-bold uppercase tracking-[0.16em] text-gray-400">Menu principal</p>
        <div className="space-y-1.5">
          {items.map((item) => <Link key={item.href} href={toNextHref(item.href, basePath)} onClick={(event) => { if (item.active) event.preventDefault(); }} aria-current={item.active ? 'page' : undefined}
            className={item.active
              ? 'relative flex items-center gap-3 rounded-2xl bg-[#8054d8] px-4 py-3.5 text-sm font-semibold text-white shadow-md shadow-purple-200/60'
              : 'flex items-center gap-3 rounded-2xl px-4 py-3.5 text-sm font-medium text-gray-600 transition hover:bg-white hover:text-[#6840bd]'}>
            <NavIcon name={item.icon} />{item.label}
            {item.active && <span className="ml-auto size-2 rounded-full bg-[#ffd34e]" />}
          </Link>)}
          {premiumActive && <div className="mt-2 flex items-center gap-2 px-3 py-2 text-xs font-medium text-emerald-700" role="status"><span className="size-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" /><span>Plano Premium</span><span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">Ativo</span></div>}
        </div>
        <a href={supportWhatsAppUrl} target="_blank" rel="noopener noreferrer" className="mt-4 flex items-center gap-3 rounded-2xl border border-green-100 bg-green-50 px-4 py-3 text-sm font-semibold text-green-800 transition hover:bg-green-100 focus:outline-none focus:ring-4 focus:ring-green-100">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#25D366] text-white"><svg viewBox="0 0 24 24" className="size-5 fill-current" aria-hidden="true"><path d="M20.52 3.48A11.86 11.86 0 0 0 12.08 0C5.5 0 .15 5.35.15 11.93c0 2.1.55 4.15 1.6 5.96L.05 24l6.27-1.64a11.9 11.9 0 0 0 5.75 1.47h.01c6.58 0 11.93-5.35 11.93-11.93 0-3.19-1.24-6.19-3.49-8.42ZM12.08 21.8h-.01a9.88 9.88 0 0 1-5.03-1.37l-.36-.21-3.72.97.99-3.63-.24-.37a9.87 9.87 0 0 1-1.52-5.26c0-5.46 4.44-9.9 9.9-9.9a9.83 9.83 0 0 1 7 2.9 9.83 9.83 0 0 1 2.9 7c0 5.46-4.45 9.9-9.91 9.9Zm5.43-7.42c-.3-.15-1.77-.87-2.04-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.47-.89-.79-1.49-1.77-1.67-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.49s1.07 2.89 1.22 3.09c.17.2 2.1 3.2 5.08 4.49.71.31 1.27.5 1.7.64.71.23 1.36.2 1.87.12.57-.08 1.77-.72 2.02-1.42.25-.7.25-1.3.17-1.42-.07-.13-.27-.2-.57-.35Z"/></svg></span>
          <span><span className="block">Precisa de ajuda?</span><span className="mt-0.5 block text-xs font-medium text-green-700">Falar com o suporte</span></span>
        </a>
      </div>

      <div className="lg:hidden">
        {moreOpen && <>
          <button type="button" aria-label="Fechar menu Mais" onClick={() => setMoreOpen(false)}
            className="fixed inset-0 z-40 bg-slate-950/20" />
          <section id="mobile-more-menu" aria-label="Mais opções de navegação" className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[60] mx-auto flex max-h-[86vh] max-w-md flex-col overflow-hidden rounded-2xl border border-purple-100 bg-white p-2 shadow-[0_12px_40px_rgba(37,20,70,0.18)]">
            <div className="px-3 pb-2 pt-2">
              <p className="text-sm font-bold text-gray-900">Mais opções</p>
              <p className="mt-0.5 text-xs text-gray-500">Acesse os outros módulos do KidsLoc</p>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1">
              {([
                { title: 'Operação', items: moreItems.filter((item) => ['Brinquedos e serviços', 'Manutenção', 'Logística e rotas'].includes(item.label)) },
                { title: 'Comercial', items: moreItems.filter((item) => ['Orçamentos', 'Contratos', 'Comunicação com clientes', 'LeadFesta'].includes(item.label)) },
                { title: 'Gestão', items: moreItems.filter((item) => !['Brinquedos e serviços', 'Manutenção', 'Logística e rotas', 'Orçamentos', 'Contratos', 'Comunicação com clientes', 'LeadFesta'].includes(item.label)) },
              ]).filter((section) => section.items.length > 0).map((section) => (
                <section key={section.title} className="mb-3">
                  <h3 className="px-2 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400">{section.title}</h3>
                  <div className="grid grid-cols-2 gap-1">
                    {section.items.map((item) => <Link key={item.href} href={toNextHref(item.href, basePath)} onClick={(event) => { setMoreOpen(false); if (item.active) event.preventDefault(); }} aria-current={item.active ? 'page' : undefined}
                      className={item.active
                        ? 'flex min-h-12 items-center gap-2 rounded-xl bg-purple-50 px-2.5 py-2 text-[13px] font-semibold text-[#6840bd]'
                        : 'flex min-h-12 items-center gap-2 rounded-xl px-2.5 py-2 text-[13px] font-medium text-gray-700 transition hover:bg-gray-50 active:bg-purple-50'}>
                      <span className={item.active ? 'grid size-8 shrink-0 place-items-center rounded-lg bg-white text-[#6840bd]' : 'grid size-8 shrink-0 place-items-center rounded-lg bg-gray-100 text-gray-600'}>
                        <NavIcon name={item.icon} />
                      </span>
                      <span className="leading-tight">{item.label}</span>
                    </Link>)}
                  </div>
                </section>
              ))}
            </div>
            {premiumActive && <div className="flex shrink-0 items-center justify-center gap-2 px-2 py-2 text-xs font-medium text-emerald-700" role="status"><span className="size-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" /><span>Plano Premium</span><span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">Ativo</span></div>}
            <a href={supportWhatsAppUrl} target="_blank" rel="noopener noreferrer" className="mt-2 flex min-h-12 items-center gap-3 rounded-xl border border-green-100 bg-green-50 px-3 py-2.5 text-sm font-semibold text-green-800">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#25D366] text-white"><svg viewBox="0 0 24 24" className="size-5 fill-current" aria-hidden="true"><path d="M20.52 3.48A11.86 11.86 0 0 0 12.08 0C5.5 0 .15 5.35.15 11.93c0 2.1.55 4.15 1.6 5.96L.05 24l6.27-1.64a11.9 11.9 0 0 0 5.75 1.47h.01c6.58 0 11.93-5.35 11.93-11.93 0-3.19-1.24-6.19-3.49-8.42ZM12.08 21.8h-.01a9.88 9.88 0 0 1-5.03-1.37l-.36-.21-3.72.97.99-3.63-.24-.37a9.87 9.87 0 0 1-1.52-5.26c0-5.46 4.44-9.9 9.9-9.9a9.83 9.83 0 0 1 7 2.9 9.83 9.83 0 0 1 2.9 7c0 5.46-4.45 9.9-9.91 9.9Zm5.43-7.42c-.3-.15-1.77-.87-2.04-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.47-.89-.79-1.49-1.77-1.67-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.49s1.07 2.89 1.22 3.09c.17.2 2.1 3.2 5.08 4.49.71.31 1.27.5 1.7.64.71.23 1.36.2 1.87.12.57-.08 1.77-.72 2.02-1.42.25-.7.25-1.3.17-1.42-.07-.13-.27-.2-.57-.35Z"/></svg></span>
              <span>Falar com o suporte</span>
            </a>
          </section>
        </>}

        <div className="fixed inset-x-0 bottom-0 z-50 border-t border-gray-200/80 bg-white/95 px-3 pt-1 shadow-[0_-4px_20px_rgba(15,23,42,0.06)] backdrop-blur-xl"
          style={{ paddingBottom: 'max(0.3rem, env(safe-area-inset-bottom))' }}>
          <div className="mx-auto grid max-w-md grid-cols-4 gap-1">
            {primaryItems.map((item) => <Link key={item.href} href={toNextHref(item.href, basePath)} onClick={(event) => { setMoreOpen(false); if (item.active) event.preventDefault(); }} aria-current={item.active ? 'page' : undefined}
              className={item.active
                ? 'relative flex h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold text-[#6840bd]'
                : 'relative flex h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium text-gray-500 transition active:bg-gray-50'}>
              <NavIcon name={item.icon} />
              <span className="max-w-full truncate px-1">{item.shortLabel}</span>
              {item.active && <span className="absolute bottom-0 h-0.5 w-7 rounded-full bg-[#8054d8]" />}
            </Link>)}
            <button type="button" onClick={() => setMoreOpen((value) => !value)} aria-expanded={moreOpen}
              aria-controls="mobile-more-menu" aria-label={moreOpen ? 'Fechar mais opções' : 'Abrir mais opções'}
              className={moreOpen || moreIsActive
                ? 'flex h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-semibold text-[#6840bd]'
                : 'flex h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl text-[10px] font-medium text-gray-500 transition active:bg-gray-50'}>
              <MoreIcon open={moreOpen} />
              <span>Mais</span>
              {moreIsActive && <span className="h-0.5 w-7 rounded-full bg-[#8054d8]" />}
            </button>
          </div>
        </div>
      </div>
    </nav>
  );
}
