import { describe, expect, it } from 'vitest';
import { contractPaymentSplit } from '../lib/contract-payment-split';

describe('contract payment split', () => {
  it('uses the configured percentage when the stored amount is zero', () => {
    expect(contractPaymentSplit({
      template_version: 3,
      rental: { total_amount: 500, deposit_amount: 0, deposit_percentage: 25 },
    })).toEqual({
      signalAmount: 125,
      balanceAmount: 375,
      signalPercentage: 25,
      balancePercentage: 75,
    });
  });

  it('prefers the stored signal amount when it is positive', () => {
    expect(contractPaymentSplit({
      template_version: 3,
      rental: { total_amount: 500, deposit_amount: 100, deposit_percentage: 25 },
    }).signalAmount).toBe(100);
  });

  it('supports an explicitly configured zero-percent signal', () => {
    expect(contractPaymentSplit({
      template_version: 3,
      rental: { total_amount: 500, deposit_amount: 0, deposit_percentage: 0 },
    })).toMatchObject({ signalAmount: 0, balanceAmount: 500, signalPercentage: 0, balancePercentage: 100 });
  });

  it('keeps the original 30/70 split for legacy contract snapshots', () => {
    expect(contractPaymentSplit({
      template_version: 2,
      rental: { total_amount: 500, deposit_amount: 90, deposit_percentage: 18 },
    })).toMatchObject({ signalAmount: 150, balanceAmount: 350, signalPercentage: 30, balancePercentage: 70 });
  });

  it('rounds to cents and never exceeds the rental total', () => {
    expect(contractPaymentSplit({
      template_version: 3,
      rental: { total_amount: 333.33, deposit_amount: 0, deposit_percentage: 30 },
    })).toMatchObject({ signalAmount: 100, balanceAmount: 233.33 });
  });
});
