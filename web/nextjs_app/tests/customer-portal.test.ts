import { describe, expect, it } from 'vitest';
import {
  formatPortalCurrency, formatPortalDate, normalizePortalWhatsAppPhone, portalStatusLabel,
} from '../lib/customer-portal';

describe('customer portal formatting', () => {
  it('formats currency in Brazilian reais', () => {
    expect(formatPortalCurrency(1250.5)).toContain('1.250,50');
  });

  it('formats date-only values without timezone shifts', () => {
    expect(formatPortalDate('2026-12-06')).toBe('06/12/2026');
    expect(formatPortalDate('')).toBe('—');
  });

  it('maps rental statuses to customer-friendly Portuguese labels', () => {
    expect(portalStatusLabel('confirmed')).toBe('Confirmada');
    expect(portalStatusLabel('unknown')).toBe('Em atualização');
  });

  it('normalizes Brazilian phone numbers for WhatsApp and rejects invalid lengths', () => {
    expect(normalizePortalWhatsAppPhone('(31) 99999-9999')).toBe('5531999999999');
    expect(normalizePortalWhatsAppPhone('3199999999')).toBe('553199999999');
    expect(normalizePortalWhatsAppPhone('123')).toBe('');
  });
});
