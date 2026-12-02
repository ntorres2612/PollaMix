"use client";

import { useEffect, useState } from "react";

import Header from "@/components/layout/Header";
import RankingPages, { RANKING_PAGE_SIZE } from "@/components/ui/RankingPages";

import { getCurrentUser } from "@/lib/auth";
import {
  collectedShare,
  collectedSlice,
  presentCollected,
  presentParticipantPrize,
  presentPrizePesos,
  presentUsd,
  presentUsdNumber,
  prizePesosNumber,
  storedUsdFromPresented,
  usdFromCollectedSlice,
  visitorUsesCop,
} from "@/lib/money";
import { walletQaPayoutEnabled, walletSelfServiceEnabled } from "@/lib/wallet";
import QaWallet from "@/components/wallet/QaWallet";
import QaBankDesk from "@/components/wallet/QaBankDesk";
import GuestPitch from "@/components/home/GuestPitch";
import {
  getCurrentTournament,
  getMyPrizes,
  getPrizeHistory,
  getTournamentPrizes,
  getTournamentPrizesAdmin,
  markWinnerPaid,
  type MyPrizes,
  type PublicPrizeHistory,
  type PublicPrizesResponse,
  type TournamentPrizesResponse,
} from "@/lib/tournaments";

type PrizeItem = {
  label: string;
  amount: number;
};

function pollaOptionLabel(item: PublicPrizeHistory) {
  const raw = item.firstMatchAt ?? item.startsAt ?? item.closedAt;
  const date = raw ? new Date(raw) : null;
  const when = date && !Number.isNaN(date.getTime())
    ? date.toLocaleString("es-CO", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Bogota",
      })
    : `Temporada ${item.season}`;

  return `${item.name} · ${when}`;
}

