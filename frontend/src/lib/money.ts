// TRM del 19 de noviembre de 2026, Banco de la República.
export const COP_PER_USD = 3326.96;

export function usesUsd() {
  return process.env.NEXT_PUBLIC_MONEY === "USD";
}

let visitorCurrency: "USD" | "COP" = "USD";

export function getVisitorCurrency() {
  return visitorCurrency;
}

export function setVisitorCurrency(currency: "USD" | "COP") {
  if (chosenCountry) return;
  visitorCurrency = currency;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("visitor-currency"));
  }
}

let chosenCountry: "CO" | "US" | null = null;

export function setChosenCountry(country: "CO" | "US") {
  chosenCountry = country;
  visitorCurrency = country === "CO" ? "COP" : "USD";
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("display-country"));
  }
}

export function chosenUsesCop() {
  if (chosenCountry === "CO") return true;
  if (chosenCountry === "US") return false;
  return visitorUsesCop();
}

export function formatPesos(amount: number) {
  const formatted = new Intl.NumberFormat("es-CO", {
    maximumFractionDigits: 0,
  }).format(Math.round(amount));
  return `${formatted} pesos`;
}

export function visitorUsesCop() {
  return visitorCurrency === "COP";
}

export function pesosToUsd(amountCop: number) {
  return Math.round((amountCop / COP_PER_USD) * 100) / 100;
}

export function formatDollars(amount: number) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatBalance(amount: number) {
  return formatDollars(usesUsd() ? amount : pesosToUsd(amount));
}

export function inscriptionAmount() {
  if (!usesUsd()) return 20000;
  const configured = Number(process.env.NEXT_PUBLIC_INSCRIPTION_USD);
  return Number.isFinite(configured) && configured > 0 ? configured : 6;
}

export function inscriptionCop() {
  const configured = Number(process.env.NEXT_PUBLIC_INSCRIPTION_COP);
  return Number.isFinite(configured) && configured > 0 ? configured : 20000;
}

export function inscriptionCopForJornada(jornada: number) {
  const current = inscriptionCop();
  if (current === 20000 && jornada <= 3) return 16000;
  return current;
}

export function formatCop(amount: number) {
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: "COP",
    maximumFractionDigits: 0,
  }).format(amount);
}

function sameCents(left: number, right: number) {
  return Math.round(left * 100) === Math.round(right * 100);
}

export function presentUsdNumber(amount: number) {
  if (!visitorUsesCop()) return Math.round(amount * 100) / 100;
  return Math.round(amount * COP_PER_USD);
}

export function storedUsdFromPresented(presented: number, fullUsd?: number) {
  const full = fullUsd === undefined ? undefined : Math.round(fullUsd * 100) / 100;
  if (!visitorUsesCop()) {
    const dollars = Math.round(presented * 100) / 100;
    return full === undefined ? dollars : Math.min(dollars, full);
  }
  if (full !== undefined && Math.round(presented) === Math.round(full * COP_PER_USD)) return full;
  const dollars = Math.round((presented / COP_PER_USD) * 100) / 100;
  return full === undefined ? dollars : Math.min(dollars, full);
}

export function presentUsd(amount: number) {
  return chosenUsesCop() ? formatPesos(presentUsdNumber(amount)) : formatDollars(amount);
}

// En Colombia se muestra el valor en pesos de la polla. Fuera, el dólar guardado.
export function presentDeskAmount(amountUsd: number, amountPesos?: number) {
  if (visitorUsesCop() && typeof amountPesos === 'number' && amountPesos > 0) {
    return formatCop(amountPesos);
  }
  if (!visitorUsesCop()) return formatDollars(amountUsd);
  return presentUsd(amountUsd);
}

export type CollectedPrize = {
  revenue: number;
  pool: number;
  profit: number;
  first: number;
  second: number;
  third: number;
};

// Jornadas 1 a 3: 16.000 pesos, 70 % / 20 % / 10 %.
// Desde la cuarta: 20.000 pesos, 70 % / 30 %.
export function collectedPrize(
  paidPlayers: number,
  currency: string,
  places: 2 | 3 = 3,
  inscriptionPesos = inscriptionCop(),
): CollectedPrize | null {
  if (currency !== "USD") return null;
  if (!Number.isInteger(paidPlayers) || paidPlayers < 0) return null;
  const perPlayer = inscriptionPesos > 0 ? inscriptionPesos : inscriptionCop();
  const revenue = paidPlayers * perPlayer;
  const pool = Math.round((revenue * 6781) / 10000);
  const profit = revenue - pool;
  const first = Math.round(pool * 0.7);
  const second = places === 2 ? pool - first : Math.round(pool * 0.2);
  const third = places === 2 ? 0 : pool - first - second;
  return { revenue, pool, profit, first, second, third };
}

export function presentPrizePesos(pesos: number, perCop = inscriptionCop()) {
  if (chosenUsesCop()) return formatPesos(pesos);
  const rate = perCop > 0 ? perCop : inscriptionCop();
  const dollars = Math.round((pesos * inscriptionAmount() / rate) * 100) / 100;
  return formatDollars(dollars);
}

export function prizePesosNumber(pesos: number) {
  if (visitorUsesCop()) return pesos;
  const perCop = inscriptionCop();
  return perCop > 0
    ? Math.round((pesos * inscriptionAmount() / perCop) * 100) / 100
    : pesos;
}

// El saldo visible usa el premio en pesos. El crédito extra del monedero
// se suma con la misma inscripción, sin la tasa.
export function saldoFromPrizePesos(prizePesos: number, availableUsd: number, prizeUsd: number) {
  const creditUsd = Math.max(0, Math.round((availableUsd - prizeUsd) * 100) / 100);
  const perUsd = inscriptionAmount();
  const creditPesos = perUsd > 0 ? Math.round((creditUsd * inscriptionCop()) / perUsd) : 0;
  return prizePesos + creditPesos;
}

