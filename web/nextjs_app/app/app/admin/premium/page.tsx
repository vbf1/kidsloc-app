'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../../../../lib/supabase';

type Row = {
  company_id: string; company_name: string; plan: 'free' | 'premium'; status: string;
  current_period_start: string | null; current_period_end: string | null;
  activation_method: string | null; payment_reference: string | null;
  activated_at: string | null; updated_at: string | null;
};
const panel = 'rounded-2xl border border-[#ebe6f3] bg-white p-5 shadow-sm';
const button = 'rounded-xl px-4 py-2.5 text-sm font-bold transition disabled:opacity-50';
function localDate(value: string | null) {
  return value ? new Intl.DateTimeFormat('pt-BR').format(new Date(value)) : '—';
}
function isCurrentPremium(row: Row) {
  return row.plan === 'premium' && row.status === 'active' && Boolean(row.current_period_end) && new Date(row.current_period_end as string).getTime() > Date.now();
}
function defaultEndDate() {
  const date = new Date(); date.setDate(date.getDate() + 30);
  return [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
}
export default function PremiumAdminPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [periodEnd, setPeriodEnd] = useState(defaultEndDate);
  const [paymentReference, setPaymentReference] = useState('');
  const [note, setNote] = useState('');
  const [confirmAction, setConfirmAction] = useState<'activate' | 'deactivate' | null>(null);

  const load = useCallback(async () => {
    if (!supabase) { setError('Conexão indisponível.'); setLoading(false); return; }
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) { router.replace('/login/'); return; }
    const { data: owner, error: ownerError } = await supabase.rpc('is_platform_owner_for_company');
    if (ownerError || owner !== true) { router.replace('/app/'); return; }
    const { data, error: listError } = await supabase.rpc('admin_list_company_subscriptions');
    if (listError) { setError('Não foi possível consultar as assinaturas.'); setRows([]); }
    else { setRows((data ?? []) as Row[]); setError(''); }
    setLoading(false);
  }, [router]);
  useEffect(() => {\n    const frame = window.requestAnimationFrame(() => { void load(); });\n    return () => window.cancelAnimationFrame(frame);\n  }, [load]);

  const filtered = useMemo(() => rows.filter((row) =>
    row.company_name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().includes(
      query.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim()
    )), [rows, query]);
  const selected = rows.find((row) => row.company_id === selectedId) ?? null;

  async function submitAction() {
    if (!supabase || !selected) return;
    setSaving(true); setError(''); setNotice('');
    if (confirmAction === 'activate') {
      const end = new Date(periodEnd + 'T23:59:59');
      if (!periodEnd || Number.isNaN(end.getTime()) || end.getTime() <= Date.now()) {
        setError('Informe uma data de validade futura.'); setSaving(false); setConfirmAction(null); return;
      }
      const { error: actionError } = await supabase.rpc('admin_activate_company_premium', {
        p_company_id: selected.company_id, p_period_end: end.toISOString(),
        p_payment_reference: paymentReference.trim() || null, p_admin_note: note.trim() || null,
      });
      if (actionError) setError(actionError.message || 'Não foi possível ativar o Premium.');
      else { setNotice('Premium ativado. A empresa já pode acessar os recursos liberados.'); setPaymentReference(''); setNote(''); setConfirmAction(null); await load(); }
    } else if (confirmAction === 'deactivate') {
      const { error: actionError } = await supabase.rpc('admin_deactivate_company_premium', {
        p_company_id: selected.company_id, p_admin_note: note.trim() || null,
      });
      if (actionError) setError(actionError.message || 'Não foi possível desativar o Premium.');
      else { setNotice('Premium desativado e alteração registrada no histórico.'); setNote(''); setConfirmAction(null); await load(); }
    }
    setSaving(false);
  }

  return (
    <main className="min-h-screen bg-[#f8f7fc] text-gray-900">
      <header className="border-b border-purple-100 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div><p className="text-xs font-bold uppercase tracking-wider text-[#8054d8]">KidsLoc · Proprietário</p><h1 className="text-xl font-extrabold">Gestão do Premium</h1></div>
          <Link href="/app/admin/" className="rounded-xl border border-purple-200 px-3 py-2 text-sm font-semibold text-[#6840bd]">Voltar ao painel</Link>
        </div>
      </header>
      <div className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-6">
        <section className="rounded-3xl bg-gradient-to-br from-[#6840bd] to-[#9b79e8] p-6 text-white">
          <p className="text-xs font-bold uppercase tracking-wider text-purple-100">Ativação manual via Pix</p>
          <h2 className="mt-2 text-2xl font-extrabold">Controle de acesso por empresa</h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-purple-50">Confirme o Pix recebido antes de ativar. Defina a validade e, se desejar, registre o identificador da transação. Nenhuma cobrança é feita por esta tela.</p>
        </section>
        <section className={panel}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <label className="min-w-0 flex-1 text-sm font-semibold">Buscar empresa
              <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Digite o nome da empresa..." className="mt-1 min-h-11 w-full rounded-xl border border-gray-200 px-3 text-sm font-normal" />
            </label>
            <button type="button" onClick={() => void load()} disabled={loading || saving} className={button + ' border border-purple-200 text-[#6840bd]'}>Atualizar</button>
          </div>
          {error && <p role="alert" className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          {notice && <p role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
          {loading ? <p className="mt-5 text-sm text-gray-500">Carregando empresas...</p> : <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((row) => <button type="button" key={row.company_id} onClick={() => { setSelectedId(row.company_id); setConfirmAction(null); setError(''); setNotice(''); setNote(''); }}
              className={'rounded-xl border p-4 text-left transition ' + (selectedId === row.company_id ? 'border-[#8054d8] bg-purple-50 ring-2 ring-purple-100' : 'border-gray-200 hover:border-purple-200')}>
              <span className="block text-sm font-bold">{row.company_name}</span>
              <span className="mt-2 inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">{isCurrentPremium(row) ? 'Premium ativo' : row.plan === 'premium' ? 'Premium vencido/inativo' : 'Gratuito'}</span>
              <span className="mt-2 block text-xs text-gray-500">Validade: {localDate(row.current_period_end)}</span>
            </button>)}
            {!filtered.length && <p className="text-sm text-gray-500">Nenhuma empresa encontrada.</p>}
          </div>}
        </section>
        {selected && <section className={panel}>
          <p className="text-xs font-bold uppercase tracking-wider text-[#8054d8]">Empresa selecionada</p>
          <h2 className="mt-1 text-xl font-extrabold">{selected.company_name}</h2>
          <p className="mt-2 text-sm text-gray-600">Plano: <strong>{selected.plan === 'premium' ? 'Premium' : 'Gratuito'}</strong> · Situação: <strong>{selected.status}</strong></p>
          {isCurrentPremium(selected) ? <div className="mt-4 space-y-3">
            <p className="text-sm text-gray-600">Ativado em {localDate(selected.activated_at)} · Válido até {localDate(selected.current_period_end)} · Origem: {selected.activation_method === 'manual_pix' ? 'Pix manual' : 'outra ativação'}</p>
            {selected.payment_reference && <p className="text-xs text-gray-500">Referência: {selected.payment_reference}</p>}
            <label className="block text-sm font-semibold">Observação administrativa (opcional)
              <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={3} className="mt-1 w-full rounded-xl border border-gray-200 p-3 text-sm font-normal" />
            </label>
            {confirmAction === 'deactivate' ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-4"><p className="text-sm font-semibold text-amber-900">Confirma a desativação do Premium desta empresa?</p><div className="mt-3 flex gap-2"><button type="button" disabled={saving} onClick={() => void submitAction()} className={button + ' bg-red-600 text-white'}>Confirmar desativação</button><button type="button" onClick={() => setConfirmAction(null)} className={button + ' border border-gray-200'}>Voltar</button></div></div>
              : <button type="button" onClick={() => setConfirmAction('deactivate')} className={button + ' mt-2 bg-red-50 text-red-700'}>Desativar Premium</button>}
          </div> : <div className="mt-4 space-y-3">
            <label className="block text-sm font-semibold">Premium válido até
              <input type="date" value={periodEnd} onChange={(event) => setPeriodEnd(event.target.value)} className="mt-1 min-h-11 w-full max-w-xs rounded-xl border border-gray-200 px-3" />
            </label>
            <label className="block text-sm font-semibold">Referência do Pix (opcional)
              <input value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} maxLength={120} placeholder="ID da transação, se houver" className="mt-1 min-h-11 w-full rounded-xl border border-gray-200 px-3 text-sm font-normal" />
            </label>
            <label className="block text-sm font-semibold">Observação administrativa (opcional)
              <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={3} className="mt-1 w-full rounded-xl border border-gray-200 p-3 text-sm font-normal" />
            </label>
            {confirmAction === 'activate' ? <div className="rounded-xl border border-amber-200 bg-amber-50 p-4"><p className="text-sm font-semibold text-amber-900">Você confirmou o recebimento do Pix e deseja liberar o Premium para {selected.company_name}?</p><div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={saving} onClick={() => void submitAction()} className={button + ' bg-[#8054d8] text-white'}>{saving ? 'Ativando...' : 'Confirmar e ativar Premium'}</button><button type="button" onClick={() => setConfirmAction(null)} className={button + ' border border-gray-200'}>Voltar</button></div></div>
              : <button type="button" onClick={() => setConfirmAction('activate')} className={button + ' bg-[#8054d8] text-white'}>Ativar Premium após confirmar Pix</button>}
          </div>}
        </section>}
        <p className="text-center text-xs text-gray-500">A ativação não realiza cobrança. Não registre chaves Pix, senhas ou dados bancários neste painel.</p>
      </div>
    </main>
  );
}
