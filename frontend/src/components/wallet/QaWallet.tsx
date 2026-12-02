"use client";

import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";

import BreBPaymentCard from "@/components/payments/BreBPaymentCard";
import {
  COP_PER_USD,
  formatDollars,
  formatPesos,
  inscriptionAmount,
  inscriptionCop,
  pesosToUsd,
  presentUsdNumber,
  prizePesosNumber,
  saldoFromPrizePesos,
  setChosenCountry,
  usdFromCollectedSlice,
  visitorUsesCop,
} from "@/lib/money";
import { getMyPrizes, owedPrizePesos } from "@/lib/tournaments";
import {
  cancelWalletTopUp,
  getWallet,
  getWalletBanks,
  rechargeWallet,
  stakeWallet,
  verifyWalletTopUp,
  withdrawWallet,
  walletQaPayoutEnabled,
  type PlayerWallet,
} from "@/lib/wallet";

function chargePreview(raw: string, country: "CO" | "US") {
  if (country === "US") {
    const dollars = Number(raw.replace(",", ".").replace(/[^\d.]/g, ""));
    if (!Number.isFinite(dollars) || dollars <= 0) return null;
    const stored = Math.round(dollars * 100) / 100;
    return { text: formatDollars(stored), stored, pesos: null as number | null };
  }
  const pesos = Number(raw.replace(/[^\d]/g, ""));
  if (!Number.isInteger(pesos) || pesos <= 0) return null;
  const perCop = inscriptionCop();
  const perUsd = inscriptionAmount();
  if (!(perCop > 0) || !(perUsd > 0)) return null;
  const stored = Math.round((pesos * perUsd / perCop) * 100) / 100;
  const charged = Math.round((stored * perCop) / perUsd);
  return { text: formatPesos(charged), stored, pesos: charged };
}

function walletUsd(raw: string, country: "CO" | "US", fullUsd?: number) {
  if (country === "US") {
    const presented = Number(raw.replace(",", ".").replace(/[^\d.]/g, ""));
    if (!Number.isFinite(presented) || presented <= 0) return null;
    const dollars = Math.round(presented * 100) / 100;
    return fullUsd === undefined ? dollars : Math.min(dollars, fullUsd);
  }
  const presented = Number(raw.replace(/[^\d]/g, ""));
  if (!Number.isFinite(presented) || presented <= 0) return null;
  const cop = inscriptionCop();
  const usd = inscriptionAmount();
  if (!(cop > 0) || !(usd > 0)) return null;
  if (fullUsd !== undefined && presented === Math.round((fullUsd * cop) / usd)) return fullUsd;
  return Math.round((presented * usd / cop) * 100) / 100;
}

