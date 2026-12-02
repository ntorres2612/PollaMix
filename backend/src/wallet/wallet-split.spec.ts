import { planDebit } from './wallet-split';

describe('planDebit', () => {
  const prizes = [
    { tournamentId: 2, entryId: 20, balanceCents: 267 },
    { tournamentId: 1, entryId: 10, balanceCents: 700 },
  ];

  it('takes recharge credit before prize balance', () => {
    expect(planDebit({
      amountCents: 150,
      creditCents: 100,
      prizes,
    })).toEqual({
      fromCreditCents: 100,
      payouts: [{ tournamentId: 1, entryId: 10, cents: 50 }],
    });
  });

  it('rejects an amount above the available balance', () => {
    expect(planDebit({
      amountCents: 1200,
      creditCents: 100,
      prizes,
    })).toBeNull();
  });

  it('uses the full prize when the amount matches it', () => {
    expect(planDebit({
      amountCents: 267,
      creditCents: 0,
      prizes: [prizes[0]],
    })).toEqual({
      fromCreditCents: 0,
      payouts: [{ tournamentId: 2, entryId: 20, cents: 267 }],
    });
  });
});
