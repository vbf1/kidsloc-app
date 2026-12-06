export const formatPortalCurrency = (value: number) =>
  new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value);

export function formatPortalDate(value: string) {
  if (!value) return '—';
  const [year, month, day] = value.slice(0, 10).split('-').map(Number);
  return year && month && day
    ? new Intl.DateTimeFormat('pt-BR').format(new Date(year, month - 1, day))
    : value;
}

export function portalStatusLabel(value: string) {
  const labels: Record<string, string> = {
    pending: 'Pendente',
    confirmed: 'Confirmada',
    ongoing: 'Em andamento',
    completed: 'Concluída',
    cancelled: 'Cancelada',
  };
  return labels[value] ?? 'Em atualização';
}

export function normalizePortalWhatsAppPhone(value: string) {
  let digits = value.replace(/\\D/g, '');
  if (digits.length === 10 || digits.length === 11) digits = '55' + digits;
  return digits.length >= 12 && digits.length <= 13 ? digits : '';
}
