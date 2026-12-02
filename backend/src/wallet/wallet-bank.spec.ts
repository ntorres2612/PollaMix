import { readBankDestination, readOnepayPayout, walletBankAmountMatches } from './wallet-bank';

describe('abono y cuenta del saldo', () => {
  it('acepta el mismo valor en dólares o su equivalente en pesos', () => {
    expect(walletBankAmountMatches(10, 10)).toBe(true);
    expect(walletBankAmountMatches(0.5, 0.5)).toBe(true);
    expect(walletBankAmountMatches(1663, 0.5)).toBe(true);
    expect(walletBankAmountMatches(16000, 0.5)).toBe(false);
  });

  it('pide una cuenta bancaria completa para retirar', () => {
    expect(readBankDestination({
      method: 'breb',
      account: '@jugador123',
      holder: 'Ana Gómez',
    })).toEqual({
      method: 'BREB',
      account: '@jugador123',
      holder: 'Ana Gómez',
    });
    expect(readBankDestination({
      method: 'ACH',
      account: '12',
      holder: 'Ana Gómez',
    })).toBeNull();
  });

  it('acepta Turbo y ACH de OnePay cuando traen banco y documento', () => {
    expect(readOnepayPayout({
      method: 'TURBO',
      account: '1234567890',
      holder: 'Ana Gómez',
      bankId: '9957817c-f17e-472b-b531-e3d1490bf757',
      accountSubtype: 'SAVINGS',
      documentType: 'CC',
      documentNumber: '1234567890',
    })?.method).toBe('TURBO');
    expect(readOnepayPayout({
      method: 'ACH',
      account: '1234567890',
      holder: 'Ana Gómez',
    })).toBeNull();
  });
});
