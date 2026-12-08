'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '../../../components/app-shell';
import { supabase } from '../../../lib/supabase';
import { getWorkspaceSessionCache, setWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type Role = 'admin' | 'staff';
type Workspace = { email: string; companyName: string; companyId: string; role: Role };
type NotificationRow = {
  id: string;
  event_type: 'contract_viewed' | 'contract_signed' | 'customer_portal_accessed';
  title: string;
  body: string;
  rental_id: string | null;
  contract_id: string | null;
  created_at: string;
  read_at: string | null;
};

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? '';

function formatDate(value: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value));
}

function EventIcon({ type }: { type: NotificationRow['event_type'] }) {
  return (
    <span className={`flex size-11 shrink-0 items-center justify-center rounded-2xl ${
      type === 'contract_signed' ? 'bg-emerald-100 text-emerald-700' :
      type === 'contract_viewed' ? 'bg-blue-100 text-blue-700' : 'bg-purple-100 text-purple-700'
    }`} aria-hidden="true">
      {type === 'contract_signed' ? (
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /><path d="M12 22a10 10 0 1 0-10-10" /></svg>
      ) : type === 'contract_viewed' ? (
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>
      ) : (
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 10a9 9 0 0 1 18 0c0 7 3 7 3 9H0c0-2 3-2 3-9Z" /><path d="M10 22h4" /></svg>
      )}
    </span>
  );
}

