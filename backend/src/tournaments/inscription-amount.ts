export function inscriptionIsValid(amount: number, currency: string) {
  if (!Number.isFinite(amount) || amount <= 0) return false;
  if (currency === 'USD') {
    const cents = Math.round(amount * 100);
    return cents > 0 && Math.abs(amount * 100 - cents) < 1e-6;
  }
  return Number.isSafeInteger(amount);
}

export function isLedgerAmount(amount: number) {
  if (!Number.isFinite(amount) || amount < 0) return false;
  if (Number.isSafeInteger(amount)) return true;
  const cents = Math.round(amount * 100);
  return Math.abs(amount * 100 - cents) < 1e-6;
}
