'use client';
import { useState } from 'react';
import type { FormEvent, HTMLInputTypeAttribute } from 'react';
import { FieldFeedback, FormFeedback } from './form-feedback';
import { EMPTY_CUSTOMER, normalizeCustomer, validateCustomer, type CustomerFieldErrors, type CustomerFormValues } from '../lib/customers';
type CustomerFormProps = {
  initialValues?: CustomerFormValues; saving: boolean; error: string; onCancel: () => void;
  onSubmit: (values: CustomerFormValues) => Promise<void>;
};
const inputClass = 'mt-1 block w-full rounded-xl border border-gray-200 bg-white px-3 py-3 text-sm text-gray-900 outline-none transition placeholder:text-gray-400 focus:border-[#8054d8] focus:ring-2 focus:ring-purple-100 disabled:bg-gray-50';
const labelClass = 'block text-sm font-medium text-gray-700';
export function CustomerForm({ initialValues = EMPTY_CUSTOMER, saving, error, onCancel, onSubmit }: CustomerFormProps) {
  const [values, setValues] = useState<CustomerFormValues>({ ...initialValues });
  const [fieldErrors, setFieldErrors] = useState<CustomerFieldErrors>({});
  const [documentType, setDocumentType] = useState<'cpf' | 'cnpj'>(initialValues.cnpj ? 'cnpj' : 'cpf');
  const [pendingDocumentType, setPendingDocumentType] = useState<'cpf' | 'cnpj' | null>(null);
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
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errors = validateCustomer(values);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;
    await onSubmit(normalizeCustomer(values));
  }
  function field(name: keyof CustomerFormValues, label: string, placeholder: string,
    options: { required?: boolean; maxLength?: number; type?: HTMLInputTypeAttribute } = {}) {
    const errorId = 'customer-' + name + '-error';
    return (
      <label className={labelClass}>
        {label}{options.required ? ' *' : ''}
        <input id={'customer-' + name} name={name} type={options.type ?? 'text'} required={options.required}
          maxLength={options.maxLength} className={inputClass} value={values[name]}
          onChange={(event) => updateField(name, event.target.value)} placeholder={placeholder}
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
            : field('cnpj', 'CNPJ', '00.000.000/0000-00', { maxLength: 18 })}
        </div>
      </section>
      <section aria-labelledby="customer-address-heading">
        <h3 id="customer-address-heading" className="mb-3 text-sm font-bold uppercase tracking-wide text-[#6840bd]">Endereço</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          {field('zip', 'CEP', '00000-000', { maxLength: 12 })}
          {field('address', 'Endereço e número', 'Rua, avenida, número e complemento', { maxLength: 300 })}
          {field('neighborhood', 'Bairro', 'Bairro', { maxLength: 120 })}
          {field('city_state', 'Cidade / UF', 'Ex.: Belo Horizonte/MG', { maxLength: 120 })}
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
