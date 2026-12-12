import { useState } from 'react';
import { AppSelect } from './ui/app-select';
import {
  formatRentalDate, formatRentalPrice, rentalStatusLabel,
  type RentalRecord,
} from '../lib/rentals';

type RentalListProps = {
  rentals: RentalRecord[];
  loading: boolean;
  totalCount: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  sortMode: 'rental_date' | 'created_at';
  onSortModeChange: (mode: 'rental_date' | 'created_at') => void;
  onEdit: (rental: RentalRecord) => void;
  onComplete: (rental: RentalRecord) => void;
  onView: (rental: RentalRecord) => void;
  paymentSummaries: Record<string, { paid_total: number; balance_remaining: number }>;
  showPaymentSummary: boolean;
};
const statusClasses: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-800 border-amber-100',
  confirmed: 'bg-blue-50 text-blue-800 border-blue-100',
  ongoing: 'bg-purple-50 text-purple-800 border-purple-100',
  completed: 'bg-green-50 text-green-800 border-green-100',
  cancelled: 'bg-gray-100 text-gray-600 border-gray-200',
};
function RentalStatus({ status }: { status: RentalRecord['status'] }) {
  return <span className={'inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ' + (statusClasses[status] ?? statusClasses.pending)}>{rentalStatusLabel(status)}</span>;
}
function DeliveryNavigation({ address }: { address: string }) {
  const encodedAddress = encodeURIComponent(address.trim());
  return (
    <div className="mt-2 space-y-1.5" onClick={(event) => event.stopPropagation()}>
      <p className="text-xs text-gray-600">{address}</p>
      <div className="flex flex-wrap gap-2">
        <a href={`https://www.google.com/maps/dir/?api=1&destination=${encodedAddress}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-purple-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#6840bd] hover:bg-purple-50">📍 Maps</a>
        <a href={`https://waze.com/ul?q=${encodedAddress}&navigate=yes`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-50">Waze ↗</a>
      </div>
    </div>
  );
}
function isFixedPriceCombo(rental: RentalRecord) {
  return rental.items.length > 0 && rental.items.every((item) => Number(item.unit_price) === 0);
}
function RentalAmounts({ rental, summary, showPaymentSummary }: { rental: RentalRecord; summary?: { paid_total: number; balance_remaining: number }; showPaymentSummary: boolean }) {
  return <div className="text-right"><p className="font-semibold tabular-nums text-gray-900">{formatRentalPrice(rental.total_amount)}</p>{showPaymentSummary && <div className="mt-1 space-y-0.5 text-[11px] font-medium tabular-nums text-gray-500"><p>Recebido: {summary ? formatRentalPrice(summary.paid_total) : 'Consultando...'}</p><p className={summary && summary.balance_remaining > 0 ? 'text-amber-700' : 'text-green-700'}>Saldo: {summary ? formatRentalPrice(summary.balance_remaining) : 'Consultando...'}</p></div>}</div>;
}
function RentalDetails({ rental }: { rental: RentalRecord }) {
  return (
    <div className="mt-1 space-y-0.5 text-[11px] leading-4 text-gray-500">
      <p>{rental.items.length ? rental.items.map((item) => item.product_name + ' × ' + item.quantity).join(', ') : 'Itens não disponíveis para este acesso'}</p>
      {isFixedPriceCombo(rental) && <p className="font-semibold text-purple-700">Combo fechado</p>}
      <p>Responsáveis: {rental.responsible_names.length ? rental.responsible_names.join(', ') : 'Não definidos'}</p>
      {rental.delivery_method === 'delivery' && rental.delivery_address && <p>Entrega: {rental.delivery_address}</p>}
    </div>
  );
}
export function RentalList({ rentals, loading, totalCount, page, pageSize, sortMode, onSortModeChange, onPageChange, onEdit, onComplete, onView, paymentSummaries, showPaymentSummary }: RentalListProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>(['pending', 'confirmed', 'ongoing', 'completed', 'cancelled']);
  const toggleGroup = (status: string) => setCollapsedGroups((current) => current.includes(status) ? current.filter((item) => item !== status) : [...current, status]);
  const pageCount = Math.max(1, Math.ceil(totalCount / pageSize));
  const statusGroups = ([
    { status: 'pending', title: 'Pendentes', hint: 'Aguardando confirmação', tone: 'border-amber-200 bg-amber-50 text-amber-900' },
    { status: 'confirmed', title: 'Confirmadas', hint: 'Reservas confirmadas', tone: 'border-blue-200 bg-blue-50 text-blue-900' },
    { status: 'ongoing', title: 'Em andamento', hint: 'Locações em execução', tone: 'border-purple-200 bg-purple-50 text-purple-900' },
    { status: 'completed', title: 'Concluídas', hint: 'Locações finalizadas', tone: 'border-green-200 bg-green-50 text-green-900' },
    { status: 'cancelled', title: 'Canceladas', hint: 'Locações canceladas', tone: 'border-gray-200 bg-gray-100 text-gray-700' },
  ] as const).map((group) => ({ ...group, rentals: rentals.filter((rental) => rental.status === group.status) })).filter((group) => group.rentals.length > 0);
  if (loading) return <div role="status" className="rounded-2xl border border-purple-100 bg-white px-5 py-10 text-center text-sm text-gray-500">Carregando locações...</div>;
  if (!rentals.length) return <div className="rounded-2xl border border-dashed border-purple-200 bg-white px-5 py-10 text-center"><p className="font-semibold text-gray-800">Nenhuma locação encontrada</p><p className="mt-1 text-sm text-gray-500">Cadastre uma nova locação ou ajuste os filtros de pesquisa.</p></div>;
  return (
    <section aria-label="Lista de locações" className="space-y-4">
      <div className="flex flex-col gap-2 rounded-xl border border-purple-100 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
        <label htmlFor="rental-sort-mode" className="text-sm font-semibold text-gray-700">Ordenar locações</label>
        <AppSelect id="rental-sort-mode" aria-label="Ordenar locações" value={sortMode} onChange={(event) => onSortModeChange(event.target.value as 'rental_date' | 'created_at')} className="w-full sm:w-64">
          <option value="rental_date">Por data da locação</option>
          <option value="created_at">Por data de criação</option>
        </AppSelect>
      </div>
      <div className="hidden overflow-hidden rounded-2xl border border-purple-100 bg-white shadow-sm lg:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[850px] border-collapse text-left text-sm">
            <thead className="bg-purple-50/70 text-xs uppercase tracking-wide text-gray-500">
              <tr><th className="px-4 py-3 font-semibold">Locação</th><th className="px-4 py-3 font-semibold">Cliente</th><th className="px-4 py-3 font-semibold">Período</th><th className="px-4 py-3 font-semibold">Itens</th><th className="px-4 py-3 font-semibold">Responsáveis</th><th className="px-4 py-3 font-semibold">Situação</th><th className="px-4 py-3 text-right font-semibold">Valor</th><th className="px-4 py-3 text-right font-semibold">Ações</th></tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {statusGroups.flatMap((group) => [
                <tr key={'group-' + group.status}><td colSpan={8} className="px-4 py-3"><button type="button" onClick={() => toggleGroup(group.status)} aria-expanded={!collapsedGroups.includes(group.status)} className={'flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition hover:brightness-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-500 ' + group.tone}><span className="flex items-center gap-2"><span aria-hidden="true" className="text-sm">{collapsedGroups.includes(group.status) ? '▸' : '▾'}</span><span><span className="block text-sm font-bold">{group.title}</span><span className="block text-xs opacity-75">{group.hint}</span></span></span><span className="flex flex-wrap items-center gap-2"><span className="text-xs font-medium opacity-80">Toque para ver as locações</span><span className="rounded-full bg-white/80 px-2.5 py-1 text-xs font-bold">{group.rentals.length} {group.rentals.length === 1 ? 'locação' : 'locações'}</span></span></button></td></tr>,
                ...(collapsedGroups.includes(group.status) ? [] : group.rentals.map((rental) => <tr key={rental.id} onClick={() => onView(rental)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onView(rental); } }} tabIndex={0} role="button" aria-label={'Ver locação #' + rental.rental_number} className="align-top cursor-pointer hover:bg-purple-50/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-400">
                <td className="px-3 py-2.5 font-semibold text-gray-900">#{rental.rental_number}</td>
                <td className="px-3 py-2.5"><p className="font-semibold text-gray-800">{rental.customer_name}</p><p className="mt-1 text-xs text-gray-500">{rental.delivery_method === 'delivery' ? 'Entrega' : 'Retirada'}</p>{rental.delivery_method === 'delivery' && rental.delivery_address?.trim() && <DeliveryNavigation address={rental.delivery_address} />}</td>
                <td className="px-3 py-2.5 whitespace-nowrap text-gray-600">{formatRentalDate(rental.start_date)} – {formatRentalDate(rental.end_date)}<p className="text-[11px] text-gray-400">{rental.start_time?.slice(0,5) ?? '—'} às {rental.end_time?.slice(0,5) ?? '—'}</p></td>
                <td className="max-w-[220px] px-3 py-2.5 text-gray-600">{rental.items.map((item) => <p key={item.id}>{item.product_name} × {item.quantity}</p>)}{isFixedPriceCombo(rental) && <p className="mt-1 text-xs font-semibold text-purple-700">Combo fechado</p>}</td>
                <td className="max-w-[180px] px-3 py-2.5 text-xs text-gray-600">{rental.responsible_names.length ? rental.responsible_names.join(', ') : 'Não definidos'}</td>
                <td className="px-3 py-2.5"><RentalStatus status={rental.status} /></td>
                <td className="px-3 py-2.5"><RentalAmounts rental={rental} summary={paymentSummaries[rental.id]} showPaymentSummary={showPaymentSummary} /></td>
                <td className="px-3 py-2.5 text-right"><div className="flex justify-end gap-2">{!['completed','cancelled'].includes(rental.status) && <button type="button" onClick={(event) => { event.stopPropagation(); onComplete(rental); }} className="rounded-lg bg-green-700 px-3 py-2 text-xs font-semibold text-white hover:bg-green-800">Concluir</button>}<button type="button" onClick={(event) => { event.stopPropagation(); onEdit(rental); }} className="rounded-lg border border-purple-200 px-3 py-2 text-xs font-semibold text-[#6840bd] hover:bg-purple-50">Editar</button></div></td>
              </tr>))
              ])}
            </tbody>
          </table>
        </div>
      </div>
      <div className="space-y-3 lg:hidden">
        {statusGroups.map((group) => <section key={group.status} className="space-y-3"><button type="button" onClick={() => toggleGroup(group.status)} aria-expanded={!collapsedGroups.includes(group.status)} className={'flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-3 text-left transition hover:brightness-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-500 ' + group.tone}><span className="flex items-center gap-2"><span aria-hidden="true" className="text-sm">{collapsedGroups.includes(group.status) ? '▸' : '▾'}</span><span><span className="block text-sm font-bold">{group.title}</span><span className="block text-xs opacity-75">{group.hint}</span></span></span><span className="flex flex-wrap items-center justify-end gap-2"><span className="text-right text-[11px] font-medium opacity-80">Toque para ver</span><span className="rounded-full bg-white/80 px-2.5 py-1 text-xs font-bold">{group.rentals.length}</span></span></button>{!collapsedGroups.includes(group.status) && group.rentals.map((rental) => <article key={rental.id} role="button" tabIndex={0} onClick={() => onView(rental)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onView(rental); } }} aria-label={'Ver locação #' + rental.rental_number} className="cursor-pointer rounded-2xl border border-purple-200 border-l-4 border-l-[#8054d8] bg-white px-4 py-4 shadow-sm transition hover:border-purple-300 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-purple-500 active:bg-purple-50/40">
          <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold text-gray-400">Locação #{rental.rental_number}</p><h3 className="mt-0.5 text-sm font-bold text-gray-900">{rental.customer_name}</h3></div><RentalStatus status={rental.status} /></div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600"><span>{formatRentalDate(rental.start_date)} – {formatRentalDate(rental.end_date)}</span><div className="min-w-0"><RentalAmounts rental={rental} summary={paymentSummaries[rental.id]} showPaymentSummary={showPaymentSummary} /></div></div>{rental.delivery_method === 'delivery' && rental.delivery_address?.trim() && <DeliveryNavigation address={rental.delivery_address} />}
          <div className="mt-2 flex items-center justify-between gap-2 border-t border-gray-100 pt-2"><span className="text-xs font-semibold text-[#6840bd]">Abrir detalhes da locação →</span><div className="flex gap-2">{!['completed','cancelled'].includes(rental.status) && <button type="button" onClick={(event) => { event.stopPropagation(); onComplete(rental); }} className="rounded-lg bg-green-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-green-800">Concluir locação</button>}<button type="button" onClick={(event) => { event.stopPropagation(); onEdit(rental); }} className="rounded-lg border border-purple-200 px-3 py-1.5 text-[11px] font-semibold text-[#6840bd] hover:bg-purple-50">Editar</button></div></div>
        </article>)}</section>)}
      </div>
      {pageCount > 1 && <nav aria-label="Paginação de locações" className="flex flex-col gap-3 rounded-xl border border-purple-100 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-gray-500">Mostrando {page * pageSize + 1}–{Math.min((page + 1) * pageSize, totalCount)} de {totalCount} locações</p>
        <div className="flex items-center justify-between gap-2 sm:justify-end">
          <button type="button" onClick={() => onPageChange(page - 1)} disabled={page <= 0} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 disabled:opacity-40">Anterior</button>
          <span className="text-xs tabular-nums text-gray-500">Página {page + 1} de {pageCount}</span>
          <button type="button" onClick={() => onPageChange(page + 1)} disabled={page + 1 >= pageCount} className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-gray-700 disabled:opacity-40">Próxima</button>
        </div>
      </nav>}
    </section>
  );
}
