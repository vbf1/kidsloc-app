export type ContractPaymentSplitInput = {
  template_version?: number;
  rental?: {
    total_amount?: number | string | null;
    deposit_amount?: number | string | null;
    deposit_percentage?: number | string | null;
  } | null;
};

export function contractPaymentSplit(snapshot: ContractPaymentSplitInput) {
  const rental = snapshot.rental ?? {};
  const total = Math.max(0, Number(rental.total_amount ?? 0));
  const amount = rental.deposit_amount == null ? null : Number(rental.deposit_amount);
  const percentage = rental.deposit_percentage == null ? null : Number(rental.deposit_percentage);
  const candidate = snapshot.template_version === 3
    ? amount !== null && amount > 0
      ? amount
      : percentage !== null
        ? total * percentage / 100
        : amount !== null
          ? amount
          : total * 0.30
    : total * 0.30;
  const signalAmount = Math.round(Math.min(total, Math.max(0, candidate)) * 100) / 100;
  const balanceAmount = Math.round(Math.max(0, total - signalAmount) * 100) / 100;
  const signalPercentage = total > 0 ? signalAmount / total * 100 : 0;
  return {
    signalAmount,
    balanceAmount,
    signalPercentage,
    balancePercentage: Math.max(0, 100 - signalPercentage),
  };
}
