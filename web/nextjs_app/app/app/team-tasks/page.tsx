'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '../../../components/app-shell';
import { SelectField } from '../../../components/ui/select-field';
import { supabase } from '../../../lib/supabase';
import { useCompanyRealtimeRefresh } from '../../../lib/use-company-realtime';
import { clearWorkspaceSessionCache, getWorkspaceSessionCache, setWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type Role = 'admin' | 'staff';
type Workspace = { userId: string; email: string; companyName: string; companyId: string; role: Role };
type Member = { user_id: string; name: string; email: string; role: Role };
type Task = { id: string; title: string; description: string | null; assigned_to: string | null; assigned_name_snapshot: string | null; assigned_email_snapshot: string | null; due_at: string | null; priority: 'low' | 'normal' | 'high'; status: 'pending' | 'in_progress' | 'completed' | 'cancelled'; created_at: string };

const field = 'w-full rounded-xl border border-[#e6e1ed] bg-white px-3.5 py-3 text-sm text-[#302a3d] outline-none transition focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100';
const primary = 'inline-flex min-h-11 items-center justify-center rounded-xl bg-[#7043c5] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#5931a8] disabled:cursor-not-allowed disabled:opacity-50';
const secondary = 'inline-flex min-h-10 items-center justify-center rounded-xl border border-purple-200 px-3 py-2 text-sm font-semibold text-[#6840bd] transition hover:bg-purple-50 disabled:opacity-50';
const dateLabel = (value: string) => new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export default function TeamTasksPage() {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [premium, setPremium] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tasks, setTasks] = useState<Task[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [assignedTo, setAssignedTo] = useState('');
  const [dueAt, setDueAt] = useState('');
  const [priority, setPriority] = useState<'low' | 'normal' | 'high'>('normal');
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [nowIso, setNowIso] = useState('');

  useCompanyRealtimeRefresh(workspace?.companyId, ['company_team_tasks'], () => setRefresh((value) => value + 1));

  // Capture the clock after mount so rendering remains deterministic.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setNowIso(new Date().toISOString()); }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase) throw new Error('Banco de dados não configurado.');
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) { clearWorkspaceSessionCache(); router.replace('/login/'); return; }
      const cached = getWorkspaceSessionCache();
      let next: Workspace;
      if (cached?.userId === user.id && cached.companyId) {
        next = { userId: user.id, email: user.email ?? cached.email, companyName: cached.companyName, companyId: cached.companyId, role: cached.role as Role };
      } else {
        const { data, error: memberError } = await supabase.from('company_members').select('company_id,role,companies(name)').eq('user_id', user.id).limit(1).maybeSingle();
        if (memberError || !data) throw memberError ?? new Error('Sua conta ainda não está vinculada a uma empresa.');
        const company = Array.isArray(data.companies) ? data.companies[0] : data.companies;
        next = { userId: user.id, email: user.email ?? '', companyName: company?.name ?? 'Minha empresa', companyId: data.company_id, role: data.role as Role };
        setWorkspaceSessionCache({ userId: user.id, email: next.email, companyName: next.companyName, companyId: next.companyId, role: next.role });
      }
      if (!active) return;
      setWorkspace(next);
      const { data: status, error: statusError } = await supabase.rpc('get_company_subscription_status', { p_company_id: next.companyId });
      if (statusError) throw statusError;
      const row = Array.isArray(status) ? status[0] : status;
      const hasPremium = row?.premium_access === true;
      setPremium(hasPremium);
      if (hasPremium) {
        const { data: taskRows, error: taskError } = await supabase.from('company_team_tasks')
          .select('id,title,description,assigned_to,assigned_name_snapshot,assigned_email_snapshot,due_at,priority,status,created_at')
          .eq('company_id', next.companyId).order('due_at', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false });
        if (taskError) throw taskError;
        if (!active) return;
        setTasks((taskRows ?? []) as Task[]);
        if (next.role === 'admin') {
          const { data: memberData, error: memberError } = await supabase.functions.invoke('manage-employees', { body: { action: 'list', company_id: next.companyId } });
          if (memberError || memberData?.error) throw new Error(memberData?.error || memberError?.message || 'Não foi possível carregar os membros da equipe.');
          setMembers((memberData?.members ?? []).map((item: { user_id: string; role: Role; email?: string; full_name?: string }) => ({
            user_id: item.user_id, role: item.role, name: item.full_name || 'Usuário sem nome', email: item.email || 'E-mail não informado',
          })));
        }
      }
      setLoading(false);
    }
    void load().catch((cause) => { if (active) { setError(cause instanceof Error ? cause.message : 'Não foi possível carregar as tarefas.'); setLoading(false); } });
    return () => { active = false; };
  }, [router, refresh]);

  async function createTask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || !workspace || workspace.role !== 'admin' || !title.trim() || saving) return;
    setSaving(true); setError(''); setNotice('');
    const member = members.find((item) => item.user_id === assignedTo);
    const { error: insertError } = await supabase.from('company_team_tasks').insert({
      company_id: workspace.companyId, title: title.trim(), description: description.trim() || null,
      assigned_to: member?.user_id ?? null, assigned_name_snapshot: member?.name ?? null,
      assigned_email_snapshot: member?.email ?? null, due_at: dueAt ? new Date(dueAt).toISOString() : null,
      priority, created_by: workspace.userId,
    });
    if (insertError) setError(insertError.message);
    else { setTitle(''); setDescription(''); setAssignedTo(''); setDueAt(''); setPriority('normal'); setNotice('Tarefa criada e registrada na equipe.'); setRefresh((value) => value + 1); }
    setSaving(false);
  }

  async function changeStatus(task: Task, status: Task['status']) {
    if (!supabase || !workspace) return;
    setError(''); setNotice('');
    const result = workspace.role === 'admin'
      ? await supabase.from('company_team_tasks').update({ status }).eq('id', task.id).eq('company_id', workspace.companyId)
      : await supabase.rpc('update_assigned_company_team_task_status', { p_task_id: task.id, p_status: status });
    if (result.error) setError(result.error.message);
    else { setNotice('Tarefa atualizada.'); setRefresh((value) => value + 1); }
  }

  async function signOut() { if (supabase) { await supabase.auth.signOut(); router.push('/login/'); } }
  if (loading) return <main className="mx-auto max-w-7xl space-y-5 p-4 sm:p-6"><header><p className="text-xs font-bold uppercase tracking-[.16em] text-purple-500">KidsLoc Premium</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#262238] sm:text-3xl">Tarefas da equipe</h1><p className="mt-1 text-sm text-[#777187]">Distribua atividades, acompanhe prazos e mantenha o histórico de execução.</p></header><p role="status" className="rounded-xl border border-purple-100 bg-white px-4 py-3 text-sm text-gray-500">Atualizando informações...</p><div className="space-y-3"><div className="h-28 animate-pulse rounded-2xl bg-white"/><div className="h-44 animate-pulse rounded-2xl bg-white"/></div></main>;
  if (!workspace) return <main className="p-6"><p role="alert">{error || 'Não foi possível abrir sua empresa.'}</p></main>;

  return <AppShell companyName={workspace.companyName} email={workspace.email} role={workspace.role} companyId={workspace.companyId} basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={false} onSignOut={signOut}>
    <div className="mx-auto w-full max-w-5xl space-y-5 pb-10">
      <header><p className="text-xs font-bold uppercase tracking-[.16em] text-purple-500">KidsLoc Premium</p><h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#262238] sm:text-3xl">Tarefas da equipe</h1><p className="mt-1 text-sm text-[#777187]">Distribua atividades, acompanhe prazos e mantenha o histórico de execução.</p></header>
      {!premium ? <section className="rounded-2xl border border-purple-100 bg-white p-6"><h2 className="font-bold text-gray-900">Recurso do Plano Premium</h2><p className="mt-2 text-sm text-gray-600">A gestão de tarefas da equipe está disponível no Premium.</p><Link className={primary + ' mt-4'} href="/app/plans/">Conhecer o Premium</Link></section> : <>
        {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
        {workspace.role === 'admin' && <form onSubmit={createTask} className="grid gap-3 rounded-2xl border border-purple-100 bg-white p-4 shadow-sm sm:grid-cols-2 sm:p-5"><div className="sm:col-span-2"><h2 className="font-bold text-gray-900">Criar tarefa</h2></div>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">Título<input className={field + ' mt-1'} value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={160} placeholder="Ex.: Conferir brinquedos antes da entrega" /></label>
          <label className="text-sm font-semibold text-gray-700">Responsável<SelectField ariaLabel="Responsável" className="mt-1" value={assignedTo} onChange={setAssignedTo} options={[{ value: '', label: 'Não atribuir ainda' }, ...members.map((member) => ({ value: member.user_id, label: member.name + ' · ' + member.email }))]} /></label>
          <label className="text-sm font-semibold text-gray-700">Prazo<input className={field + ' mt-1'} type="datetime-local" value={dueAt} onChange={(event) => setDueAt(event.target.value)} /></label>
          <label className="text-sm font-semibold text-gray-700">Prioridade<SelectField ariaLabel="Prioridade" className="mt-1" value={priority} onChange={(value) => setPriority(value as typeof priority)} options={[{ value: 'low', label: 'Baixa' }, { value: 'normal', label: 'Normal' }, { value: 'high', label: 'Alta' }]} /></label>
          <label className="text-sm font-semibold text-gray-700 sm:col-span-2">Descrição<textarea className={field + ' mt-1 min-h-20'} value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} /></label>
          <div className="sm:col-span-2"><button className={primary} disabled={saving || !title.trim()}>{saving ? 'Salvando...' : 'Criar tarefa'}</button></div>
        </form>}
        <section className="space-y-3"><div className="flex items-center justify-between gap-3"><h2 className="font-bold text-gray-900">{workspace.role === 'admin' ? 'Todas as tarefas' : 'Minhas tarefas'}</h2><span className="text-xs text-gray-500">{tasks.length} tarefa(s)</span></div>
          {tasks.length ? tasks.map((task) => {
            const overdue = Boolean(nowIso && task.due_at && new Date(task.due_at).getTime() < new Date(nowIso).getTime() && !['completed', 'cancelled'].includes(task.status));
            return <article key={task.id} className="rounded-2xl border border-purple-100 bg-white p-4 shadow-sm"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold text-gray-900">{task.title}</h3><span className={'rounded-full px-2 py-1 text-[10px] font-bold ' + (task.priority === 'high' ? 'bg-red-50 text-red-700' : task.priority === 'low' ? 'bg-slate-100 text-slate-600' : 'bg-blue-50 text-blue-700')}>{task.priority === 'high' ? 'Alta prioridade' : task.priority === 'low' ? 'Baixa prioridade' : 'Normal'}</span>{overdue && <span className="rounded-full bg-amber-50 px-2 py-1 text-[10px] font-bold text-amber-800">Atrasada</span>}</div><p className="mt-2 text-xs text-gray-500">{task.due_at ? 'Prazo: ' + dateLabel(task.due_at) : 'Sem prazo definido'}</p>{(task.description || task.assigned_name_snapshot) && <details className="mt-2 text-xs text-gray-500"><summary className="cursor-pointer font-semibold text-[#6840bd]">Ver detalhes</summary>{task.description && <p className="mt-2 whitespace-pre-wrap text-sm">{task.description}</p>}<p className="mt-1">Responsável: {task.assigned_name_snapshot || 'Não atribuído'}</p></details>}</div><SelectField ariaLabel={'Status da tarefa ' + task.title} value={task.status} onChange={(value) => void changeStatus(task, value as Task['status'])} options={[{ value: 'pending', label: 'Pendente' }, { value: 'in_progress', label: 'Em andamento' }, { value: 'completed', label: 'Concluída' }, { value: 'cancelled', label: 'Cancelada' }]} /></div></article>;
          }) : <div className="rounded-2xl border border-dashed border-purple-200 bg-white p-8 text-center text-sm text-gray-500">{workspace.role === 'admin' ? 'Nenhuma tarefa criada. Distribua a primeira atividade acima.' : 'Você ainda não possui tarefas atribuídas.'}</div>}
        </section>
      </>}
    </div>
  </AppShell>;
}
