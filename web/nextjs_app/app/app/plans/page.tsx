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
  { title: 'Tarefas e produtividade da equipe', detail: 'Distribua tarefas, defina responsáveis e prazos, acompanhe prioridades e registre alterações de status.', status: 'available' },
  { title: 'Logística e rotas', detail: 'Agrupe entregas e retiradas por dia, ordene as paradas, acompanhe a execução e abra o trajeto no Google Maps.', status: 'available' },
  { title: 'Agenda inteligente', detail: 'Visualizações mensais, semanais e diárias, com alertas de disponibilidade e alta procura.', status: 'available' },
  { title: 'Recuperação de orçamentos', detail: 'Identifique propostas sem retorno, programe contatos, abra mensagens personalizadas no WhatsApp e acompanhe a conclusão dos retornos.', status: 'available' },
  { title: 'Fila de mensagens programadas', detail: 'Agende lembretes internos, prepare mensagens personalizadas e abra o WhatsApp para confirmar o envio.', status: 'available' },
  { title: 'Envio automático pelo WhatsApp', detail: 'Disparo automático e confirmação de entrega dependem da integração oficial com um provedor WhatsApp Business.', status: 'development' },
  { title: 'Histórico de avarias e fotos', detail: 'Registre fotos de evidência privadas, custos e histórico de cada brinquedo junto às manutenções.', status: 'available' },
  { title: 'Inteligência gerencial', detail: 'Indicadores de receita e despesas, equipamentos mais locados, itens parados, orçamentos pendentes e recomendações operacionais.', status: 'available' },
  { title: 'Assistente de IA KidsLoc', detail: 'Perguntas em linguagem natural e análises generativas; requer configuração segura da chave do provedor de IA.', status: 'development' },
] as const;

export default function PlansPage() {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [subscription, setSubscription] = useState<SubscriptionView | null>(null);
  const [subscriptionLoading, setSubscriptionLoading] = useState(true);
  const [subscriptionUnavailable, setSubscriptionUnavailable] = useState(false);
  const [premiumRedirecting, setPremiumRedirecting] = useState(false);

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
        if (row?.premium_access === true) {
          setPremiumRedirecting(true);
          router.replace('/app/');
          return;
        }
      }
      setSubscriptionLoading(false);
    }
    void loadSubscription();
    return () => { active = false; };
  }, [workspace, router]);

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    router.push('/login/');
  }

  const premiumAccess = Boolean(subscription?.premium_access);

  if (loading || premiumRedirecting) return <main className="grid min-h-screen place-items-center text-sm text-slate-500">{premiumRedirecting ? 'Sua empresa já tem o Premium ativo. Redirecionando...' : 'Carregando Plano Premium...'}</main>;
  if (error || !workspace) return <main className="mx-auto max-w-xl p-6"><p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error || 'Não foi possível carregar sua empresa.'}</p></main>;
  if (subscriptionUnavailable) return (
    <AppShell companyName={workspace.companyName} email={workspace.email} role="admin" companyId={workspace.companyId}
      basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={false} onSignOut={signOut}>
      <div className="mx-auto max-w-2xl rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-900" role="alert">
        Não foi possível confirmar o status da assinatura agora. Por segurança, os detalhes de contratação estão temporariamente indisponíveis. Atualize a página para tentar novamente.
      </div>
    </AppShell>
  );

  return (
    <AppShell companyName={workspace.companyName} email={workspace.email} role="admin" companyId={workspace.companyId}
      basePath={process.env.NEXT_PUBLIC_BASE_PATH ?? ''} signingOut={false} onSignOut={signOut}>
      <div className="mx-auto w-full max-w-5xl space-y-6 pb-10">
        <header className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#6840bd] via-[#8054d8] to-[#9b79e8] p-6 text-white shadow-lg sm:p-8">
          <p className="text-xs font-bold uppercase tracking-[.18em] text-purple-100">KIDSLOC PREMIUM</p>
          <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">Plano Premium</h1>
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
            <div className="mt-6 overflow-hidden rounded-2xl bg-gradient-to-br from-[#24134d] via-[#48258a] to-[#7546c7] p-4 text-white shadow-lg sm:p-5">
              <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[.16em] text-violet-200"><span className="grid size-7 place-items-center rounded-lg bg-white/15 text-base">✦</span> Seu próximo nível começa aqui</div>
              <h3 className="mt-3 text-lg font-extrabold leading-tight sm:text-xl">Ative o KidsLoc Premium</h3>
              <p className="mt-2 text-xs leading-5 text-violet-100 sm:text-sm">Fale diretamente com nossa equipe. Vamos orientar você no pagamento via Pix e, após a confirmação, liberar os recursos Premium na sua empresa.</p>
              <ol className="mt-4 grid gap-2 text-xs text-white/95 sm:grid-cols-3">
                <li className="flex items-center gap-2 rounded-xl bg-white/10 p-2.5"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-white/20 font-extrabold">1</span><span>Chame no WhatsApp</span></li>
                <li className="flex items-center gap-2 rounded-xl bg-white/10 p-2.5"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-white/20 font-extrabold">2</span><span>Receba os dados do Pix</span></li>
                <li className="flex items-center gap-2 rounded-xl bg-white/10 p-2.5"><span className="grid size-6 shrink-0 place-items-center rounded-full bg-white/20 font-extrabold">3</span><span>Tenha o Premium ativado</span></li>
              </ol>
              <a href="https://wa.me/5531999857343?text=Ol%C3%A1%21%20Quero%20ativar%20o%20KidsLoc%20Premium%20para%20minha%20empresa." target="_blank" rel="noopener noreferrer" className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] px-4 py-3 text-sm font-extrabold text-[#073b22] shadow-md transition hover:bg-[#34e477] focus:outline-none focus:ring-4 focus:ring-white/40">
                <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 fill-current"><path d="M20.52 3.48A11.86 11.86 0 0 0 12.08 0C5.5 0 .15 5.35.15 11.93c0 2.1.55 4.15 1.6 5.96L.05 24l6.27-1.64a11.9 11.9 0 0 0 5.75 1.47h.01c6.58 0 11.93-5.35 11.93-11.93 0-3.19-1.24-6.19-3.49-8.42ZM12.08 21.8h-.01a9.88 9.88 0 0 1-5.03-1.37l-.36-.21-3.72.97.99-3.63-.24-.37a9.87 9.87 0 0 1-1.52-5.26c0-5.46 4.44-9.9 9.9-9.9a9.83 9.83 0 0 1 7 2.9 9.83 9.83 0 0 1 2.9 7c0 5.46-4.45 9.9-9.91 9.9Zm5.43-7.42c-.3-.15-1.77-.87-2.04-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.47-.89-.79-1.49-1.77-1.67-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.49s1.07 2.89 1.22 3.09c.15.2 2.1 3.2 5.08 4.49.71.31 1.27.5 1.7.64.71.23 1.36.2 1.87.12.57-.08 1.77-.72 2.02-1.42.25-.7.25-1.3.17-1.42-.07-.13-.27-.2-.57-.35Z"/></svg>
                Quero ativar pelo WhatsApp
              </a>
              <p className="mt-2 text-center text-[11px] text-violet-200">WhatsApp: +55 (31) 99985-7343 · Ativação manual após confirmação do Pix</p>
            </div>
          </section>
        </div>

        <p className="text-center text-xs leading-5 text-slate-500">Os recursos Premium são liberados para a empresa quando a assinatura estiver ativa e cada recurso estiver concluído.</p>
      </div>
    </AppShell>
  );
}
