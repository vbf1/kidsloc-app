export function onlyPhoneDigits(value: string): string {
  return value.replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11);
}

/** Máscara de telefone brasileiro: (DD) 9999-9999 ou (DD) 99999-9999. */
export function formatPhoneInput(value: string): string {
  const digits = onlyPhoneDigits(value);
  if (!digits) return '';
  const area = digits.slice(0, 2);
  const number = digits.slice(2);
  if (digits.length <= 2) return `(${digits}`;
  if (number.length <= 4) return `(${area}) ${number}`;
  if (digits.length <= 10) return `(${area}) ${number.slice(0, 4)}-${number.slice(4)}`;
  return `(${area}) ${number.slice(0, 5)}-${number.slice(5)}`;
}

export function formatPhoneDisplay(value: string | null | undefined): string {
  if (!value?.trim()) return 'Não informado';
  const digits = onlyPhoneDigits(value);
  if (digits.length < 10) return value;
  return formatPhoneInput(digits);
}

/** Converte datas ISO sem deslocamento de fuso horário. */
export function formatDateBR(value: string | null | undefined, fallback = '—'): string {
  if (!value) return fallback;
  const datePart = value.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);
  if (!match) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? fallback : new Intl.DateTimeFormat('pt-BR').format(date);
  }
  const [, year, month, day] = match;
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  if (date.getFullYear() !== Number(year) || date.getMonth() !== Number(month) - 1 || date.getDate() !== Number(day)) return fallback;
  return `${day}/${month}/${year}`;
}

export function formatDateTimeBR(value: string | null | undefined, fallback = '—'): string {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? fallback
    : new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(date);
}

/** Mantém apenas os 11 dígitos do CPF. */
export function onlyCpfDigits(value: string): string {
  return value.replace(/\D/g, '').slice(0, 11);
}

/** Máscara progressiva de CPF: 000.000.000-00. */
export function formatCpfInput(value: string): string {
  const digits = onlyCpfDigits(value);
  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length <= 9) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}


/** Formata CPF completo para leitura em documentos e contratos. */
export function formatCpfDisplay(value: string | null | undefined): string {
  if (!value?.trim()) return 'Não informado';
  const digits = value.replace(/\\D/g, '');
  if (digits.length !== 11) return value;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

/** Formata CNPJ completo para leitura em documentos e contratos. */
export function formatCnpjDisplay(value: string | null | undefined): string {
  if (!value?.trim()) return 'Não informado';
  const digits = value.replace(/\\D/g, '');
  if (digits.length !== 14) return value;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
}
