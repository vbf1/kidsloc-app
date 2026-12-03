export type CustomerRecord = {
  id: string; company_id: string; name: string; phone: string | null; email: string | null;
  address: string | null; notes: string | null; created_at: string; updated_at: string;
  cpf: string | null; cnpj: string | null; rg: string | null; zip: string | null; neighborhood: string | null; city_state: string | null;
};
export type CustomerFormValues = {
  name: string; phone: string; email: string; cpf: string; cnpj: string; rg: string; zip: string;
  address: string; neighborhood: string; city_state: string; notes: string;
};
export type CustomerFieldErrors = Partial<Record<keyof CustomerFormValues, string>>;
export const EMPTY_CUSTOMER: CustomerFormValues = {
  name: '', phone: '', email: '', cpf: '', cnpj: '', rg: '', zip: '', address: '', neighborhood: '', city_state: '', notes: '',
};
export const CUSTOMER_PAGE_SIZE = 25;
export function onlyDigits(value: string): string { return value.replace(/\D/g, ''); }
export function normalizeCnpj(value: string): string { return value.toUpperCase().replace(/[^0-9A-Z]/g, ''); }
export function normalizeCustomer(values: CustomerFormValues): CustomerFormValues {
  return {
    name: values.name.trim().replace(/\s+/g, ' '), phone: onlyDigits(values.phone),
    email: values.email.trim().toLowerCase(), cpf: onlyDigits(values.cpf), cnpj: normalizeCnpj(values.cnpj), rg: values.rg.trim(),
    zip: onlyDigits(values.zip), address: values.address.trim(), neighborhood: values.neighborhood.trim(),
    city_state: values.city_state.trim(), notes: values.notes.trim(),
  };
}
export function isValidCpf(value: string): boolean {
  const cpf = onlyDigits(value);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const calculateDigit = (base: string, factor: number) => {
    let total = 0;
    for (const character of base) { total += Number(character) * factor; factor -= 1; }
    const remainder = (total * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  return calculateDigit(cpf.slice(0, 9), 10) === Number(cpf[9])
    && calculateDigit(cpf.slice(0, 10), 11) === Number(cpf[10]);
}
export function isValidCnpj(value: string): boolean {
  const cnpj = normalizeCnpj(value);
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj) || /^(.)\\1{13}$/.test(cnpj)) return false;
  // Receita Federal: cada caractere da base vale seu código ASCII menos 48.
  const digit = (base: string, weights: number[]) => {
    const total = [...base].reduce((sum, char, index) => sum + (char.charCodeAt(0) - 48) * weights[index], 0);
    const remainder = total % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const first = digit(cnpj.slice(0, 12), [5,4,3,2,9,8,7,6,5,4,3,2]);
  const second = digit(cnpj.slice(0, 12) + first, [6,5,4,3,2,9,8,7,6,5,4,3,2]);
  return first === Number(cnpj[12]) && second === Number(cnpj[13]);
}
export function validateCustomer(values: CustomerFormValues): CustomerFieldErrors {
  const normalized = normalizeCustomer(values);
  const errors: CustomerFieldErrors = {};
  if (normalized.name.length < 2 || normalized.name.length > 160) errors.name = 'Informe um nome entre 2 e 160 caracteres.';
  if (normalized.phone.length > 20) errors.phone = 'O telefone deve ter no máximo 20 números.';
  if (normalized.email && (normalized.email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.email))) errors.email = 'Informe um e-mail válido.';
  if (normalized.cpf && !isValidCpf(normalized.cpf)) errors.cpf = 'Confira o CPF informado.';
  if (normalized.cnpj && !isValidCnpj(normalized.cnpj)) errors.cnpj = 'Confira o CNPJ informado.';
  if (normalized.rg.length > 30) errors.rg = 'O RG deve ter no máximo 30 caracteres.';
  if (normalized.zip && normalized.zip.length !== 8) errors.zip = 'O CEP deve conter 8 números.';
  if (normalized.address.length > 300) errors.address = 'O endereço deve ter no máximo 300 caracteres.';
  if (normalized.neighborhood.length > 120) errors.neighborhood = 'O bairro deve ter no máximo 120 caracteres.';
  if (normalized.city_state.length > 120) errors.city_state = 'A cidade/UF deve ter no máximo 120 caracteres.';
  if (normalized.notes.length > 2000) errors.notes = 'As observações devem ter no máximo 2.000 caracteres.';
  return errors;
}
export function buildCustomerSearchFilter(search: string): string | null {
  const term = search.trim();
  if (!term) return null;
  const escaped = term.replace(/\\/g, '\\\\').replace(/[%_]/g, '\\$&').replace(/"/g, '\\"');
  const pattern = '"%' + escaped + '%"';
  const filters = ['name', 'phone', 'email', 'cpf', 'cnpj'].map((column) => column + '.ilike.' + pattern);
  const numericTerm = onlyDigits(term);
  if (numericTerm && numericTerm !== term) {
    filters.push('phone.ilike."%' + numericTerm + '%"');
    filters.push('cpf.ilike."%' + numericTerm + '%"');
    filters.push('cnpj.ilike."%' + numericTerm + '%"');
  }
  return filters.join(',');
}

export function normalizeCustomerSearchText(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');
}
export function matchesCustomerSearch(customer: CustomerRecord, search: string): boolean {
  const term = normalizeCustomerSearchText(search.trim());
  if (!term) return true;
  const textFields = [customer.name, customer.phone, customer.email, customer.cpf, customer.cnpj, customer.rg,
    customer.address, customer.neighborhood, customer.city_state, customer.zip, customer.notes];
  if (textFields.some((value) => value !== null && normalizeCustomerSearchText(value).includes(term))) return true;
  const numericTerm = onlyDigits(search);
  return Boolean(numericTerm) && [customer.phone, customer.cpf, customer.cnpj, customer.zip]
    .some((value) => value !== null && onlyDigits(value).includes(numericTerm));
}