export default function NotificationsPage() {
  const router = useRouter();
  const cached = getWorkspaceSessionCache();
  const [workspace, setWorkspace] = useState<Workspace | null>(
    cached && (cached.role === 'admin' || cached.role === 'staff') ? {
      email: cached.email,
      companyName: cached.companyName,
      companyId: cached.companyId,
      role: cached.role,
    } : null,
  );
  const [userId, setUserId] = useState('');
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const unreadCount = notifications.filter((item) => !item.read_at).length;

  const loadNotifications = useCallback(async (companyId: string, currentUserId: string) => {
    if (!supabase) return;
    const { data, error: queryError } = await supabase.from('company_notifications')
      .select('id,event_type,title,body,rental_id,contract_id,created_at,read_at')
      .eq('company_id', companyId)
      .eq('user_id', currentUserId)
      .order('created_at', { ascending: false })
      .limit(100);
    if (queryError) throw queryError;
    setNotifications((data ?? []) as NotificationRow[]);
  }, []);

  useEffect(() => {
    let active = true;
    async function initialize() {
      if (!supabase) {
        setError('Banco de dados não configurado.');
        setLoading(false);
        return;
      }
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) {
        router.replace('/login/');
        return;
      }
      const { data: member, error: memberError } = await supabase.from('company_members')
        .select('company_id,role,companies(name)')
        .eq('user_id', user.id).limit(1).maybeSingle();
      if (memberError || !member) {
        if (active) {
          setError('Não foi possível identificar a empresa vinculada à sua conta.');
          setLoading(false);
        }
        return;
      }
      const company = Array.isArray(member.companies) ? member.companies[0] : member.companies;
      const next: Workspace = {
        email: user.email ?? '',
        companyName: company?.name ?? 'Empresa',
        companyId: member.company_id,
        role: member.role === 'staff' ? 'staff' : 'admin',
      };
      if (!active) return;
      setWorkspace(next);
      setUserId(user.id);
      setWorkspaceSessionCache({
        userId: user.id, email: next.email, companyName: next.companyName,
        companyId: next.companyId, role: next.role,
      });
      try {
        await loadNotifications(next.companyId, user.id);
      } catch {
        if (active) setError('Não foi possível carregar as notificações. Atualize a página para tentar novamente.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void initialize();
    return () => { active = false; };
  }, [loadNotifications, router]);

  useEffect(() => {
    if (!workspace?.companyId || !userId || !supabase) return;
    const client = supabase;
    const channel = client.channel('company-notifications-' + workspace.companyId + '-' + userId)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'company_notifications',
        filter: 'company_id=eq.' + workspace.companyId,
      }, () => { void loadNotifications(workspace.companyId, userId); })
      .subscribe();
    return () => { void client.removeChannel(channel); };
  }, [workspace?.companyId, userId, loadNotifications]);

  async function markRead(item: NotificationRow) {
    if (!supabase || !userId || item.read_at) return;
    const readAt = new Date().toISOString();
    setNotifications((current) => current.map((row) => row.id === item.id ? { ...row, read_at: readAt } : row));
    const { error: updateError } = await supabase.from('company_notifications')
      .update({ read_at: readAt }).eq('id', item.id).eq('user_id', userId);
    if (updateError) {
      setNotifications((current) => current.map((row) => row.id === item.id ? { ...row, read_at: null } : row));
    }
  }

  async function markAllRead() {
    if (!supabase || !workspace || !userId || unreadCount === 0) return;
    const readAt = new Date().toISOString();
    setNotifications((current) => current.map((row) => row.read_at ? row : { ...row, read_at: readAt }));
    const { error: updateError } = await supabase.from('company_notifications')
      .update({ read_at: readAt }).eq('company_id', workspace.companyId)
      .eq('user_id', userId).is('read_at', null);
    if (updateError) {
      await loadNotifications(workspace.companyId, userId);
      setError('Não foi possível marcar todas como lidas.');
    }
  }

  async function signOut() {
    setSigningOut(true);
    await supabase?.auth.signOut();
    router.replace('/login/');
  }

  if (!workspace) {
    return <main className="mx-auto max-w-3xl p-6"><p role="status">{error || 'Carregando notificações…'}</p></main>;
  }

  return (
    <AppShell companyName={workspace.companyName} email={workspace.email} role={workspace.role}
      companyId={workspace.companyId} basePath={basePath} signingOut={signingOut} onSignOut={() => void signOut()}>
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-purple-700">Central da empresa</p>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-gray-900">Notificações</h1>
            <p className="mt-1 text-sm text-gray-500">Acompanhe quando clientes visualizam contratos, assinam ou acessam o portal.</p>
          </div>
          <button type="button" onClick={() => void markAllRead()} disabled={unreadCount === 0}
            className="rounded-xl border border-purple-200 bg-white px-4 py-2.5 text-sm font-semibold text-purple-700 hover:bg-purple-50 disabled:cursor-not-allowed disabled:opacity-50">
            Marcar todas como lidas
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-purple-100 bg-white p-4"><p className="text-xs font-medium text-gray-500">Total recente</p><p className="mt-1 text-2xl font-bold text-gray-900">{notifications.length}</p></div>
          <div className="rounded-2xl border border-purple-100 bg-white p-4"><p className="text-xs font-medium text-gray-500">Não lidas</p><p className="mt-1 text-2xl font-bold text-purple-700">{unreadCount}</p></div>
          <div className="col-span-2 rounded-2xl border border-purple-100 bg-white p-4 sm:col-span-1"><p className="text-xs font-medium text-gray-500">Atualização</p><p className="mt-1 text-sm font-semibold text-gray-900">Em tempo real</p></div>
        </div>

        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="overflow-hidden rounded-2xl border border-purple-100 bg-white">
          {loading ? <div className="p-8 text-center text-sm text-gray-500">Carregando notificações…</div> :
            notifications.length === 0 ? (
              <div className="p-10 text-center">
                <span className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-purple-50 text-purple-600">
                  <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 22h4" /></svg>
                </span>
                <h2 className="mt-4 font-semibold text-gray-900">Tudo tranquilo por aqui</h2>
                <p className="mt-1 text-sm text-gray-500">Quando um cliente abrir um contrato, assinar ou acessar o portal, o aviso aparecerá aqui.</p>
              </div>
            ) : (
              <ul className="divide-y divide-gray-100">
                {notifications.map((item) => (
                  <li key={item.id} className={item.read_at ? 'bg-white' : 'bg-purple-50/50'}>
                    <button type="button" onClick={() => {
                      void markRead(item);
                      router.push(item.contract_id ? '/app/contracts/' : '/app/rentals/');
                    }} className="flex w-full items-start gap-3 p-4 text-left transition hover:bg-purple-50 sm:gap-4 sm:p-5">
                      <EventIcon type={item.event_type} />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-gray-900">{item.title}</span>
                          {!item.read_at && <span className="size-2 rounded-full bg-purple-600" aria-label="Não lida" />}
                        </span>
                        <span className="mt-1 block line-clamp-2 text-sm leading-5 text-gray-600">{item.body}</span>
                        <span className="mt-2 block text-xs text-gray-400">{formatDate(item.created_at)}</span>
                      </span>
                      <span className="pt-2 text-xs font-semibold text-purple-700">Abrir</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      </section>
    </AppShell>
  );
}
