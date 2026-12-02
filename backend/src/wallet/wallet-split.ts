export type PrizeSlice = {
  tournamentId: number;
  entryId: number;
  balanceCents: number;
};

export type DebitPlan = {
  fromCreditCents: number;
  payouts: Array<{
    tournamentId: number;
    entryId: number;
    cents: number;
  }>;
};

export function planDebit(input: {
  amountCents: number;
  creditCents: number;
  prizes: PrizeSlice[];
}): DebitPlan | null {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
    return null;
  }

  const credit = Number.isSafeInteger(input.creditCents)
    ? Math.max(0, input.creditCents)
    : 0;
  const ordered = [...input.prizes]
    .filter((prize) =>
      Number.isSafeInteger(prize.tournamentId) &&
      prize.tournamentId > 0 &&
      Number.isSafeInteger(prize.entryId) &&
      prize.entryId > 0 &&
      Number.isSafeInteger(prize.balanceCents) &&
      prize.balanceCents > 0,
    )
    .sort((left, right) =>
      left.tournamentId - right.tournamentId || left.entryId - right.entryId,
    );
  const prizeTotal = ordered.reduce((sum, prize) => sum + prize.balanceCents, 0);

  if (input.amountCents > credit + prizeTotal) return null;

  const fromCreditCents = Math.min(credit, input.amountCents);
  let remaining = input.amountCents - fromCreditCents;
  const payouts: DebitPlan['payouts'] = [];

  for (const prize of ordered) {
    if (remaining <= 0) break;
    const cents = Math.min(prize.balanceCents, remaining);
    payouts.push({
      tournamentId: prize.tournamentId,
      entryId: prize.entryId,
      cents,
    });
    remaining -= cents;
  }

  if (remaining > 0) return null;

  return { fromCreditCents, payouts };
}
