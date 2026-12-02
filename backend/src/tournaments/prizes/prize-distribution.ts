export interface PrizeCandidate {
  userId: number;
  entryId?: number;
  points: number;
}

export interface PrizeWinner {
  userId: number;
  entryId?: number;
  points: number;
  position: number;
  amountCOP: number;
}

export interface PrizeDistribution {
  currency: 'COP';
  revenueCOP: number;
  prizePoolCOP: number;
  profitCOP: number;
  firstCOP: number;
  secondCOP: number;
  thirdCOP: number;
  allocatedCOP: number;
  undistributedCOP: number;
  winners: PrizeWinner[];
}

export function splitEqualShares(total: number, count: number): number[] {
  const cents = Math.round(total * 100);
  const base = Math.floor(cents / count);
  const remainder = cents % count;
  return Array.from(
    { length: count },
    (_, index) => (base + (index < remainder ? 1 : 0)) / 100,
  );
}

export function equalizeTiedShares<T extends PrizeWinner>(winners: T[]): T[] {
  const cursor = new Map<number, number>();
  const shares = new Map<number, number[]>();

  for (const position of new Set(winners.map((winner) => winner.position))) {
    const group = winners.filter((winner) => winner.position === position);
    const total = group.reduce((sum, winner) => sum + winner.amountCOP, 0);
    shares.set(position, splitEqualShares(total, group.length));
  }

  return winners.map((winner) => {
    const index = cursor.get(winner.position) ?? 0;
    cursor.set(winner.position, index + 1);
    return {
      ...winner,
      amountCOP: shares.get(winner.position)?.[index] ?? winner.amountCOP,
    };
  });
}

export function scalePrizeDistribution(
  distribution: PrizeDistribution,
  units: number,
): PrizeDistribution {
  if (units === 1) return distribution;
  const money = (value: number) => value / units;
  return {
    ...distribution,
    revenueCOP: money(distribution.revenueCOP),
    prizePoolCOP: money(distribution.prizePoolCOP),
    profitCOP: money(distribution.profitCOP),
    firstCOP: money(distribution.firstCOP),
    secondCOP: money(distribution.secondCOP),
    thirdCOP: money(distribution.thirdCOP),
    allocatedCOP: money(distribution.allocatedCOP),
    undistributedCOP: money(distribution.undistributedCOP),
    winners: distribution.winners.map((winner) => ({
      ...winner,
      amountCOP: money(winner.amountCOP),
    })),
  };
}

export function calculatePrizeDistribution(
  revenueCOP: number,
  candidates: PrizeCandidate[],
  places: 2 | 3 = 3,
): PrizeDistribution {
  if (
    !Number.isSafeInteger(revenueCOP) ||
    revenueCOP < 0
  ) {
    throw new Error('Recaudación COP inválida.');
  }

  const ids = new Set<string>();

  for (const candidate of candidates) {
    const slipKey =
      candidate.entryId != null
        ? `entry:${candidate.entryId}`
        : `user:${candidate.userId}`;

    if (
      !Number.isSafeInteger(candidate.userId) ||
      candidate.userId <= 0 ||
      !Number.isSafeInteger(candidate.points) ||
      candidate.points < 0 ||
      (candidate.entryId != null &&
        (!Number.isSafeInteger(candidate.entryId) ||
          candidate.entryId <= 0)) ||
      ids.has(slipKey)
    ) {
      throw new Error('Participante o puntuación inválidos.');
    }

    ids.add(slipKey);
  }

  const prizePoolCOP = Math.round(
    revenueCOP * 6781 / 10000,
  );

  const profitCOP = revenueCOP - prizePoolCOP;

  const firstCOP = Math.round(prizePoolCOP * 0.70);
  const secondCOP = places === 2
    ? prizePoolCOP - firstCOP
    : Math.round(prizePoolCOP * 0.20);
  const thirdCOP = places === 2 ? 0 : prizePoolCOP - firstCOP - secondCOP;

  const amounts = places === 2 ? [firstCOP, secondCOP] : [firstCOP, secondCOP, thirdCOP];

  const scores = [
    ...new Set(candidates.map((p) => p.points)),
  ].sort((a, b) => b - a);

  const winners: PrizeWinner[] = [];

  for (
    let position = 1;
    position <= Math.min(places, scores.length);
    position++
  ) {
    const points = scores[position - 1];
    const amount = amounts[position - 1];

    // Un mismo puntaje representa una misma posición.
    const tied = candidates
      .filter((p) => p.points === points)
      .sort(
        (a, b) =>
          (a.entryId ?? a.userId) - (b.entryId ?? b.userId),
      );

    const base = Math.floor(amount / tied.length);
    const remainder = amount % tied.length;

    tied.forEach((player, index) => {
      winners.push({
        userId: player.userId,
        ...(player.entryId != null ? { entryId: player.entryId } : {}),
        points: player.points,
        position,
        amountCOP: base + (index < remainder ? 1 : 0),
      });
    });
  }

  const allocatedCOP = winners.reduce(
    (sum, winner) => sum + winner.amountCOP,
    0,
  );

  return {
    currency: 'COP',
    revenueCOP,
    prizePoolCOP,
    profitCOP,
    firstCOP,
    secondCOP,
    thirdCOP,
    allocatedCOP,
    undistributedCOP: prizePoolCOP - allocatedCOP,
    winners,
  };
}