// El menú y el comprobante muestran este mismo saldo.
export function presentWalletSaldo(prizePesos: number | null, availableUsd: number, prizeUsd: number) {
  if (prizePesos === null) return presentUsd(availableUsd);
  return presentPrizePesos(saldoFromPrizePesos(prizePesos, availableUsd, prizeUsd));
}

export function presentCollected(
  part: keyof CollectedPrize,
  paidPlayers: number,
  currency: string,
  usdFallback: number,
  places: 2 | 3 = 3,
  inscriptionPesos = inscriptionCop(),
) {
  const prize = collectedPrize(paidPlayers, currency, places, inscriptionPesos);
  if (!prize) return presentUsd(usdFallback);
  return presentPrizePesos(prize[part], inscriptionPesos);
}

type ShareWinner = { userId: number; entryId?: number; position: number };

export function collectedShare(
  winner: ShareWinner,
  winners: ShareWinner[],
  paidPlayers: number,
  currency: string,
  places: 2 | 3 = 3,
  inscriptionPesos = inscriptionCop(),
): number | null {
  const prize = collectedPrize(paidPlayers, currency, places, inscriptionPesos);
  if (!prize || winner.position < 1 || winner.position > places) return null;
  const pot = [prize.first, prize.second, prize.third][winner.position - 1];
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

export function presentParticipantPrize(
  prizePesos: number | null | undefined,
  winner: ShareWinner,
  winners: ShareWinner[],
  paidPlayers: number,
  currency: string,
  usdFallback: number,
  places: 2 | 3 = 3,
  inscriptionPesos = inscriptionCop(),
) {
  const pesos = typeof prizePesos === "number"
    ? prizePesos
    : collectedShare(winner, winners, paidPlayers, currency, places, inscriptionPesos);
  if (pesos === null) return presentUsd(usdFallback);
  return presentPrizePesos(pesos, inscriptionPesos);
}

export function collectedSlice(fullCop: number, usdPart: number, usdFull: number) {
  if (!(fullCop > 0) || !(usdFull > 0) || usdPart <= 0) return 0;
  if (Math.round(usdPart * 100) >= Math.round(usdFull * 100)) return fullCop;
  return Math.min(fullCop, Math.round((fullCop * usdPart) / usdFull));
}

export function usdFromCollectedSlice(presented: number, usdSlice: number, collectedSliceAmount: number) {
  const full = Math.round(usdSlice * 100) / 100;
  if (!(collectedSliceAmount > 0) || !(full > 0)) return 0;
  if (Math.round(presented) >= Math.round(collectedSliceAmount)) return full;
  return Math.min(full, Math.round(((full * presented) / collectedSliceAmount) * 100) / 100);
}

export function presentInscription(
  amount: number,
  currency: "USD" | "COP" = "USD",
  inscriptionPesos?: number,
) {
  if (currency !== "USD") return formatCop(amount);
  if (!visitorUsesCop()) return formatDollars(amount);
  if (typeof inscriptionPesos === "number" && inscriptionPesos > 0) {
    return formatCop(inscriptionPesos);
  }
  if (sameCents(amount, inscriptionAmount())) return formatCop(inscriptionCop());
  return formatCop(Math.round(amount * COP_PER_USD));
}

function paidInColombia(amount: number, origin = "") {
  return (
    /nequi|dale|bancolombia|davivienda|daviplata|bbva|aval|bogota|bre-?b/i.test(origin) ||
    amount === inscriptionCop() ||
    (Number.isInteger(amount) && amount >= 1000)
  );
}

export function presentIncoming(amount: number, origin = "") {
  const pesosSent = amount >= 1000 && Number.isInteger(amount)
    ? amount
    : paidInColombia(amount, origin)
      ? inscriptionCop()
      : 0;

  if (visitorUsesCop()) {
    if (pesosSent > 0) {
      return `${new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(pesosSent)} pesos`;
    }
    return presentInscription(amount, "USD");
  }

  if (pesosSent === inscriptionCop() || sameCents(amount, inscriptionAmount())) {
    return formatDollars(inscriptionAmount());
  }
  if (pesosSent > 0) {
    return formatDollars(Math.round((pesosSent / COP_PER_USD) * 100) / 100);
  }
  return formatDollars(amount);
}

export function formatUsd(amount: number) {
  if (!usesUsd()) {
    return new Intl.NumberFormat("es-CO", {
      style: "currency",
      currency: "COP",
      maximumFractionDigits: 0,
    }).format(amount);
  }

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function zelleAccount() {
  return process.env.NEXT_PUBLIC_ZELLE_ACCOUNT?.trim() || "7866084753";
}

export function daleBreBKey() {
  return process.env.NEXT_PUBLIC_DALE_BREB_KEY?.trim() || "@DLNTQ462";
}

export function arqBreBKey() {
  return process.env.NEXT_PUBLIC_ARQ_BREB_KEY?.trim() || "@ARQNTORRES2612";
}

export function achAccount() {
  return process.env.NEXT_PUBLIC_ACH_ACCOUNT?.trim() || "101019628";
}

export function wiseAccount() {
  const holder = process.env.NEXT_PUBLIC_WISE_HOLDER?.trim() ?? "";
  const routing = process.env.NEXT_PUBLIC_WISE_ROUTING?.trim() ?? "";
  const account = process.env.NEXT_PUBLIC_WISE_ACCOUNT?.trim() ?? "";
  const bank = process.env.NEXT_PUBLIC_WISE_BANK?.trim() ?? "";
  if (!holder || !routing || !account) return null;
  return {
    holder,
    routing,
    account,
    bank,
    accountType: "Checking",
  };
}
