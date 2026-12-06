'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AppShell } from '../../../components/app-shell';
import { supabase } from '../../../lib/supabase';
import { getWorkspaceSessionCache, setWorkspaceSessionCache, clearWorkspaceSessionCache } from '../../../lib/workspace-session-cache';

type Workspace = { email: string; companyName: string; companyId: string; role: 'admin' | 'staff' };

const freeFeatures = [
  'Cadastro de clientes, brinquedos e serviços',
  'Agenda, reservas e controle de disponibilidade',
  'Orçamentos, contratos e recibos',
  'Controle financeiro essencial',
  'Notificações e alertas básicos do aplicativo',
  'Avisos de reservas, pagamentos e manutenção',
];

const premiumFeatures = [
  { title: 'Portal exclusivo do cliente', detail: 'Link individual para acompanhar cada locação.' },
  { title: 'Galeria dos brinquedos contratados', detail: 'Fotos, nomes, quantidades e detalhes dos itens da reserva.' },
  { title: 'Acompanhamento da reserva', detail: 'Data, horário, endereço, contrato, valores, sinal e saldo.' },
  { title: 'Relatórios avançados', detail: 'Indicadores de faturamento, desempenho e evolução da empresa.' },
  { title: 'Personalização da experiência', detail: 'Identidade visual da empresa nos documentos e no portal do cliente.' },
  { title: 'Gestão avançada da equipe', detail: 'Mais recursos para organizar acessos e responsabilidades.' },
];

export default function PlansPage() {
  const router = useRouter();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    router.push('/login/');
  }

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
          <span className="mt-5 inline-flex rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold ring-1 ring-white/25">Comparação de benefícios — proposta em planejamento</span>
        </header>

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
            <ul className="mt-5 space-y-4">{premiumFeatures.map((feature) => <li key={feature.title} className="flex items-start gap-3"><span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-lg bg-purple-50 text-sm text-[#8054d8]">✦</span><span><strong className="block text-sm text-slate-900">{feature.title}</strong><span className="mt-0.5 block text-xs leading-5 text-slate-500">{feature.detail}</span></span></li>)}</ul>
            <p className="mt-5 rounded-xl bg-purple-50 p-3 text-xs leading-5 text-purple-800">Preço, cobrança e liberação do Premium ainda serão definidos. Nenhuma assinatura será ativada por esta página.</p>
          </section>
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <h2 className="text-lg font-bold text-slate-900">Por que as notificações ficam no Gratuito?</h2>
          <p className="mt-2 text-sm leading-6 text-slate-600">Porque avisos básicos de agenda, reservas, pagamentos e manutenção são parte essencial de um aplicativo de gestão. O Premium não retira o que é fundamental: ele acrescenta ferramentas avançadas para gerar mais valor ao negócio.</p>
        </section>
        <p className="text-center text-xs leading-5 text-slate-500">Os benefícios Premium apresentados são uma proposta de produto. A disponibilidade será informada quando cada recurso estiver concluído.</p>
      </div>
    </AppShell>
  );
}
