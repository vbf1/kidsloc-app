'use client';

/* eslint-disable react-hooks/set-state-in-effect */

import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';

type PortalData = {
  company: { name: string; phone: string; logo_url: string | null; primary_color?: string; accent_color?: string; welcome_message?: string };
  customer: { name: string };
  rental: {
    number: number; start_date: string; end_date: string; start_time: string | null; end_time: string | null;
    status: string; delivery_method: string; delivery_address: string; delivery_fee: number; discount: number;
    total: number; deposit_target: number; deposit_paid: number; paid: number; balance: number;
  };
  items: Array<{ name: string; description: string; quantity: number; subtotal: number; image_url: string | null }>;
  payments?: Array<{ amount: number; payment_method: string; paid_at: string | null }>;
  contract: { number: number; status: string; pdf_url: string | null } | null;
  link_expires_at: string;
};

import {
  formatPortalCurrency as brl, formatPortalDate as date,
  normalizePortalWhatsAppPhone as whatsappPhone, portalStatusLabel as statusLabel,
} from '../../lib/customer-portal';

export default function CustomerRentalPortalPage() {
  const [token, setToken] = useState('');
  const [ready, setReady] = useState(false);
  const [data, setData] = useState<PortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // The token is read from the URL after hydration to keep the page compatible with static export.
  useEffect(() => {
    const url = new URL(window.location.href);
    const hashParams = new URLSearchParams(url.hash.replace(/^#/, ''));
    const value = url.searchParams.get('token') ?? hashParams.get('token') ?? '';
    setToken(value);
    if (value) {
      url.searchParams.delete('token');
      hashParams.delete('token');
      url.hash = hashParams.toString() ? hashParams.toString() : '';
      window.history.replaceState({}, '', url.pathname + (url.search ? url.search : '') + url.hash);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    let active = true;
    async function load() {
      if (!token) { setError('O link está incompleto. Peça à empresa um novo acesso.'); setLoading(false); return; }
      if (!supabase) { setError('O portal está temporariamente indisponível.'); setLoading(false); return; }
      const { data: result, error: invokeError } = await supabase.functions.invoke('rental-customer-portal', {
        body: { action: 'view', token },
      });
      if (!active) return;
      if (invokeError || !result || result.error) {
        setError(result?.error ?? 'Não foi possível carregar sua locação. Confira o link ou solicite um novo à empresa.');
      } else {
        setData(result as PortalData);
      }
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, [ready, token]);

  const phone = data ? whatsappPhone(data.company.phone) : '';
  const primaryColor = data && /^#[0-9a-fA-F]{6}$/.test(data.company.primary_color ?? '') ? data.company.primary_color! : '#6840bd';
  const accentColor = data && /^#[0-9a-fA-F]{6}$/.test(data.company.accent_color ?? '') ? data.company.accent_color! : '#9b79e8';
  const whatsappMessage = data ? encodeURIComponent('Olá! Tenho uma dúvida sobre a locação #' + data.rental.number + '.') : '';

  if (loading) return <main className="grid min-h-screen place-items-center bg-[#f7f5fc] p-5"><div className="rounded-2xl bg-white px-6 py-5 text-sm font-medium text-slate-600 shadow-sm">Carregando os detalhes da sua locação...</div></main>;
  if (error || !data) return <main className="grid min-h-screen place-items-center bg-[#f7f5fc] p-5"><section className="w-full max-w-md rounded-3xl border border-slate-100 bg-white p-7 text-center shadow-sm"><div className="mx-auto grid size-14 place-items-center rounded-2xl bg-purple-50 text-2xl text-[#8054d8]">⌕</div><h1 className="mt-4 text-xl font-extrabold text-slate-900">Portal da locação</h1><p className="mt-2 text-sm leading-6 text-slate-600">{error || 'Este link não está disponível.'}</p><p className="mt-5 text-xs text-slate-400">KidsLoc · Acesso individual da reserva</p></section></main>;

  return (
    <main className="min-h-screen bg-[#f7f5fc] px-3 py-6 sm:px-6 sm:py-10" style={{'--portal-primary':primaryColor,'--portal-accent':accentColor} as React.CSSProperties}>
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="overflow-hidden rounded-3xl p-6 text-white shadow-lg sm:p-8" style={{background:`linear-gradient(135deg, ${primaryColor}, ${accentColor})`}}>
          <div className="flex items-center gap-3">
            {data.company.logo_url && <img src={data.company.logo_url} alt="" className="size-14 rounded-xl bg-white object-contain p-1" />}
            <div><p className="text-xs font-bold uppercase tracking-[.16em] text-purple-100">Portal do cliente</p><p className="mt-1 text-lg font-extrabold">{data.company.name}</p></div>
          </div>
          <h1 className="mt-7 text-2xl font-extrabold sm:text-3xl">Olá, {data.customer.name}!</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-purple-50">{data.company.welcome_message || 'Aqui você pode consultar os detalhes da sua locação, conferir os brinquedos contratados e acompanhar os valores.'}</p>
          <div className="mt-5 inline-flex rounded-full bg-white/15 px-3 py-1.5 text-xs font-bold ring-1 ring-white/25">Locação #{data.rental.number} · {statusLabel(data.rental.status)}</div>
        </header>

        <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-base font-extrabold text-slate-900">Quando será sua locação?</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-purple-50 p-4"><p className="text-xs font-semibold text-purple-700">Data</p><p className="mt-1 text-lg font-bold text-slate-900">{date(data.rental.start_date)}{data.rental.end_date !== data.rental.start_date ? ' até ' + date(data.rental.end_date) : ''}</p></div>
            <div className="rounded-xl bg-purple-50 p-4"><p className="text-xs font-semibold text-purple-700">Horário</p><p className="mt-1 text-lg font-bold text-slate-900">{data.rental.start_time?.slice(0, 5) ?? 'A combinar'}{data.rental.end_time ? ' às ' + data.rental.end_time.slice(0, 5) : ''}</p></div>
          </div>
          <div className="mt-3 rounded-xl border border-slate-100 p-4"><p className="text-xs font-semibold text-slate-500">Entrega ou retirada</p><p className="mt-1 font-semibold text-slate-900">{data.rental.delivery_method === 'delivery' ? 'Entrega no endereço informado' : 'Retirada pelo cliente'}</p>{data.rental.delivery_method === 'delivery' && data.rental.delivery_address && <p className="mt-1 text-sm leading-6 text-slate-600">{data.rental.delivery_address}</p>}</div>
        </section>

        <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
          <div className="flex items-center justify-between gap-3"><div><h2 className="text-base font-extrabold text-slate-900">Itens contratados</h2><p className="mt-1 text-xs text-slate-500">Confira os brinquedos e serviços da sua reserva.</p></div><span className="rounded-full bg-purple-50 px-3 py-1 text-xs font-bold text-purple-700">{data.items.length} {data.items.length === 1 ? 'item' : 'itens'}</span></div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {data.items.map((item, index) => <article key={index} className="overflow-hidden rounded-xl border border-slate-100">
              {item.image_url ? <img src={item.image_url} alt={item.name} className="h-44 w-full bg-slate-50 object-contain p-2" /> : <div className="grid h-28 place-items-center bg-purple-50 px-4 text-center"><div><span className="text-3xl text-purple-300">✦</span><p className="mt-1 text-xs font-medium text-slate-500">Foto ainda não cadastrada</p></div></div>}
              <div className="p-4"><h3 className="font-bold text-slate-900">{item.name}</h3><p className="mt-1 text-sm text-slate-500">Quantidade: {item.quantity}</p><p className="mt-1 text-sm font-semibold text-slate-700">{item.subtotal > 0 ? brl(item.subtotal) : 'Incluído no valor total do combo'}</p>{item.description && <p className="mt-2 text-xs leading-5 text-slate-500">{item.description}</p>}</div>
            </article>)}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-base font-extrabold text-slate-900">Resumo dos valores</h2>
          <div className="mt-4 space-y-3">
            <div className="flex justify-between gap-3 text-sm"><span className="text-slate-500">Valor total</span><strong className="text-slate-900">{brl(data.rental.total)}</strong></div>
            <div className="flex justify-between gap-3 text-sm"><span className="text-slate-500">Sinal previsto</span><strong className="text-slate-900">{brl(data.rental.deposit_target)}</strong></div>
            <div className="flex justify-between gap-3 text-sm"><span className="text-slate-500">Sinal recebido</span><strong className="text-emerald-700">{brl(data.rental.deposit_paid)}</strong></div>
            <div className="flex justify-between gap-3 text-sm"><span className="text-slate-500">Valor recebido no total</span><strong className="text-emerald-700">{brl(data.rental.paid)}</strong></div>
            <div className="border-t border-slate-100 pt-3"><div className="flex justify-between gap-3"><span className="font-bold text-slate-700">Saldo restante</span><strong className="text-xl font-extrabold" style={{color:primaryColor}}>{brl(data.rental.balance)}</strong></div></div>
            {(data.rental.delivery_fee > 0 || data.rental.discount > 0) && <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500"><span>Taxa de entrega: {brl(data.rental.delivery_fee)}</span><span>Desconto: {brl(data.rental.discount)}</span></div>}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:p-6">
          <h2 className="text-base font-extrabold text-slate-900">Pagamentos registrados</h2>
          {!data.payments ? <p className="mt-3 text-sm text-slate-500">O histórico detalhado de pagamentos ficará disponível após a atualização do portal.</p>
            : data.payments.length > 0 ? <div className="mt-4 divide-y divide-slate-100">
              {data.payments.map((payment, index) => <div key={index} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                <div><p className="text-sm font-semibold text-slate-800">{payment.payment_method || 'Forma de pagamento não informada'}</p><p className="mt-1 text-xs text-slate-500">{payment.paid_at ? date(payment.paid_at) : 'Data não informada'}</p></div>
                <strong className="text-sm text-emerald-700">{brl(payment.amount)}</strong>
              </div>)}
            </div> : <p className="mt-3 text-sm text-slate-500">Ainda não há pagamentos detalhados registrados para esta locação.</p>}
        </section>

        {data.contract && <section className="flex flex-col gap-3 rounded-2xl border border-slate-100 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-6"><div><h2 className="font-extrabold text-slate-900">Contrato da locação</h2><p className="mt-1 text-sm text-slate-500">Contrato nº {data.contract.number} · {data.contract.status === 'signed' ? 'Assinado' : data.contract.status === 'sent' || data.contract.status === 'viewed' ? 'Aguardando assinatura' : data.contract.status === 'cancelled' ? 'Cancelado' : data.contract.status === 'expired' ? 'Expirado' : 'Documento disponível'}</p></div>{data.contract.pdf_url ? <a href={data.contract.pdf_url} target="_blank" rel="noreferrer" className="inline-flex justify-center rounded-xl px-5 py-3 text-sm font-bold text-white" style={{background:primaryColor}}>Visualizar contrato</a> : <span className="text-xs text-slate-400">Documento ainda não disponível.</span>}</section>}

        <footer className="rounded-2xl border border-slate-100 bg-white p-5 text-center shadow-sm sm:p-6">
          <p className="font-bold text-slate-900">Precisa de ajuda?</p><p className="mt-1 text-sm text-slate-500">Entre em contato diretamente com {data.company.name}.</p>
          {phone ? <a href={'https://wa.me/' + phone + '?text=' + whatsappMessage} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center justify-center rounded-xl bg-[#16a34a] px-5 py-3 text-sm font-bold text-white">Falar pelo WhatsApp</a> : <p className="mt-3 text-xs text-slate-400">O contato da empresa não está disponível neste momento.</p>}
          <p className="mt-5 text-[11px] text-slate-400">Este link é individual e tem prazo de validade. Não compartilhe com outras pessoas.</p>
          <p className="mt-1 text-[11px] text-slate-400">Acesso válido até {date(data.link_expires_at)}.</p>
          <p className="mt-1 text-[11px] text-slate-400">KidsLoc</p>
        </footer>
      </div>
    </main>
  );
}
