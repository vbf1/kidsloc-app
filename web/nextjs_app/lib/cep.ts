export type CepAddress = {
  street: string;
  neighborhood: string;
  city: string;
  state: string;
  complement: string;
};

export function onlyCepDigits(value: string): string {
  return value.replace(/\\D/g, '').slice(0, 8);
}

export function formatCepInput(value: string): string {
  const digits = onlyCepDigits(value);
  return digits.length > 5 ? digits.slice(0, 5) + '-' + digits.slice(5) : digits;
}

/** Consulta CEP na BrasilAPI. Retorna null quando inválido ou não encontrado. */
export async function lookupCep(value: string): Promise<CepAddress | null> {
  const cep = onlyCepDigits(value);
  if (cep.length !== 8) return null;
  const response = await fetch(`https://brasilapi.com.br/api/cep/v1/${cep}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(12000),
  });
  if (response.status === 404 || response.status === 400) return null;
  if (!response.ok) throw new Error('Consulta de CEP temporariamente indisponível.');
  const data = await response.json() as {
    street?: string; neighborhood?: string; city?: string; state?: string; service?: string;
  };
  return {
    street: data.street?.trim() ?? '',
    neighborhood: data.neighborhood?.trim() ?? '',
    city: data.city?.trim() ?? '',
    state: data.state?.trim().toUpperCase() ?? '',
    complement: '',
  };
}
