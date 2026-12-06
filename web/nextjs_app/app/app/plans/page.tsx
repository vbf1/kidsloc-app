'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '../../../components/app-shell';
import { supabase } from '../../../lib/supabase';
import { getWorkspaceSessionCache, setWorkspaceSessionCache, clearWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type Workspace = { email: string; companyName: string; companyId: string; role: 'admin' | 'staff' };
type SubscriptionView = {
  plan: 'free' | 'premium';
  status: 'pending' | 'trialing' | 'active' | 'past_due' | 'cancelled' | 'expired';
  current_period_start: string | null;
  current_period_end: string | null;
  grace_period_ends_at: string | null;
  cancel_at_period_end: boolean;
  premium_access: boolean;
};

const freeFeatures = [
  'Cadastro de clientes, brinquedos e serviços',
  'Agenda, reservas e controle de disponibilidade',
  'Orçamentos, contratos e recibos',
  'Controle financeiro essencial',
  'Notificações e alertas básicos do aplicativo',
  'Avisos de reservas, pagamentos e manutenção',
];

const premiumFeatures = [
  { title: 'Portal exclusivo do cliente', detail: 'Link individual para acompanhar cada locação.', status: 'available' },
  { title: 'Galeria dos brinquedos contratados', detail: 'Fotos, nomes, quantidades e detalhes dos itens da reserva.', status: 'available' },
  { title: 'Acompanhamento da reserva', detail: 'Data, horário, endereço, contrato, valores, sinal e saldo.', status: 'available' },
  { title: 'Relatórios avançados', detail: 'Indicadores financeiros e operacionais por período e por brinquedo, com exportação CSV.', status: 'available' },
  { title: 'Personalização da experiência', detail: 'Logo e dados da empresa nos documentos, além de cores e mensagem de boas-vindas no Portal do Cliente.', status: 'available' },
  { title: 'Gestão avançada da equipe', detail: 'Controle individual de acesso por módulo e ação, com histórico de alterações. A visualização financeira pode ser delegada; alterações financeiras continuam restritas aos administradores.', status: 'available' },
] as const;

export default function PlansPage() {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [subscription, setSubscription] = useState<SubscriptionView | null>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(true);
  const [subscriptionUnavailable, setSubscriptionUnavailable] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadWorkspace() {
      if (!supabase) { setError('Não foi possível conectar ao sistema.'); setLoading(false); return; }
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) { clearWorkspaceSessionCache(); router.replace('/login/'); return; }
      const cached = getWorkspaceSessionCache();
      if (cached?.userId === user.id && cached.companyId && (cached.role === 'admin' || cached.role === 'staff')) {
        if (cached.role !== 'admin') { router.replace('/app/'); return; }
        if (active) {
          setWorkspace({ email: user.email ?? cached.email, companyName: cached.companyName, companyId: cached.companyId, role: 'admin' });
          setLoading(false);
        }
        return;
      }
      const { data, error: memberError } = await supabase.from('company_members')
        .select('company_id, role, companies(name)').eq('user_id', user.id).limit(1).maybeSingle();
      if (!active) return;
      if (memberError || !data) { setError('Não foi possível identificar a empresa desta conta.'); setLoading(false); return; }
      if (data.role !== 'admin') { router.replace('/app/'); return; }
      const relation = Array.isArray(data.companies) ? data.companies[0] : data.companies;
      const companyName = relation?.name ?? 'Minha empresa';
      const next = { email: user.email ?? '', companyName, companyId: data.company_id, role: 'admin' as const };
      setWorkspace(next);
      setWorkspaceSessionCache({ userId: user.id, ...next });
      setLoading(false);
    }
    void loadWorkspace();
    return () => { active = false; };
  }, [router]);

  useEffect(() => {
    if (!workspace || !supabase) return;
    let active = true;
    const client = supabase;
    const companyId = workspace.companyId;
    async function loadSubscription() {
      const { data, error: subscriptionError } = await client.rpc('get_company_subscription_status', {
        p_company_id: companyId,
      });
      if (!active) return;
      if (subscriptionError) {
        setSubscription(null);
        setSubscriptionUnavailable(true);
      } else {
        const row = Array.isArray(data) ? data[0] : data;
        setSubscription(row ? row as SubscriptionView : null);
      }
      setSubscriptionLoading(false);
    }
    void loadSubscription();
    return () => { active = false; };
  }, [workspace]);

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    router.push('/login/');
  }

  const premiumAccess = Boolean(subscription?.premium_access);

  if (loading) return <main className="grid min-h-screen place-items-center text-sm text-slate-500">Carregando planos...</main>;
  if (error || !workspace) return <main className="mx-auto max-w-xl p-6"><p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error || 'Não foi possível carregar sua empresa.'}</p></main>;

  return (
    <AppShell companyName={workspace.companyName} email={workspace.email} role="admin" companyId={workspace.companyId}
      basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={false} onSignOut={signOut}>
      <div className="mx-auto w-full max-w-5xl space-y-6 pb-10">
        <header className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#6840bd] via-[#8054d8] to-[#9b79e8] p-6 text-white shadow-lg sm:p-8">
          <p className="text-xs font-bold uppercase tracking-[.18em] text-purple-100">Planos KidsLoc</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Escolha como sua empresa quer crescer</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-purple-50 sm:text-base">O plano gratuito oferece o essencial para organizar suas locações. O Premium foi pensado para profissionalizar o atendimento, economizar tempo e dar mais visibilidade aos resultados.</p>
          <span className="mt-5 inline-flex rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold ring-1 ring-white/25">Ativação manual após confirmação do Pix</span>
        </header>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6" aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><p className="text-xs font-bold uppercase tracking-wider text-slate-500">Assinatura da empresa</p><h2 className="mt-1 text-lg font-extrabold text-slate-900">Situação atual</h2></div>
            {subscription && <span className={subscription.plan === 'premium' && ['active', 'trialing'].includes(subscription.status) ? 'rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700' : 'rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700'}>{premiumAccess ? 'Premium' : subscription.plan === 'premium' ? 'Premium encerrado' : 'Gratuito'}</span>}
          </div>
          {subscriptionLoading ? <p className="mt-3 text-sm text-slate-500">Consultando a assinatura...</p>
            : subscriptionUnavailable ? <p className="mt-3 text-sm leading-6 text-amber-800">A consulta de assinatura ainda não está disponível nesta versão. Nenhum plano foi alterado e nenhuma cobrança foi realizada.</p>
            : subscription ? <div className="mt-3 space-y-1 text-sm text-slate-600">
              <p>{premiumAccess ? 'O Premium está habilitado para sua empresa.' : subscription.plan === 'premium' ? 'A assinatura Premium não está ativa no momento.' : 'Sua empresa está no plano Gratuito.'}</p>
              <p>Situação: <strong className="text-slate-800">{({ pending: 'Pendente', trialing: 'Em teste', active: 'Ativa', past_due: 'Pagamento pendente', cancelled: 'Cancelada', expired: 'Expirada' } as Record<string, string>)[subscription.status] ?? 'Em atualização'}</strong></p>
              {subscription.current_period_end && <p>Período atual até {new Intl.DateTimeFormat('pt-BR').format(new Date(subscription.current_period_end))}{subscription.cancel_at_period_end ? ' · cancelamento programado' : ''}.</p>}
              {subscription.grace_period_ends_at && subscription.status === 'past_due' && <p>Prazo para regularizar até {new Intl.DateTimeFormat('pt-BR').format(new Date(subscription.grace_period_ends_at))}.</p>}
            </div>
            : <p className="mt-3 text-sm text-slate-500">Ainda não há uma assinatura cadastrada para esta empresa. O plano Gratuito permanece disponível.</p>}
        </section>

        <div className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex items-center justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wider text-slate-500">Para começar</p><h2 className="mt-1 text-2xl font-extrabold text-slate-900">Gratuito</h2></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">R$ 0</span></div>
            <p className="mt-2 text-sm leading-6 text-slate-600">Organize a rotina da sua empresa com as ferramentas fundamentais do KidsLoc.</p>
            <ul className="mt-5 space-y-3">{freeFeatures.map((feature) => <li key={feature} className="flex items-start gap-2.5 text-sm text-slate-700"><span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-emerald-50 text-xs font-bold text-emerald-700">✓</span><span>{feature}</span></li>)}</ul>
          </section>

          <section className="relative rounded-2xl border-2 border-[#8054d8] bg-white p-5 shadow-md sm:p-6">
            <div className="absolute right-4 top-4 rounded-full bg-purple-100 px-3 py-1 text-xs font-bold text-[#6840bd]">Mais recursos</div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#8054d8]">Para profissionalizar</p><h2 className="mt-1 text-2xl font-extrabold text-slate-900">Premium</h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">Tudo do Gratuito, mais recursos que melhoram a experiência do cliente e ajudam na gestão.</p>
            <ul className="mt-5 space-y-4">{premiumFeatures.map((feature) => <li key={feature.title} className="flex items-start gap-3"><span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg bg-purple-50 text-sm text-[#8054d8]">✦</span><span className="min-w-0 flex-1"><span className="flex flex-wrap items-center gap-2"><strong className="text-sm text-slate-900">{feature.title}</strong><span className={feature.status === 'available' ? 'rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700' : 'rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800'}>{feature.status === 'available' ? 'Disponível' : 'Em desenvolvimento'}</span></span><span className="mt-0.5 block text-xs leading-5 text-slate-500">{feature.detail}</span></span></li>)}</ul>
            <p className="mt-5 rounded-xl bg-purple-50 p-3 text-xs leading-5 text-purple-800">O Premium é ativado pelo proprietário da plataforma após confirmar o recebimento do Pix. Consulte o responsável pela plataforma para obter as instruções. Esta página não realiza cobranças.</p>
          </section>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <h2 className="text-lg font-bold text-slate-900">Por que as notificações ficam no Gratuito?</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">Porque avisos básicos de agenda, reservas, pagamentos e manutenção são parte essencial de um aplicativo de gestão. O Premium não retira o que é fundamental: ele acrescenta ferramentas avançadas para gerar mais valor ao negócio.</p>
        </section>
        <p className="text-center text-xs leading-5 text-slate-500">Os recursos Premium são liberados para a empresa quando a assinatura estiver ativa e cada recurso estiver concluído.</p>
      </div>
    </AppShell>
  );
}
