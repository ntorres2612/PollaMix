"use client";

import { useEffect, useState } from "react";

import { presentDeskAmount } from "@/lib/money";
import {
  approveWalletStake,
  approveWalletTopUp,
  getWalletDesk,
  rejectWalletWithdrawal,
  sendWalletWithdrawal,
  type WalletDesk,
} from "@/lib/wallet";

export default function QaBankDesk() {
  const [desk, setDesk] = useState<WalletDesk | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  function load() {
    return getWalletDesk()
      .then(setDesk)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "No fue posible consultar los movimientos bancarios.");
      });
  }

  useEffect(() => {
    void load();
  }, []);

  async function run(key: string, action: () => Promise<unknown>) {
    setBusyId(key);
    setError("");
    try {
      await action();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No fue posible actualizar el movimiento.");
    } finally {
      setBusyId(null);
    }
  }

  if (!desk) {
    return error ? <p className="mt-6 text-sm text-red-200">{error}</p> : null;
  }
  if (desk.topUps.length === 0 && desk.withdrawals.length === 0 && desk.stakes.length === 0) return null;

  return (
    <section className="mt-8 rounded-3xl border border-amber-400/30 bg-slate-900/70 p-6">
      <h2 className="text-2xl font-black">Banco del saldo</h2>
      <p className="mt-2 text-sm text-slate-400">
        Confirma la recarga cuando el dinero ya esté en la cuenta. En un retiro, envía la transferencia a la cuenta del jugador y después márcala como enviada.
      </p>

      {desk.stakes.length > 0 && (
        <ul className="mt-5 space-y-3">
          {desk.stakes.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-950/60 p-4">
              <div>
                <p className="font-bold">{item.playerName}</p>
                <p className="mt-1 text-sm text-slate-400">
                  Descontar {presentDeskAmount(item.amount, item.amountPesos)} del saldo
                </p>
              </div>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void run(`stake-${item.id}`, () => approveWalletStake(item.id))}
                className="rounded-xl bg-white px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50"
              >
                {busyId === `stake-${item.id}` ? "Descontando..." : "Aprobar y descontar"}
              </button>
            </li>
          ))}
        </ul>
      )}

      {desk.topUps.length > 0 && (
        <ul className="mt-5 space-y-3">
          {desk.topUps.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-950/60 p-4">
              <div>
                <p className="font-bold">{item.playerName}</p>
                <p className="mt-1 text-sm text-slate-400">
                  Recarga {presentDeskAmount(item.amount, item.amountPesos)} · {item.concept}
                </p>
              </div>
              <button
                type="button"
                disabled={busyId !== null}
                onClick={() => void run(`top-${item.id}`, () => approveWalletTopUp(item.id))}
                className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
              >
                {busyId === `top-${item.id}` ? "Confirmando..." : "El dinero ya entró"}
              </button>
            </li>
          ))}
        </ul>
      )}

      {desk.withdrawals.length > 0 && (
        <ul className="mt-5 space-y-3">
          {desk.withdrawals.map((item) => (
            <li key={item.id} className="rounded-2xl bg-slate-950/60 p-4">
              <p className="font-bold">{item.playerName}</p>
              <p className="mt-1 text-sm text-slate-300">
                Retiro {presentDeskAmount(item.amount, item.amountPesos)} por {item.method}
              </p>
              <p className="mt-1 text-sm text-slate-400">
                {item.holder} · {item.account}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void run(`sent-${item.id}`, () => sendWalletWithdrawal(item.id))}
                  className="rounded-xl bg-white px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50"
                >
                  {busyId === `sent-${item.id}` ? "Guardando..." : "Ya envié la transferencia"}
                </button>
                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => void run(`reject-${item.id}`, () => rejectWalletWithdrawal(item.id))}
                  className="rounded-xl border border-white/20 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
                >
                  Devolver el saldo
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="mt-3 text-sm text-red-200">{error}</p>}
    </section>
  );
}
