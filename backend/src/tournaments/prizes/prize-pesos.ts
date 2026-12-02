export function commercialInscriptionCop() {
  const configured = Number(process.env.INSCRIPTION_COP);
  return Number.isInteger(configured) && configured > 0 ? configured : 20000;
}

const PRODUCTION_INSCRIPTION_COP = 20000;
const FIRST_JORNADAS_INSCRIPTION_COP = 16000;

// En producción las tres primeras jornadas se cobraron a 16.000.
// Desde la cuarta el valor es 20.000. QA conserva el monto configurado.
export function inscriptionCopForJornada(jornada: number) {
  const current = commercialInscriptionCop();
  if (current === PRODUCTION_INSCRIPTION_COP && jornada <= 3) {
    return FIRST_JORNADAS_INSCRIPTION_COP;
  }
  return current;
}

export function storedInscriptionUsd() {
  const configured = Number(process.env.INSCRIPTION_USD);
  if (Number.isFinite(configured) && configured > 0) return configured;
  const test = Number(process.env.PAYMENT_TEST_AMOUNT);
  if (Number.isFinite(test) && test > 0 && test < 1000) return test;
  return 6;
}

export function pesosFromStoredUsd(amountUsd: number, inscriptionCop = commercialInscriptionCop()) {
  if (!(amountUsd > 0) || !(inscriptionCop > 0)) return 0;
  const usd = storedInscriptionUsd();
  if (!(usd > 0)) return 0;
  return Math.round((amountUsd * inscriptionCop) / usd);
}

// Dólares de la pantalla (TRM) al dólar guardado de la polla.
export function storedUsdForDisplayDollars(dollars: number, copPerUsd: number, inscriptionCop = commercialInscriptionCop()) {
  if (!(dollars > 0) || !(copPerUsd > 0) || !(inscriptionCop > 0)) return 0;
  const usd = storedInscriptionUsd();
  if (!(usd > 0)) return 0;
  const pesos = Math.round(dollars * copPerUsd);
  return Math.round((pesos * usd * 100) / inscriptionCop) / 100;
}

// El jugador en Colombia paga el valor en pesos de esa polla.
// No se multiplica el dólar guardado por la tasa.
export function stakePesos(amountUsd: number, inscriptionUsd: number, inscriptionCop: number | null) {
  const cop = typeof inscriptionCop === 'number' && inscriptionCop > 0
    ? inscriptionCop
    : commercialInscriptionCop();
  if (!(amountUsd > 0) || !(cop > 0)) return 0;
  if (inscriptionUsd > 0) {
    return Math.round((amountUsd * cop) / inscriptionUsd);
  }
  return pesosFromStoredUsd(amountUsd, cop);
}

export type PesoPrize = {
  revenue: number;
  pool: number;
  profit: number;
  first: number;
  second: number;
  third: number;
};

// Cada pago, en dólares o en pesos, cuenta como la inscripción en pesos.
export function prizePlacesForJornada(jornada: number): 2 | 3 {
  return jornada >= 4 ? 2 : 3;
}

export function pesoPrizeTotals(
  paidPlayers: number,
  places: 2 | 3 = 3,
  inscriptionCop = commercialInscriptionCop(),
): PesoPrize {
  const revenue = paidPlayers * inscriptionCop;
  const pool = Math.round((revenue * 6781) / 10000);
  const profit = revenue - pool;
  const first = Math.round(pool * 0.7);
  const second = places === 2 ? pool - first : Math.round(pool * 0.2);
  const third = places === 2 ? 0 : pool - first - second;
  return { revenue, pool, profit, first, second, third };
}

type ShareWinner = {
  userId: number;
  entryId?: number | null;
  position?: number;
};

export function pesoShareFor(
  winner: ShareWinner,
  winners: ShareWinner[],
  paidPlayers: number,
  places: 2 | 3 = 3,
  inscriptionCop = commercialInscriptionCop(),
) {
  if (
    !Number.isInteger(paidPlayers) ||
    paidPlayers < 0 ||
    typeof winner.position !== 'number' ||
    winner.position < 1 ||
    winner.position > places
  ) {
    return null;
  }

  const totals = pesoPrizeTotals(paidPlayers, places, inscriptionCop);
  const pot = [totals.first, totals.second, totals.third][winner.position - 1];
  const group = winners
    .filter((item) => item.position === winner.position)
    .sort((a, b) => (a.entryId ?? a.userId) - (b.entryId ?? b.userId));

  if (group.length === 0) return null;

  const base = Math.floor(pot / group.length);
  const extra = pot % group.length;
  const index = group.findIndex(
    (item) => (item.entryId ?? item.userId) === (winner.entryId ?? winner.userId),
  );

  if (index < 0) return null;
  return base + (index < extra ? 1 : 0);
}

export function withPrizePesos<T extends ShareWinner>(
  paidPlayers: number,
  winners: T[],
  places: 2 | 3 = 3,
  inscriptionCop = commercialInscriptionCop(),
): Array<T & { prizePesos: number }> {
  return winners.map((winner) => ({
    ...winner,
    prizePesos: pesoShareFor(winner, winners, paidPlayers, places, inscriptionCop) ?? 0,
  }));
}