export default function QaWallet({
  onChanged,
  focus = "all",
}: {
  onChanged: () => void;
  focus?: "all" | "recharge" | "withdraw";
}) {
  const [wallet, setWallet] = useState<PlayerWallet | null>(null);
  const [shownPesos, setShownPesos] = useState<number | null>(null);
  const [withdrawRaw, setWithdrawRaw] = useState("");
  const [rechargeRaw, setRechargeRaw] = useState("");
  const [country, setCountry] = useState<"CO" | "US">(visitorUsesCop() ? "CO" : "US");
  const [method, setMethod] = useState<"ZELLE" | "BREB" | "ACH" | "TURBO">("BREB");
  const [banks, setBanks] = useState<Array<{ id: string; name: string }>>([]);
  const [bankId, setBankId] = useState("");
  const [accountSubtype, setAccountSubtype] = useState<"SAVINGS" | "CHECKING" | "ELECTRONIC_DEPOSIT">("SAVINGS");
  const [documentType, setDocumentType] = useState<"CC" | "CE" | "NIT" | "PP">("CC");
  const [documentNumber, setDocumentNumber] = useState("");
  const [account, setAccount] = useState("");
  const [holder, setHolder] = useState("");
  const [routing, setRouting] = useState("");
  const [accountType, setAccountType] = useState<"CHECKING" | "SAVINGS">("CHECKING");
  const [addressLine, setAddressLine] = useState("");
  const [city, setCity] = useState("");
  const [stateCode, setStateCode] = useState("");
  const [postCode, setPostCode] = useState("");
  const [busy, setBusy] = useState<"withdraw" | "recharge" | "stake" | "cancel" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [qrSrc, setQrSrc] = useState<string | null>(null);
  const picked = useRef(false);
  const countryRef = useRef(country);
  countryRef.current = country;

  function convertRaw(raw: string, from: "CO" | "US", to: "CO" | "US", pesosPerDollar = COP_PER_USD) {
    if (!raw.trim() || from === to || !(pesosPerDollar > 0)) return raw;
    if (from === "CO") {
      const pesos = Number(raw.replace(/[^\d]/g, ""));
      if (!Number.isInteger(pesos) || pesos <= 0) return "";
      return String(Math.round((pesos / pesosPerDollar) * 100) / 100);
    }
    const dollars = Number(raw.replace(",", ".").replace(/[^\d.]/g, ""));
    if (!Number.isFinite(dollars) || dollars <= 0) return "";
    return String(Math.round(dollars * pesosPerDollar));
  }

  function chooseCountry(next: "CO" | "US") {
    picked.current = true;
    const inscriptionRate = inscriptionAmount() > 0 ? inscriptionCop() / inscriptionAmount() : COP_PER_USD;
    setWithdrawRaw((raw) => convertRaw(raw, country, next));
    setRechargeRaw((raw) => convertRaw(raw, country, next, inscriptionRate));
    setCountry(next);
    setChosenCountry(next);
    setError("");
  }

  function load() {
    return Promise.all([getWallet(), getMyPrizes().catch(() => null)])
      .then(([next, prizes]) => {
        const prizePesos = prizes ? owedPrizePesos(prizes) : null;
        const qaPesos = (walletQaPayoutEnabled() || Boolean(next.rails)) && typeof next.availablePesos === "number"
          ? next.availablePesos
          : null;
        const pesos = qaPesos !== null
          ? qaPesos
          : prizePesos === null
            ? null
            : saldoFromPrizePesos(prizePesos, next.available, next.prizeBalance);
        setWallet(next);
        setShownPesos(pesos);
        const active = countryRef.current;
        setWithdrawRaw((current) => current || String(
          active === "CO" && pesos !== null
            ? Math.round(pesos)
            : pesos !== null
              ? pesosToUsd(pesos)
              : Math.round(next.available * 100) / 100,
        ));
        if (next.inscription !== null) {
          const suggested = active === "CO"
            ? Math.round(next.inscription * inscriptionCop() / inscriptionAmount())
            : Math.round(next.inscription * 100) / 100;
          setRechargeRaw((current) => current || String(suggested));
        }
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "No fue posible consultar el saldo.");
      });
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (country !== "CO") return;
    getWalletBanks()
      .then((result) => setBanks(result.banks))
      .catch(() => setBanks([]));
  }, [country]);

  useEffect(() => {
    const sync = () => {
      if (picked.current) return;
      const next = visitorUsesCop() ? "CO" : "US";
      const current = countryRef.current;
      if (current !== next) {
        const inscriptionRate = inscriptionAmount() > 0 ? inscriptionCop() / inscriptionAmount() : COP_PER_USD;
        setWithdrawRaw((raw) => convertRaw(raw, current, next));
        setRechargeRaw((raw) => convertRaw(raw, current, next, inscriptionRate));
      }
      setCountry(next);
    };
    window.addEventListener("visitor-currency", sync);
    return () => window.removeEventListener("visitor-currency", sync);
  }, []);

  useEffect(() => {
    const value = wallet?.pendingTopUp?.qr;
    if (!value) {
      setQrSrc(null);
      return;
    }
    if (value.startsWith("data:")) {
      setQrSrc(value);
      return;
    }
    QRCode.toDataURL(value, { margin: 1, width: 280 })
      .then(setQrSrc)
      .catch(() => setQrSrc(null));
  }, [wallet?.pendingTopUp?.qr]);

  function finish(text: string) {
    setMessage(text);
    setError("");
    setWithdrawRaw("");
    setRechargeRaw("");
    onChanged();
    window.dispatchEvent(new Event("wallet-changed"));
    return load();
  }

  async function withdraw() {
    if (!wallet || busy) return;
    const rail = country === "CO" ? wallet.rails?.co ?? "manual" : wallet.rails?.us ?? "manual";
    const presented = country === "CO"
      ? Number(withdrawRaw.replace(/[^\d]/g, ""))
      : Number(withdrawRaw.replace(",", "."));
    const dollarBalance = shownPesos !== null
      ? pesosToUsd(shownPesos)
      : presentUsdNumber(wallet.available);
    const max = country === "CO" && shownPesos !== null
      ? prizePesosNumber(shownPesos)
      : dollarBalance;
    const amount = country === "CO" && shownPesos !== null
      ? usdFromCollectedSlice(presented, wallet.available, max)
      : shownPesos !== null
        ? usdFromCollectedSlice(presented, wallet.available, dollarBalance)
        : walletUsd(withdrawRaw, country, wallet.available);
    const availableLabel = country === "CO" && shownPesos !== null
      ? formatPesos(shownPesos)
      : formatDollars(dollarBalance);
    if (amount === null || presented > max) {
      setError(`Escribe un valor mayor que cero y menor o igual al disponible (${availableLabel}).`);
      return;
    }
    if (rail === "wise" && (!routing.trim() || !account.trim() || holder.trim().length < 3 || addressLine.trim().length < 4)) {
      setError("Escribe el routing, la cuenta, el titular y la dirección en Estados Unidos.");
      return;
    }
    if (rail === "onepay" && method !== "BREB" && (!bankId || documentNumber.trim().length < 5)) {
      setError("Elige el banco y escribe el documento, la cuenta y el titular.");
      return;
    }
    if (rail !== "wise" && (!account.trim() || holder.trim().length < 3)) {
      setError("Escribe la cuenta bancaria de destino y el titular.");
      return;
    }
    setBusy("withdraw");
    setError("");
    try {
      const sent = await withdrawWallet({
        amount,
        country,
        method: rail === "wise" ? "ACH" : method,
        account: account.trim(),
        holder: holder.trim(),
        bankId,
        accountSubtype,
        documentType,
        documentNumber: documentNumber.trim(),
        routing: routing.trim(),
        accountType,
        addressLine: addressLine.trim(),
        city: city.trim(),
        state: stateCode.trim(),
        postCode: postCode.trim(),
      });
      await finish(rail === "onepay"
        ? `OnePay está enviando el valor por ${method === "BREB" ? "Bre-B" : method === "TURBO" ? "Turbo" : "ACH"}. Si el banco lo rechaza, el saldo vuelve.`
        : rail === "manual" || country !== "CO"
        ? "Retiro pedido. El administrador enviará el valor a la cuenta que escribiste."
        : rail === "wise"
        ? `Wise está enviando el valor al banco ${routing.trim()} ${account.trim()}. Si el banco lo rechaza, el saldo vuelve.`
        : sent.dispatched
        ? `Listo. El valor salió a ${method} ${account.trim()} a nombre de ${holder.trim()}. En esta prueba nadie transfiere a mano.`
        : "Retiro pedido. El saldo quedó reservado hasta que la transferencia salga a tu cuenta.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No fue posible pedir el retiro.");
    } finally {
      setBusy(null);
    }
  }

  async function recharge() {
    if (!wallet || busy) return;
    const preview = chargePreview(rechargeRaw, country);
    if (!preview) {
      setError(country === "CO"
        ? "Escribe los pesos que vas a transferir. Solo números."
        : "Escribe los dólares que vas a transferir.");
      return;
    }
    const activeRail = country === "CO" ? wallet.rails?.co ?? "manual" : wallet.rails?.us ?? "manual";
    if (country === "CO" && activeRail === "onepay" && (preview.pesos ?? 0) < 1000) {
      setError("La recarga mínima por Bre-B es 1.000 pesos.");
      return;
    }
    const amount = preview.stored;
    setBusy("recharge");
    setError("");
    try {
      const next = await rechargeWallet(amount, country);
      const sentCollect = country === "CO" ? next.collect?.co ?? next.rails?.co ?? "manual" : next.collect?.us ?? next.rails?.us ?? "manual";
      await finish(next.pendingTopUp?.provider === "onepay"
        ? next.pendingTopUp.qr
          ? `OnePay abrió el cobro de ${preview.text}. El saldo entra cuando OnePay confirme el pago.`
          : `OnePay aceptó el cobro de ${preview.text}, pero el código de prueba no trae ese valor. No se muestra y el saldo entra solo cuando OnePay confirme el pago.`
        : sentCollect === "manual" || country !== "CO"
        ? `La recarga de ${preview.text} quedó pendiente. El administrador la acredita cuando confirme el abono.`
        : sentCollect === "wise"
        ? `Transfiere ${preview.text} a la cuenta Wise, con el código que aparece abajo. El saldo entra cuando Wise avise.`
        : walletQaPayoutEnabled()
        ? `La recarga de ${preview.text} quedó en el saldo. En esta prueba entra directo, sin el banco ni el administrador.`
        : `Transfiere ${preview.text} desde tu banco con el código que aparece abajo.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No fue posible preparar la recarga.");
    } finally {
      setBusy(null);
    }
  }

  async function stake() {
    if (!wallet || busy) return;
    setBusy("stake");
    setError("");
    try {
      const result = await stakeWallet();
      await finish(result.settled
        ? "El saldo pagó la inscripción."
        : walletQaPayoutEnabled()
          ? "Se usó el saldo. Si no alcanzó, queda el resto por consignar."
          : "Avisamos al administrador para que apruebe y descuente el saldo.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No fue posible apostar con el saldo.");
    } finally {
      setBusy(null);
    }
  }

  async function cancelTopUp() {
    if (!wallet?.pendingTopUp || busy) return;
    setBusy("cancel");
    setError("");
    try {
      await cancelWalletTopUp(wallet.pendingTopUp.id);
      await finish("La recarga pendiente quedó cancelada.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No fue posible cancelar la recarga.");
    } finally {
      setBusy(null);
    }
  }

  if (!wallet) {
    return error ? <p className="mt-6 text-sm text-red-200">{error}</p> : null;
  }

  const rail = country === "CO" ? wallet.rails?.co ?? "manual" : wallet.rails?.us ?? "manual";
  const collect = country === "CO" ? wallet.collect?.co ?? wallet.rails?.co ?? rail : wallet.collect?.us ?? wallet.rails?.us ?? rail;
  const balanceLabel = country === "CO" && shownPesos !== null
    ? formatPesos(shownPesos)
    : formatDollars(shownPesos !== null ? pesosToUsd(shownPesos) : wallet.available);
  const rechargeShown = chargePreview(rechargeRaw, country);
  const unit = country === "CO" ? "pesos" : "dólares";

  return (
    <div className="mt-6 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-5">
      <p className="text-xs font-bold uppercase tracking-wider text-amber-200">Saldo</p>
      <p className="mt-2 text-sm text-slate-200">
        Disponible: <span className="font-black">{balanceLabel}</span>
      </p>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => chooseCountry("CO")}
          className={`rounded-lg px-3 py-1 text-sm font-bold ${country === "CO" ? "bg-white text-slate-950" : "border border-white/20 text-white"}`}
        >
          Colombia
        </button>
        <button
          type="button"
          onClick={() => chooseCountry("US")}
          className={`rounded-lg px-3 py-1 text-sm font-bold ${country === "US" ? "bg-white text-slate-950" : "border border-white/20 text-white"}`}
        >
          Fuera de Colombia
        </button>
      </div>
      <p className="mt-2 text-sm text-slate-300">
        {collect === "onepay"
          ? "La recarga se abre en OnePay. El saldo entra cuando OnePay confirme el pago."
          : collect === "qa" && walletQaPayoutEnabled()
          ? "Billetera de prueba, sin la llave de la pasarela. Recargar suma al saldo y retirar se marca enviado. Nadie transfiere a mano."
          : "La recarga y el retiro los confirma el administrador. El saldo entra cuando el administrador vea el abono."}
      </p>

      {focus !== "withdraw" && wallet.pendingTopUp?.qr && qrSrc && (
        <div className="mt-4">
          <img
            src={qrSrc}
            alt="Código QR de Bre-B"
            className="w-56 rounded-xl bg-white p-2"
          />
          <p className="mt-3 text-sm text-slate-200">
            Este código cobra {wallet.pendingTopUp.amountCop ? formatPesos(wallet.pendingTopUp.amountCop) : "el valor de la recarga"}. Si el banco muestra otro valor, no continúes.
          </p>
          <button
            type="button"
            onClick={() => void cancelTopUp()}
            disabled={busy !== null}
            className="mt-3 text-sm font-bold text-slate-300 underline"
          >
            {busy === "cancel" ? "Cancelando..." : "Cancelar esta recarga"}
          </button>
        </div>
      )}

      {focus !== "withdraw" && wallet.pendingTopUp && !wallet.pendingTopUp.qr && wallet.pendingTopUp.provider === "wise" && (
        <div className="mt-4 text-sm text-slate-200">
          <p>Consigna {formatDollars(wallet.pendingTopUp.amount)} por ACH y escribe el código {wallet.pendingTopUp.concept} en la referencia.</p>
          {wallet.pendingTopUp.deposit?.account ? (
            <p className="mt-2">
              {wallet.pendingTopUp.deposit.bank} · titular {wallet.pendingTopUp.deposit.holder || "la cuenta Wise"} · routing {wallet.pendingTopUp.deposit.routing} · cuenta {wallet.pendingTopUp.deposit.account}
            </p>
          ) : (
            <p className="mt-2">Wise todavía no devolvió el routing y el número de la cuenta en dólares.</p>
          )}
          <button
            type="button"
            onClick={() => void cancelTopUp()}
            disabled={busy !== null}
            className="mt-3 text-sm font-bold text-slate-300 underline"
          >
            {busy === "cancel" ? "Cancelando..." : "Cancelar esta recarga"}
          </button>
        </div>
      )}

      {focus !== "withdraw" && wallet.pendingTopUp && !wallet.pendingTopUp.qr && wallet.pendingTopUp.provider === "onepay" && (
        <div className="mt-4 text-sm text-slate-200">
          <p>
            OnePay aceptó el cobro de {wallet.pendingTopUp.amountCop ? formatPesos(wallet.pendingTopUp.amountCop) : "la recarga"}. El código de prueba no trae ese valor, así que no se muestra. El saldo entra cuando OnePay confirme el pago.
          </p>
          <button
            type="button"
            onClick={() => void cancelTopUp()}
            disabled={busy !== null}
            className="mt-3 text-sm font-bold text-slate-300 underline"
          >
            {busy === "cancel" ? "Cancelando..." : "Cancelar esta recarga"}
          </button>
        </div>
      )}

      {focus !== "withdraw" && wallet.pendingTopUp && !wallet.pendingTopUp.qr && wallet.pendingTopUp.provider !== "wise" && wallet.pendingTopUp.provider !== "onepay" && (
        <div className="mt-4">
          <BreBPaymentCard
            amount={wallet.pendingTopUp.amount}
            purpose="recharge"
            conceptCodes={[wallet.pendingTopUp.concept]}
            onVerify={async () => {
              const result = await verifyWalletTopUp(wallet.pendingTopUp!.id);
              if (result.approved) {
                await finish("El banco confirmó la recarga. El saldo ya está disponible.");
                return { ok: true, text: "Recarga confirmada." };
              }
              return {
                ok: false,
                text: "Todavía no aparece el abono. Avisamos al administrador para que lo confirme cuando el dinero esté en la cuenta.",
              };
            }}
            onVerified={() => undefined}
          />
          <button
            type="button"
            onClick={() => void cancelTopUp()}
            disabled={busy !== null}
            className="mt-3 text-sm font-bold text-slate-300 underline"
          >
            {busy === "cancel" ? "Cancelando..." : "Cancelar esta recarga"}
          </button>
        </div>
      )}

      {focus !== "withdraw" && !wallet.pendingTopUp && (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm text-slate-300">
            Recargar desde el banco ({unit})
            <input
              inputMode={country === "CO" ? "numeric" : "decimal"}
              value={rechargeRaw}
              onChange={(event) => setRechargeRaw(event.target.value)}
              className="mt-1 block w-36 rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white"
            />
          </label>
          <button
            type="button"
            onClick={() => void recharge()}
            disabled={busy !== null}
            className="rounded-xl bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
          >
            {busy === "recharge" ? "Preparando..." : rechargeShown ? `Recargar ${rechargeShown.text}` : "Recargar"}
          </button>
          <p className="w-full text-sm text-slate-200">
            {rechargeShown
              ? `El campo se lee como ${rechargeShown.text}. Ese es el cobro que se envía.`
              : `Escribe el valor en ${unit}.`}
          </p>
        </div>
      )}

      {focus !== "recharge" && <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-slate-300">
          Retirar ({unit})
          <input
            inputMode={country === "CO" ? "numeric" : "decimal"}
            value={withdrawRaw}
            onChange={(event) => setWithdrawRaw(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white"
          />
        </label>
        <label className="text-sm text-slate-300">
          Medio
          <select
            value={rail === "wise" ? "ACH" : method}
            onChange={(event) => setMethod(event.target.value as "ZELLE" | "BREB" | "ACH" | "TURBO")}
            disabled={rail === "wise"}
            className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white"
          >
            <option value="BREB">Bre-B</option>
            {rail === "onepay" && <option value="TURBO">Turbo</option>}
            {rail !== "onepay" && <option value="ZELLE">Zelle</option>}
            <option value="ACH">ACH</option>
          </select>
        </label>
        <label className="text-sm text-slate-300">
          {rail === "onepay" && method === "BREB"
            ? "Llave Bre-B"
            : accountSubtype === "ELECTRONIC_DEPOSIT" && rail === "onepay" && method !== "BREB"
            ? "Celular de la billetera"
            : rail === "wise" ? "Número de cuenta" : "Tu cuenta o llave"}
          <input
            value={account}
            onChange={(event) => setAccount(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white"
          />
        </label>
        {rail === "onepay" && method !== "BREB" && (
          <>
            <label className="text-sm text-slate-300">
              Banco
              <select value={bankId} onChange={(event) => setBankId(event.target.value)} className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white">
                <option value="">Elige el banco</option>
                {banks.map((bank) => (
                  <option key={bank.id} value={bank.id}>{bank.name}</option>
                ))}
              </select>
            </label>
            <label className="text-sm text-slate-300">
              Tipo de cuenta
              <select value={accountSubtype} onChange={(event) => setAccountSubtype(event.target.value as "SAVINGS" | "CHECKING" | "ELECTRONIC_DEPOSIT")} className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white">
                <option value="SAVINGS">Ahorros</option>
                <option value="CHECKING">Corriente</option>
                <option value="ELECTRONIC_DEPOSIT">Nequi o Daviplata</option>
              </select>
            </label>
            <label className="text-sm text-slate-300">
              Documento
              <span className="mt-1 flex gap-2">
                <select value={documentType} onChange={(event) => setDocumentType(event.target.value as "CC" | "CE" | "NIT" | "PP")} className="w-24 rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white">
                  <option value="CC">CC</option>
                  <option value="CE">CE</option>
                  <option value="NIT">NIT</option>
                  <option value="PP">Pasaporte</option>
                </select>
                <input value={documentNumber} onChange={(event) => setDocumentNumber(event.target.value)} className="block w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white" />
              </span>
            </label>
          </>
        )}
        {rail === "wise" && (
          <>
            <label className="text-sm text-slate-300">
              Routing
              <input value={routing} onChange={(event) => setRouting(event.target.value)} className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white" />
            </label>
            <label className="text-sm text-slate-300">
              Tipo de cuenta
              <select value={accountType} onChange={(event) => setAccountType(event.target.value as "CHECKING" | "SAVINGS")} className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white">
                <option value="CHECKING">Corriente</option>
                <option value="SAVINGS">Ahorros</option>
              </select>
            </label>
            <label className="text-sm text-slate-300">
              Dirección
              <input value={addressLine} onChange={(event) => setAddressLine(event.target.value)} className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white" />
            </label>
            <label className="text-sm text-slate-300">
              Ciudad
              <input value={city} onChange={(event) => setCity(event.target.value)} className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white" />
            </label>
            <label className="text-sm text-slate-300">
              Estado
              <input value={stateCode} onChange={(event) => setStateCode(event.target.value)} className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white" />
            </label>
            <label className="text-sm text-slate-300">
              Código postal
              <input value={postCode} onChange={(event) => setPostCode(event.target.value)} className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white" />
            </label>
          </>
        )}
        <label className="text-sm text-slate-300">
          Titular
          <input
            value={holder}
            onChange={(event) => setHolder(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white"
          />
        </label>
      </div>}
      {focus !== "recharge" && <button
        type="button"
        onClick={() => void withdraw()}
        disabled={busy !== null || wallet.available <= 0 || wallet.pendingWithdrawal !== null}
        className="mt-3 rounded-xl bg-white px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-50"
      >
        {busy === "withdraw" ? "Enviando..." : "Retirar a mi cuenta"}
      </button>}
      {focus !== "recharge" && wallet.pendingWithdrawal && (
        <p className="mt-3 text-sm text-amber-100">
          {rail === "onepay"
            ? "OnePay está enviando el valor a tu llave. Si el banco lo rechaza, el saldo vuelve."
            : rail === "wise"
            ? "Wise está enviando el valor a tu banco. Si lo rechaza, el saldo vuelve."
            : `Retiro de ${country === "CO" ? formatPesos(Math.round((wallet.pendingWithdrawal.amount * inscriptionCop()) / inscriptionAmount())) : formatDollars(pesosToUsd(Math.round((wallet.pendingWithdrawal.amount * inscriptionCop()) / inscriptionAmount())))} hacia ${wallet.pendingWithdrawal.method} ${wallet.pendingWithdrawal.account}. Esperando la transferencia.`}
        </p>
      )}

      {focus === "all" && <button
        type="button"
        onClick={() => void stake()}
        disabled={busy !== null || !wallet.canStake}
        className="mt-4 block rounded-xl border border-white/20 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
      >
        {busy === "stake" ? "Avisando..." : "Descontar de saldo"}
      </button>}

      {message && <p className="mt-3 text-sm font-semibold text-emerald-300">{message}</p>}
      {error && <p className="mt-3 text-sm text-red-200">{error}</p>}
    </div>
  );
}
