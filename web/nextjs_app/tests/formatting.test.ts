import { describe, expect, it } from 'vitest';
import { formatCpfInput, onlyCpfDigits, formatDateBR, formatDateTimeBR, formatPhoneDisplay, formatPhoneInput } from '../lib/formatting';
import { formatCepInput, onlyCepDigits } from '../lib/cep';

describe('Brazilian formatting', () => {
  it('formats mobile and landline phone numbers while typing', () => {
    expect(formatPhoneInput('31999998888')).toBe('(31) 99999-8888');
    expect(formatPhoneInput('3133334444')).toBe('(31) 3333-4444');
    expect(formatPhoneInput('+55 31 99999-8888')).toBe('(31) 99999-8888');
  });

  it('formats stored phone numbers for display', () => {
    expect(formatPhoneDisplay('31999998888')).toBe('(31) 99999-8888');
    expect(formatPhoneDisplay(null)).toBe('Não informado');
  });

  it('formats ISO calendar dates without timezone shifts', () => {
    expect(formatDateBR('2026-12-03')).toBe('03/12/2026');
    expect(formatDateBR('2026-12-03T00:00:00.000Z')).toBe('03/12/2026');
    expect(formatDateBR('invalid')).toBe('—');
  });

  it('formats Brazilian CEP values and keeps only eight digits', () => {
    expect(formatCepInput('30110100')).toBe('30110-100');
    expect(formatCepInput('30.110-100')).toBe('30110-100');
    expect(onlyCepDigits('30.110-100')).toBe('30110100');
  });

  it('formats Brazilian CPF values progressively and strips punctuation for storage', () => {\n    expect(formatCpfInput('12345678901')).toBe('123.456.789-01');\n    expect(formatCpfInput('123.456.789-01')).toBe('123.456.789-01');\n    expect(onlyCpfDigits('123.456.789-01')).toBe('12345678901');\n  });\n\n  it('formats date and time values for display', () => {
    expect(formatDateTimeBR('invalid')).toBe('—');
    expect(formatDateTimeBR(null)).toBe('—');
  });
});
