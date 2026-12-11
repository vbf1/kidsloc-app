'use client';
import { useEffect, useState } from 'react';
import type { FormEvent, HTMLInputTypeAttribute } from 'react';
import { FieldFeedback, FormFeedback } from './form-feedback';
import { formatCpfInput, formatPhoneInput } from '../lib/formatting';
import { formatCepInput, lookupCep } from '../lib/cep';
import { EMPTY_CUSTOMER, isValidCnpj, normalizeCnpj, normalizeCustomer, validateCustomer, type CustomerFieldErrors, type CustomerFormValues } from '../lib/customers';
type CustomerFormProps = {
  initialValues?: CustomerFormValues; draftKey?: string; saving: boolean; error: string; onCancel: () => void;
  onSubmit: (values: CustomerFormValues) => Promise<void>;
};
const inputClass = 'mt-1 block w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100 disabled:bg-gray-50';
const labelClass = 'block text-sm font-medium text-gray-700';
export function CustomerForm({ initialValues = EMPTY_CUSTOMER, draftKey, saving, error, onCancel, onSubmit }: CustomerFormProps) {
  const [values, setValues] = useState<CustomerFormValues>({ ...initialValues, phone: formatPhoneInput(initialValues.phone), cpf: formatCpfInput(initialValues.cpf) });
  const [fieldErrors, setFieldErrors] = useState<CustomerFieldErrors>({});
  const [street, setStreet] = useState(initialValues.address ?? '');
  const [number, setNumber] = useState('');
  const [complement, setComplement] = useState('');
  const [city, setCity] = useState((initialValues.city_state ?? '').split('/')[0] ?? '');
  const [state, setState] = useState((initialValues.city_state ?? '').split('/')[1] ?? '');
  const [cepLoading, setCepLoading] = useState(false);
  const [cepMessage, setCepMessage] = useState('');
  const [documentType, setDocumentType] = useState<'cpf' | 'cnpj'>(initialValues.cnpj ? 'cnpj' : 'cpf');
  const [draftLoaded, setDraftLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      try {
        if (draftKey) {
          const raw = window.localStorage.getItem(draftKey);
          if (raw) {
            const draft = JSON.parse(raw) as {
              values?: Partial<CustomerFormValues>; street?: string; number?: string;
              complement?: string; city?: string; state?: string; documentType?: 'cpf' | 'cnpj';
            };
            if (draft.values && typeof draft.values === 'object') {
              setValues((current) => ({ ...current, ...draft.values }));
            }
            if (typeof draft.street === 'string') setStreet(draft.street);
            if (typeof draft.number === 'string') setNumber(draft.number);
            if (typeof draft.complement === 'string') setComplement(draft.complement);
            if (typeof draft.city === 'string') setCity(draft.city);
            if (typeof draft.state === 'string') setState(draft.state);
            if (draft.documentType === 'cpf' || draft.documentType === 'cnpj') setDocumentType(draft.documentType);
          }
        }
      } catch {
        if (draftKey) {
          try { window.localStorage.removeItem(draftKey); } catch { /* storage may be unavailable */ }
        }
      } finally {
        if (active) setDraftLoaded(true);
      }
    }, 0);
    return () => { active = false; window.clearTimeout(timer); };
  }, [draftKey]);

  useEffect(() => {
    if (!draftKey || !draftLoaded) return;
    try {
      window.localStorage.setItem(draftKey, JSON.stringify({
        values, street, number, complement, city, state, documentType,
      }));
    } catch {
      // Keep the form usable even if browser storage is unavailable or full.
    }
  }, [city, complement, documentType, draftKey, draftLoaded, number, state, street, values]);

  const [pendingDocumentType, setPendingDocumentType] = useState<'cpf' | 'cnpj' | null>(null);
  const [cnpjLookupLoading, setCnpjLookupLoading] = useState(false);
  const [cnpjLookupMessage, setCnpjLookupMessage] = useState('');
  function updateField(field: keyof CustomerFormValues, value: string) {
    setValues((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  }
  function requestDocumentTypeChange(next: 'cpf' | 'cnpj') {
    if (next !== documentType) setPendingDocumentType(next);
  }
  function confirmDocumentTypeChange() {
    if (!pendingDocumentType || saving) return;
    setDocumentType(pendingDocumentType);
    setValues((current) => ({ ...current, cpf: '', cnpj: '', rg: '' }));
    setFieldErrors((current) => ({ ...current, cpf: undefined, cnpj: undefined, rg: undefined }));
    setPendingDocumentType(null);
  }
  async function lookupCustomerCep(value: string) {
    const digits = value.replace(/\D/g, '');
    if (digits.length !== 8) return;
    setCepLoading(true); setCepMessage('');
    try {
      const result = await lookupCep(digits);
      if (!result) { setCepMessage('CEP não encontrado. Confira o número ou preencha manualmente.'); return; }
      setStreet(result.street || street);
      setValues(current => ({ ...current, neighborhood: result.neighborhood || current.neighborhood, city_state: [result.city || city, result.state || state].filter(Boolean).join('/') }));
      setCity(result.city || city); setState(result.state || state);
      setCepMessage('Endereço localizado. Confira e informe o número e complemento.');
    } catch {
      setCepMessage('Não foi possível consultar o CEP agora. Preencha o endereço manualmente.');
    } finally { setCepLoading(false); }
  }
  async function lookupCnpj() {
    const cnpj = normalizeCnpj(values.cnpj);
    if (!isValidCnpj(cnpj)) {
      setFieldErrors((current) => ({ ...current, cnpj: 'Informe um CNPJ válido para consultar.' }));
      setCnpjLookupMessage('');
      return;
    }
    setCnpjLookupLoading(true);
    setCnpjLookupMessage('');
    setFieldErrors((current) => ({ ...current, cnpj: undefined }));
    try {
      const response = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${encodeURIComponent(cnpj)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 404) throw new Error('CNPJ não encontrado na base consultada. Confira o número ou preencha os dados manualmente.');
      if (response.status === 400) throw new Error('O CNPJ informado não foi aceito pela consulta. Confira os caracteres e tente novamente.');
      if (!response.ok) throw new Error('A consulta está temporariamente indisponível. Você pode preencher os dados manualmente.');
      const data = await response.json() as {
        razao_social?: string; nome_fantasia?: string; ddd_telefone_1?: string; ddd_telefone_2?: string;
        email?: string; cep?: string; logradouro?: string; numero?: string; complemento?: string;
        bairro?: string; municipio?: string; uf?: string; situacao_cadastral?: number | string;
      };
      const phone = data.ddd_telefone_1 || data.ddd_telefone_2 || '';
      setValues((current) => ({
        ...current,
        name: data.razao_social?.trim() || current.name,
        phone: phone ? formatPhoneInput(phone) : current.phone,
        email: data.email?.trim() || current.email,
        zip: data.cep?.replace(/\D/g, '') || current.zip,
        address: data.logradouro?.trim() || current.address,
        neighborhood: data.bairro?.trim() || current.neighborhood,
        city_state: [data.municipio, data.uf].filter(Boolean).join('/').trim() || current.city_state,
      }));
      if (data.logradouro) setStreet(data.logradouro.trim());
      if (data.numero) setNumber(data.numero.trim());
      if (data.complemento) setComplement(data.complemento.trim());
      if (data.municipio) setCity(data.municipio.trim());
      if (data.uf) setState(data.uf.trim().toUpperCase());
      setFieldErrors((current) => ({ ...current, name: undefined, phone: undefined, email: undefined, zip: undefined, address: undefined, neighborhood: undefined, city_state: undefined }));
      const status = data.situacao_cadastral ? ` Situação cadastral: ${data.situacao_cadastral}.` : '';
      setCnpjLookupMessage(`Dados da empresa carregados. Confira as informações antes de salvar.${status}`);
    } catch (lookupError) {
      setCnpjLookupMessage(lookupError instanceof Error ? lookupError.message : 'Não foi possível consultar o CNPJ. Preencha os dados manualmente.');
    } finally {
      setCnpjLookupLoading(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const address = [street.trim(), number.trim(), complement.trim()].filter(Boolean).join(', ');
    const errors = validateCustomer({ ...values, address, city_state: [city.trim(), state.trim().toUpperCase()].filter(Boolean).join('/') });
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    await onSubmit(normalizeCustomer({ ...values, address, city_state: [city.trim(), state.trim().toUpperCase()].filter(Boolean).join('/') }));
  }
  function field(name: keyof CustomerFormValues, label: string, placeholder: string,
    options: { required?: boolean; maxLength?: number; type?: HTMLInputTypeAttribute } = {}) {
    const errorId = 'customer-' + name + '-error';
    return (
      <label className={labelClass}>
        {label}{options.required ? ' *' : ''}
        <input id={'customer-' + name} name={name} required={options.required}
          maxLength={name === 'phone' ? 16 : (name === 'cpf' ? 14 : options.maxLength)} className={inputClass} value={values[name]}
          type={name === 'phone' ? 'tel' : (options.type ?? 'text')} inputMode={name === 'phone' ? 'tel' : undefined}
          onChange={(event) => updateField(name, name === 'phone' ? formatPhoneInput(event.target.value) : (name === 'cpf' ? formatCpfInput(event.target.value) : event.target.value))} placeholder={placeholder}
          aria-invalid={Boolean(fieldErrors[name])} aria-describedby={fieldErrors[name] ? errorId : undefined} disabled={saving} />
        {fieldErrors[name] && <FieldFeedback id={errorId}>{fieldErrors[name]}</FieldFeedback>}
      </label>
    );
  }
  return (
    <>
    <form noValidate onSubmit={submit} className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-gray-900">{initialValues.name ? 'Editar cliente' : 'Novo cliente'}</h2>
        <p className="mt-1 text-sm text-gray-500">Preencha os dados do cliente. Somente o nome é obrigatório.</p>
      </div>
      <fieldset className="space-y-2" disabled={saving}>
        <legend className={labelClass}>Tipo de pessoa</legend>
        <div role="group" aria-label="Tipo de pessoa" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <button type="button" aria-pressed={documentType === 'cpf'} onClick={() => requestDocumentTypeChange('cpf')}
            className={`flex min-h-12 items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#8054d8] focus:ring-offset-2 ${documentType === 'cpf' ? 'border-[#8054d8] bg-purple-50 text-[#6840bd]' : 'border-gray-200 bg-white text-gray-700 hover:border-purple-200 hover:bg-purple-50/50'}`}>
            <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${documentType === 'cpf' ? 'border-[#8054d8]' : 'border-gray-300'}`}>
              {documentType === 'cpf' && <span className="h-2.5 w-2.5 rounded-full bg-[#8054d8]" />}
            </span>
            <span><span className="block">Pessoa física</span><span className="mt-0.5 block text-xs font-normal opacity-75">CPF</span></span>
          </button>
          <button type="button" aria-pressed={documentType === 'cnpj'} onClick={() => requestDocumentTypeChange('cnpj')}
            className={`flex min-h-12 items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-semibold transition focus:outline-none focus:ring-2 focus:ring-[#8054d8] focus:ring-offset-2 ${documentType === 'cnpj' ? 'border-[#8054d8] bg-purple-50 text-[#6840bd]' : 'border-gray-200 bg-white text-gray-700 hover:border-purple-200 hover:bg-purple-50/50'}`}>
            <span aria-hidden="true" className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${documentType === 'cnpj' ? 'border-[#8054d8]' : 'border-gray-300'}`}>
              {documentType === 'cnpj' && <span className="h-2.5 w-2.5 rounded-full bg-[#8054d8]" />}
            </span>
            <span><span className="block">Pessoa jurídica</span><span className="mt-0.5 block text-xs font-normal opacity-75">CNPJ</span></span>
          </button>
        </div>
      </fieldset>
      <section aria-labelledby="customer-personal-heading">
        <h3 id="customer-personal-heading" className="mb-3 text-sm font-bold uppercase tracking-wide text-[#6840bd]">Dados pessoais</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {field('name', documentType === 'cnpj' ? 'Razão social' : 'Nome completo', documentType === 'cnpj' ? 'Razão social da empresa' : 'Nome do cliente', { required: true, maxLength: 160 })}
          {field('phone', 'Telefone / WhatsApp', '(31) 99999-9999', { maxLength: 30 })}
          {field('email', 'E-mail', 'cliente@exemplo.com', { type: 'email', maxLength: 254 })}
          {documentType === 'cpf'
            ? <>{field('cpf', 'CPF', '000.000.000-00', { maxLength: 14 })}{field('rg', 'RG', 'Documento de identidade', { maxLength: 30 })}</>
            : <label className={labelClass}>CNPJ
              <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                <input id="customer-cnpj" name="cnpj" type="text" inputMode="text" autoCapitalize="characters"
                  maxLength={18} className={`${inputClass} mt-0 min-w-0 sm:flex-1`} value={values.cnpj}
                  onChange={(event) => { updateField('cnpj', event.target.value); setCnpjLookupMessage(''); }}
                  placeholder="00.000.000/0000-00" aria-invalid={Boolean(fieldErrors.cnpj)}
                  aria-describedby={fieldErrors.cnpj ? 'customer-cnpj-error' : 'customer-cnpj-help'} disabled={saving || cnpjLookupLoading} />
                <button type="button" onClick={lookupCnpj} disabled={saving || cnpjLookupLoading || !values.cnpj.trim()}
                  className="rounded-xl bg-[#8054d8] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#6e43c4] disabled:cursor-not-allowed disabled:opacity-50 sm:mt-0 sm:whitespace-nowrap">
                  {cnpjLookupLoading ? 'Consultando...' : 'Consultar CNPJ'}
                </button>
              </div>
              {fieldErrors.cnpj && <FieldFeedback id="customer-cnpj-error">{fieldErrors.cnpj}</FieldFeedback>}
              {!fieldErrors.cnpj && <p id="customer-cnpj-help" className="mt-1 text-xs text-gray-500">Consulte para preencher automaticamente os dados da empresa.</p>}
              {cnpjLookupMessage && <p role="status" aria-live="polite" className={`mt-2 rounded-lg px-3 py-2 text-xs leading-5 ${cnpjLookupMessage.startsWith('Dados da empresa') ? 'bg-green-50 text-green-800' : 'bg-amber-50 text-amber-800'}`}>{cnpjLookupMessage}</p>}
            </label>}
        </div>
      </section>
      <section aria-labelledby="customer-address-heading">
        <h3 id="customer-address-heading" className="mb-3 text-sm font-bold uppercase tracking-wide text-[#6840bd]">Endereço</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={labelClass}>CEP
            <input inputMode="numeric" maxLength={9} className={inputClass} value={formatCepInput(values.zip)}
              onChange={event => { const zip = formatCepInput(event.target.value); updateField('zip', zip); if (zip.replace(/\D/g, '').length === 8) void lookupCustomerCep(zip); }}
              placeholder="00000-000" disabled={saving || cepLoading} />
            {cepLoading && <span className="mt-1 block text-xs text-gray-500">Buscando endereço...</span>}
            {cepMessage && <span role="status" className="mt-1 block text-xs text-gray-500">{cepMessage}</span>}
            {fieldErrors.zip && <FieldFeedback id="customer-zip-error">{fieldErrors.zip}</FieldFeedback>}
          </label>
          <label className={labelClass}>Rua / Avenida
            <input maxLength={250} className={inputClass} value={street} onChange={event => setStreet(event.target.value)} placeholder="Rua ou avenida" disabled={saving}/>
          </label>
          <label className={labelClass}>Número
            <input maxLength={20} className={inputClass} value={number} onChange={event => setNumber(event.target.value)} placeholder="Número ou s/n" disabled={saving}/>
          </label>
          <label className={labelClass}>Complemento
            <input maxLength={100} className={inputClass} value={complement} onChange={event => setComplement(event.target.value)} placeholder="Apartamento, bloco..." disabled={saving}/>
          </label>
          {field('neighborhood', 'Bairro', 'Bairro', { maxLength: 120 })}
          <label className={labelClass}>Cidade
            <input maxLength={100} className={inputClass} value={city} onChange={event => setCity(event.target.value)} placeholder="Cidade" disabled={saving}/>
          </label>
          <label className={labelClass}>Estado (UF)
            <input maxLength={2} className={inputClass} value={state} onChange={event => setState(event.target.value.toUpperCase())} placeholder="MG" disabled={saving}/>
          </label>
        </div>
      </section>
      <section>
        <label className={labelClass} htmlFor="customer-notes">Observações
          <textarea id="customer-notes" name="notes" rows={3} maxLength={2000} className={inputClass}
            value={values.notes} onChange={(event) => updateField('notes', event.target.value)}
            placeholder="Informações adicionais sobre o cliente" aria-invalid={Boolean(fieldErrors.notes)}
            aria-describedby={fieldErrors.notes ? 'customer-notes-error' : undefined} disabled={saving} />
          {fieldErrors.notes && <FieldFeedback id="customer-notes-error">{fieldErrors.notes}</FieldFeedback>}
        </label>
      </section>
      {error && <FormFeedback>{error}</FormFeedback>}
      <div className="flex flex-col-reverse gap-3 border-t border-gray-100 pt-4 sm:flex-row sm:justify-end">
        <button type="button" onClick={onCancel} disabled={saving} className="rounded-xl border border-gray-200 px-5 py-3 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:opacity-50">Cancelar</button>
        <button type="submit" disabled={saving} className="rounded-xl bg-[#8054d8] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#6e43c4] disabled:cursor-not-allowed disabled:opacity-50">{saving ? 'Salvando...' : 'Salvar cliente'}</button>
      </div>
    </form>
    {pendingDocumentType && (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
        onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) setPendingDocumentType(null); }}>
        <section role="alertdialog" aria-modal="true" aria-labelledby="change-person-type-title"
          aria-describedby="change-person-type-description"
          className="w-full max-w-md rounded-2xl border border-purple-100 bg-white p-6 shadow-2xl sm:p-7">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-purple-100 text-xl font-bold text-[#6840bd]" aria-hidden="true">?</div>
          <h2 id="change-person-type-title" className="text-xl font-bold tracking-tight text-gray-900">Alterar tipo de pessoa?</h2>
          <p id="change-person-type-description" className="mt-2 text-sm leading-6 text-gray-600">
            Ao mudar para <strong className="font-semibold text-gray-900">{pendingDocumentType === 'cnpj' ? 'Pessoa jurídica (CNPJ)' : 'Pessoa física (CPF)'}</strong>,
            os documentos preenchidos atualmente (CPF, CNPJ e RG) serão apagados. O nome informado será mantido; confira se ele corresponde a {pendingDocumentType === 'cnpj' ? 'razão social' : 'nome completo'}.
          </p>
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button type="button" disabled={saving} onClick={() => setPendingDocumentType(null)}
              className="rounded-xl border border-gray-200 bg-white px-5 py-3 text-sm font-semibold text-gray-700 transition hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-60">Cancelar</button>
            <button type="button" disabled={saving} onClick={confirmDocumentTypeChange}
              className="rounded-xl bg-[#8054d8] px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#6e43c4] disabled:cursor-not-allowed disabled:opacity-60">Confirmar alteração</button>
          </div>
        </section>
      </div>
    )}
    </>
  );
}