export default function PremiosPage() {
  const [history, setHistory] = useState<PublicPrizeHistory[]>([]);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [prizes, setPrizes] = useState<PublicPrizesResponse | null>(null);
  const [myPrizes, setMyPrizes] = useState<MyPrizes | null>(null);
  const [adminPrizes, setAdminPrizes] = useState<TournamentPrizesResponse | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [payingEntryId, setPayingEntryId] = useState<number | null>(null);
  const [payAmounts, setPayAmounts] = useState<Record<number, string>>({});
  const [winnerPage, setWinnerPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [listReady, setListReady] = useState(false);
  const [error, setError] = useState("");
  const [viewer, setViewer] = useState<ReturnType<typeof getCurrentUser> | undefined>(undefined);

  useEffect(() => {
    setViewer(getCurrentUser());
  }, []);

  useEffect(() => {
    if (!viewer) {
      if (viewer === null) {
        setLoading(false);
        setListReady(true);
      }
      return;
    }

    let active = true;

    async function load() {
      try {
        const [current, previous] = await Promise.all([
          getCurrentTournament(),
          getPrizeHistory(),
        ]);

        if (!active) return;

        setHistory(previous);
        setCurrentId(current?.id ?? null);
        const registrationStillOpen = current
          ? new Date(current.registrationEndsAt).getTime() > Date.now()
          : false;
        setSelectedId(
          registrationStillOpen && previous[0]
            ? previous[0].id
            : current?.id ?? previous[0]?.id ?? null,
        );

        if (getCurrentUser()?.role === "ADMIN") {
          setIsAdmin(true);
        }

        if (getCurrentUser()) {
          const mine = await getMyPrizes();
          if (active) setMyPrizes(mine);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Error al consultar las Pollas.");
          setLoading(false);
        }
      } finally {
        if (active) setListReady(true);
      }
    }

    void load();
    return () => { active = false; };
  }, [viewer]);

  useEffect(() => {
    if (selectedId === null) {
      if (listReady) setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError("");
    setPrizes(null);

    getTournamentPrizes(selectedId)
      .then((result) => {
        if (active) setPrizes(result);
      })
      .catch((err) => {
        if (active) setError(
          err instanceof Error ? err.message : "Error al consultar premios.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    if (getCurrentUser()?.role === "ADMIN") {
      getTournamentPrizesAdmin(selectedId)
        .then((result) => {
          if (active) setAdminPrizes(result);
        })
        .catch(() => {
          if (active) setAdminPrizes(null);
        });
    } else if (active) {
      setAdminPrizes(null);
    }

    return () => { active = false; };
  }, [selectedId, listReady]);

  useEffect(() => {
    setWinnerPage(1);
  }, [selectedId]);

  const prizePlaces = prizes?.prizePlaces === 2 ? 2 : 3;
  const awards: PrizeItem[] = prizes?.prizes
    ? [
        { label: "🥇 Primer lugar", amount: prizes.prizes.first },
        { label: "🥈 Segundo lugar", amount: prizes.prizes.second },
        ...(prizePlaces === 3
          ? [{ label: "🥉 Tercer lugar", amount: prizes.prizes.third }]
          : []),
      ]
    : [];

  const selectedHistory = history.find((item) => item.id === selectedId);
  const winners = adminPrizes?.winners ?? [];
  const winnerPageCount = Math.max(1, Math.ceil(winners.length / RANKING_PAGE_SIZE));
  const currentWinnerPage = Math.min(winnerPage, winnerPageCount);
  const visibleWinners = winners.slice(
    (currentWinnerPage - 1) * RANKING_PAGE_SIZE,
    currentWinnerPage * RANKING_PAGE_SIZE,
  );

  function openWinnerPage(page: number) {
    setWinnerPage(page);
    document.getElementById("ganadores")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function payWinner(entryId: number, balance: number, balanceCop: number | null) {
    if (!selectedId || payingEntryId !== null) return;
    const raw = payAmounts[entryId] ?? String(balanceCop ?? presentUsdNumber(balance));
    const presented = visitorUsesCop()
      ? Number(raw.replace(/[^\d]/g, ""))
      : Number(raw.replace(",", ".").replace(/[^\d.]/g, ""));
    const maxPresented = balanceCop === null ? presentUsdNumber(balance) : prizePesosNumber(balanceCop);
    const maxLabel = balanceCop === null ? presentUsd(balance) : presentPrizePesos(balanceCop);
    if (!Number.isFinite(presented) || presented <= 0 || presented > maxPresented) {
      setError(`Escribe un valor mayor que cero y menor o igual al saldo (${maxLabel}).`);
      return;
    }
    setPayingEntryId(entryId);
    setError("");
    try {
      const stored = balanceCop === null
        ? storedUsdFromPresented(presented, balance)
        : usdFromCollectedSlice(presented, balance, prizePesosNumber(balanceCop));
      await markWinnerPaid(selectedId, entryId, stored);
      const updated = await getTournamentPrizesAdmin(selectedId);
      setAdminPrizes(updated);
      setPayAmounts((current) => {
        const next = { ...current };
        delete next[entryId];
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "No fue posible registrar el pago.");
    } finally {
      setPayingEntryId(null);
    }
  }

  if (viewer === null) {
    return (
      <main className="min-h-screen bg-[#071321] text-white">
        <Header />
        <div className="pt-[calc(5rem+env(safe-area-inset-top))]">
          <GuestPitch
            title="Los premios se consultan con tu cuenta"
            lead="Inicia sesión para ver los valores, los ganadores y tu saldo. Sin sesión no publicamos esa información."
          />
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#071321] text-white">
      <Header />

      <div className="mx-auto max-w-6xl px-4 pb-16 pt-[calc(7rem+env(safe-area-inset-top))] sm:px-6">
        <p className="text-sm font-bold uppercase tracking-widest text-red-400">
          Total Gol
        </p>

        <h1 className="mt-2 text-4xl font-black">Premios</h1>

        <p className="mt-3 text-slate-400">
          El premio se reparte entre los ganadores de cada jornada, según las posiciones habilitadas.
        </p>

        <section className="mt-8 rounded-3xl border border-white/10 bg-slate-900/70 p-6">
          <label htmlFor="prize-tournament" className="block font-semibold">
            Selecciona una Polla
          </label>

          <select
            id="prize-tournament"
            value={selectedId ?? ""}
            onChange={(event) => setSelectedId(Number(event.target.value))}
            className="mt-3 w-full rounded-xl border border-white/20 bg-slate-950 p-3 text-white"
          >
            {currentId !== null && (
              <option value={currentId}>Polla actual</option>
            )}

            {history
              .filter((item) => item.id !== currentId)
              .map((item) => (
                <option key={item.id} value={item.id}>
                  {pollaOptionLabel(item)}
                </option>
              ))}
          </select>

          {selectedHistory && (
            <p className="mt-3 text-sm text-slate-400">
              {selectedHistory.name} · Temporada {selectedHistory.season}
            </p>
          )}
        </section>

        {loading && <p className="mt-8 text-slate-400">Cargando premios...</p>}

        {!loading && error && (
          <p role="alert" className="mt-8 rounded-xl bg-red-950/40 p-4 text-red-200">
            {error}
          </p>
        )}

        {listReady && !loading && !error && selectedId === null && (
          <p className="mt-8 text-slate-400">
            No hay Pollas disponibles para consultar.
          </p>
        )}

        {!loading && !error && prizes && (
          <section id="premios-detalle" className="mt-8">
            <p className={`font-bold ${
              prizes.finalized ? "text-emerald-300" : "text-amber-300"
            }`}>
              {prizes.finalized
                ? "Premios definitivos oficiales"
                : "Premios provisionales"}
            </p>

            {prizes.finalized && prizes.closedAt && (
              <p className="mt-2 text-sm text-slate-400">
                Cierre registrado:{" "}
                {new Date(prizes.closedAt).toLocaleString("es-CO")}
              </p>
            )}

            {awards.length ? (
              <div className={`mt-6 grid gap-5 ${prizePlaces === 2 ? "md:grid-cols-2" : "md:grid-cols-3"}`}>
                {awards.map((award) => (
                  <article
                    key={award.label}
                    className="rounded-2xl border border-white/10 bg-slate-900 p-6"
                  >
                    <p className="text-slate-300">{award.label}</p>
                    <p className="mt-3 text-3xl font-black">
                      {presentCollected(
                        award.label.includes("Primer")
                          ? "first"
                          : award.label.includes("Segundo")
                            ? "second"
                            : "third",
                        adminPrizes?.registeredPaidPlayers ?? prizes.registeredPaidPlayers ?? 0,
                        adminPrizes?.currency ?? prizes.currency,
                        award.amount,
                        prizePlaces,
                        prizes.inscriptionPesos,
                      )}
                    </p>
                  </article>
                ))}
              </div>
            ) : (
              <p className="mt-6 rounded-xl bg-white/5 p-5 text-slate-300">
                {prizes.message ?? "Los premios aún no están disponibles."}
              </p>
            )}
          </section>
        )}

        {isAdmin && adminPrizes?.winners && adminPrizes.winners.length > 0 && (
          <section id="ganadores" className="mt-8 rounded-3xl border border-white/10 bg-slate-900/70 p-6">
            <h2 className="text-2xl font-black">Ganadores y premio de cada uno</h2>
            <p className="mt-2 text-sm text-slate-400">
              Visible solo para el administrador. Puedes registrar el saldo completo o una parte. Lo que no se pague queda guardado.
            </p>
            <div className="mt-6">
              <RankingPages
                page={currentWinnerPage}
                pageCount={winnerPageCount}
                total={winners.length}
                onPageChange={openWinnerPage}
              />
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[760px] border-separate border-spacing-y-2 text-left">
                <thead>
                  <tr className="text-xs font-bold uppercase tracking-wide text-slate-400">
                    <th className="px-3 py-2">Puesto</th>
                    <th className="px-3 py-2">Jugador</th>
                    <th className="px-3 py-2">Puntos</th>
                    <th className="px-3 py-2">Premio</th>
                    <th className="px-3 py-2">Pagado</th>
                    <th className="px-3 py-2">Saldo</th>
                    <th className="px-3 py-2">Pago</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleWinners.map((winner, index) => {
                    const balance = winner.balanceCOP ?? (winner.paid ? 0 : winner.amountCOP);
                    const paidAmount = winner.paidAmountCOP ?? (winner.paid ? winner.amountCOP : 0);
                    const entryId = winner.entryId;
                    const share = typeof winner.prizePesos === "number"
                      ? winner.prizePesos
                      : collectedShare(
                          winner,
                          winners,
                          adminPrizes?.registeredPaidPlayers ?? 0,
                          adminPrizes?.currency ?? "USD",
                          adminPrizes?.prizePlaces === 2 ? 2 : 3,
                          adminPrizes?.inscriptionPesos,
                        );
                    const paidCop = share === null ? null : collectedSlice(share, paidAmount, winner.amountCOP);
                    const balanceCop = share === null ? null : collectedSlice(share, balance, winner.amountCOP);
                    return (
                      <tr
                        key={`${entryId ?? winner.userId}-${index}`}
                        className="bg-slate-950/60"
                      >
                        <td className="rounded-l-xl px-3 py-3 font-bold">{winner.position}</td>
                        <td className="px-3 py-3">
                          <p className="font-bold">{winner.name}</p>
                          {winner.phone && (
                            <a
                              href={`https://wa.me/${winner.phone.replace(/\D/g, "")}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-sm font-bold text-red-400 hover:text-red-300"
                            >
                              WhatsApp
                            </a>
                          )}
                        </td>
                        <td className="px-3 py-3">{winner.points}</td>
                        <td className="px-3 py-3 font-black">
                          {presentParticipantPrize(
                            winner.prizePesos,
                            winner,
                            winners,
                            adminPrizes?.registeredPaidPlayers ?? 0,
                            adminPrizes?.currency ?? "USD",
                            winner.amountCOP,
                            adminPrizes?.prizePlaces === 2 ? 2 : 3,
                            adminPrizes?.inscriptionPesos,
                          )}
                        </td>
                        <td className="px-3 py-3">{paidCop === null ? presentUsd(paidAmount) : presentPrizePesos(paidCop)}</td>
                        <td className="px-3 py-3 font-black">
                          {balance <= 0 ? (
                            <span className="text-sm font-bold text-emerald-300">Saldo en cero</span>
                          ) : (
                            balanceCop === null ? presentUsd(balance) : presentPrizePesos(balanceCop)
                          )}
                        </td>
                        <td className="rounded-r-xl px-3 py-3">
                          {entryId && balance > 0 ? (
                            <form
                              className="flex items-center gap-2"
                              onSubmit={(event) => {
                                event.preventDefault();
                                void payWinner(entryId, balance, balanceCop);
                              }}
                            >
                              <input
                                inputMode={visitorUsesCop() ? "numeric" : "decimal"}
                                aria-label={`Valor a pagar a ${winner.name}`}
                                value={payAmounts[entryId] ?? String(balanceCop === null ? presentUsdNumber(balance) : prizePesosNumber(balanceCop))}
                                onChange={(event) => setPayAmounts((current) => ({
                                  ...current,
                                  [entryId]: event.target.value,
                                }))}
                                className="w-24 rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white"
                              />
                              <button
                                type="submit"
                                disabled={payingEntryId !== null}
                                className="rounded-xl bg-red-600 px-3 py-2 text-sm font-bold text-white hover:bg-red-500 disabled:opacity-50"
                              >
                                {payingEntryId === entryId ? "Pagando..." : "Registrar"}
                              </button>
                            </form>
                          ) : (
                            <span className="text-sm text-slate-500">Pagado</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-4">
              <RankingPages
                page={currentWinnerPage}
                pageCount={winnerPageCount}
                total={winners.length}
                onPageChange={openWinnerPage}
              />
            </div>
          </section>
        )}

        {myPrizes && (
          <section id="mis-premios" className="mt-8 rounded-3xl border border-white/10 bg-slate-900/70 p-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-2xl font-black">
                  {myPrizes.balanceKind === "profit"
                    ? "Ganancia después de repartir los premios"
                    : "Historial de premios ganados"}
                </h2>
                <p className="mt-2 text-sm text-slate-400">
                  {myPrizes.balanceKind === "profit"
                    ? "Este saldo es lo que queda para el administrador una vez pagados los puestos."
                    : "Aquí solo aparecen tus premios. El saldo suma lo que te corresponde."}
                </p>
              </div>
              <p className="text-right">
                <span className="block text-xs font-bold uppercase tracking-wider text-slate-400">Saldo</span>
                <span className="text-2xl font-black">
                  {myPrizes.history.some((prize) => typeof prize.balancePesos === "number" || typeof prize.prizePesos === "number")
                    ? presentPrizePesos(myPrizes.history.reduce(
                        (sum, prize) => sum + (prize.balancePesos ?? prize.prizePesos ?? 0),
                        0,
                      ))
                    : presentUsd(myPrizes.balanceCOP)}
                </span>
              </p>
            </div>

            {walletSelfServiceEnabled() && isAdmin && <QaBankDesk />}

            {walletSelfServiceEnabled() && (myPrizes.balanceKind !== "profit" || walletQaPayoutEnabled()) && (
              <QaWallet
                onChanged={() => {
                  void getMyPrizes().then(setMyPrizes).catch(() => undefined);
                }}
              />
            )}

            {myPrizes.history.length === 0 ? (
              <p className="mt-6 rounded-xl bg-white/5 p-5 text-slate-300">
                {myPrizes.balanceKind === "profit"
                  ? "Todavía no hay una ganancia calculada."
                  : "Aún no tienes premios acreditados."}
              </p>
            ) : (
              <ul className="mt-6 space-y-3">
                {myPrizes.history.map((prize, index) => (
                  <li key={`${prize.tournamentId}-${index}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 p-4">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(prize.tournamentId);
                        document.getElementById("premios-detalle")?.scrollIntoView({ behavior: "smooth", block: "start" });
                      }}
                      className="text-left"
                    >
                      <p className="font-bold">{prize.tournamentName}</p>
                      <p className="mt-1 text-sm text-slate-400">
                        {prize.concept === "ganancia"
                          ? "Ganancia después de los premios · Ver ganadores"
                          : prize.paid
                            ? `Premio pagado. Registro del ${prize.paidAt
                              ? new Date(prize.paidAt).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" })
                              : "pago"}`
                            : `Puesto ${prize.position} · ${prize.points} pts`}
                        {prize.paid
                          ? ""
                          : prize.provisional || !prize.closedAt
                            ? " · Provisional"
                            : ` · ${new Date(prize.closedAt).toLocaleDateString("es-CO")}`}
                      </p>
                    </button>
                    <div className="text-right">
                      <p className={`text-xl font-black ${prize.paid ? "text-slate-500 line-through" : ""}`}>
                        {typeof prize.prizePesos === "number"
                          ? presentPrizePesos(prize.prizePesos)
                          : presentUsd(prize.amountCOP)}
                      </p>
                      {prize.paid && (
                        <p className="text-sm font-bold text-emerald-300">Saldo en cero</p>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </div>

    </main>
  );
}
