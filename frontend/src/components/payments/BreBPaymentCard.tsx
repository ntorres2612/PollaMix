"use client";

import Image from "next/image";
import { useEffect, useState } from "react";

import {
  achAccount,
  arqBreBKey,
  daleBreBKey,
  presentInscription,
  presentUsd,
  presentWalletSaldo,
  zelleAccount,
} from "@/lib/money";
import { getMyPrizes, owedPrizePesos, verifyMyPayments } from "@/lib/tournaments";
import { getWallet, stakeWallet, walletSelfServiceEnabled } from "@/lib/wallet";

interface BreBPaymentCardProps {
  amount: number;
  inscriptionPesos?: number;
  currency?: "COP" | "USD";
  conceptCodes?: string[];
  purpose?: "inscription" | "recharge";
  onVerified?: () => void;
  onVerify?: () => Promise<{ ok: boolean; text: string }>;
}

interface PaymentMethod {
  id: string;
  logo: string;
  logoAlt: string;
  logoClassName: string;
  logoFrame?: string;
  title: string;
  hint: string;
  label: string;
  value: string;
}

export default function BreBPaymentCard({
  amount,
  inscriptionPesos,
  conceptCodes = [],
  purpose = "inscription",
  onVerified,
  onVerify,
}: BreBPaymentCardProps) {
  const [copied, setCopied] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [available, setAvailable] = useState<number | null>(null);
  const [availableLabel, setAvailableLabel] = useState<string | null>(null);
  const [prizePesos, setPrizePesos] = useState<number | null>(null);
  const [deducting, setDeducting] = useState(false);
  const [deductNotice, setDeductNotice] = useState("");
  const paymentId = conceptCodes
    .map((code) => /^GP(\d+)$/i.exec(code)?.[1])
    .map((value) => Number(value))
    .find((id) => Number.isInteger(id) && id > 0) ?? null;
  const canDeduct = purpose === "inscription"
    && walletSelfServiceEnabled()
    && available !== null
    && available > 0
    && paymentId !== null
    && (
      (prizePesos !== null && prizePesos > 0)
      || Math.round(available * 100) >= Math.round(amount * 100)
    );

  useEffect(() => {
    if (purpose !== "inscription" || !walletSelfServiceEnabled()) return;
    let active = true;
    Promise.all([getWallet(), getMyPrizes().catch(() => null)])
      .then(([wallet, prizes]) => {
        if (!active) return;
        setAvailable(wallet.available);
        const pesos = prizes ? owedPrizePesos(prizes) : null;
        setPrizePesos(pesos);
        setAvailableLabel(presentWalletSaldo(pesos, wallet.available, wallet.prizeBalance));
      })
      .catch(() => {
        if (!active) return;
        setAvailable(null);
        setAvailableLabel(null);
        setPrizePesos(null);
      });
    return () => {
      active = false;
    };
  }, [purpose]);

  async function deductBalance() {
    if (!canDeduct || paymentId === null || deducting) return;
    setDeducting(true);
    setDeductNotice("");
    try {
      await stakeWallet(paymentId);
      setDeductNotice("Avisamos al administrador para que apruebe y descuente el saldo.");
    } catch (error) {
      setDeductNotice(error instanceof Error ? error.message : "No fue posible pedir el descuento.");
    } finally {
      setDeducting(false);
    }
  }
  const displayAmount = purpose === "recharge" ? presentUsd(amount) : presentInscription(amount, "USD", inscriptionPesos);
  const valueLabel = purpose === "recharge" ? "Valor a transferir" : "Valor de inscripción";
  const methods: PaymentMethod[] = [
    {
      id: "zelle",
      logo: "/logos/zelle-logo.svg",
      logoAlt: "Zelle",
      logoClassName: "h-10 w-auto rounded-md",
      title: "Zelle",
      hint: `En tu banco elige Zelle y envía ${displayAmount} a este número.`,
      label: "Número",
      value: zelleAccount(),
    },
    {
      id: "dale",
      logo: "/logos/dale-logo.svg",
      logoAlt: "dale",
      logoClassName: "h-7 w-auto",
      logoFrame: "inline-flex items-center rounded-lg bg-white px-3 py-1.5",
      title: "Bre-B de dale",
      hint: `En tu banco elige Bre-B, pega esta llave y envía ${displayAmount}.`,
      label: "Llave",
      value: daleBreBKey(),
    },
    {
      id: "arq",
      logo: "/logos/arq-logo.svg",
      logoAlt: "ARQ",
      logoClassName: "h-8 w-auto",
      title: "Bre-B de ARQ",
      hint: `En tu banco elige Bre-B, pega esta llave y envía ${displayAmount}.`,
      label: "Llave",
      value: arqBreBKey(),
    },
    {
      id: "ach",
      logo: "/logos/ach-logo.svg",
      logoAlt: "ACH",
      logoClassName: "h-10 w-auto",
      title: "Transferencia por ACH",
      hint: `Haz una transferencia ACH y envía ${displayAmount} a esta cuenta.`,
      label: "Cuenta",
      value: achAccount(),
    },
  ];

  async function verifyPayment() {
    if (checking) return;
    setChecking(true);
    setNotice(null);
    try {
      if (onVerify) {
        const result = await onVerify();
        setNotice(result);
        if (result.ok) onVerified?.();
        return;
      }
      const paymentIds = conceptCodes
        .map((code) => Number(code.replace(/^GP/i, "")))
        .filter((id) => Number.isInteger(id) && id > 0);
      const result = await verifyMyPayments(paymentIds);
      const approved = result.payments.filter((payment) => payment.approved);
      if (result.payments.length > 0 && approved.length === result.payments.length) {
        setNotice({
          ok: true,
          text: "Pago verificado. Tu inscripción quedó activa.",
        });
        onVerified?.();
        return;
      }
      if (approved.length > 0) {
        setNotice({
          ok: false,
          text: `Se verificaron ${approved.length} de ${result.payments.length} pagos. Avisamos al administrador para que apruebe los que siguen pendientes.`,
        });
        return;
      }
      setNotice({
        ok: false,
        text: result.notified
          ? "Avisamos al administrador para que verifique el pago y lo apruebe."
          : "No hay un pago pendiente para verificar.",
      });
    } catch (error) {
      setNotice({
        ok: false,
        text: error instanceof Error ? error.message : "No fue posible verificar el pago.",
      });
    } finally {
      setChecking(false);
    }
  }

  async function copyText(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
      return;
    } catch {
      // El navegador puede negar el portapapeles.
    }

    try {
      const input = document.createElement("textarea");
      input.value = value;
      input.setAttribute("readonly", "");
      input.style.position = "fixed";
      input.style.left = "-9999px";
      document.body.appendChild(input);
      input.select();
      const ok = document.execCommand("copy");
      input.remove();
      setCopied(ok ? value : null);
    } catch {
      setCopied(null);
    }
  }

  return (
    <section className="mt-6 rounded-3xl border border-red-500/30 bg-[#0b1220] p-6 text-center">
      {canDeduct && (
        <div className="mb-5 rounded-2xl border border-emerald-400/40 bg-emerald-500/10 p-4 text-left">
          <p className="text-sm font-bold text-emerald-100">
            Tienes saldo disponible: {availableLabel ?? presentUsd(available ?? 0)}
          </p>
          <button
            type="button"
            onClick={() => void deductBalance()}
            disabled={deducting}
            className="mt-3 w-full rounded-xl bg-white px-4 py-3 text-sm font-black uppercase tracking-wide text-slate-950 disabled:opacity-60"
          >
            {deducting ? "Avisando..." : "Descontar de saldo"}
          </button>
          {deductNotice && (
            <p className="mt-3 text-sm font-semibold text-amber-100">{deductNotice}</p>
          )}
        </div>
      )}
      <Image
        src="/logos/totalgol-card.jpg"
        alt="Total Gol"
        width={928}
        height={656}
        className="mx-auto h-28 w-auto rounded-2xl"
      />

      <p className="mt-4 text-xs font-black uppercase tracking-widest text-red-400">
        Pago
      </p>

      <h3 className="mt-2 text-2xl font-black text-white">
        Zelle, Bre-B o ACH
      </h3>

      <p className="mt-2 text-sm leading-6 text-slate-300">
        Paga {displayAmount} por Zelle, por Bre-B de dale, por Bre-B de ARQ o por transferencia ACH.
      </p>

      <div className="mt-5 space-y-4 text-left">
        {methods.map((method) => (
          <div key={method.id} className="rounded-2xl border border-white/10 bg-white/5 p-4">
            {method.logoFrame ? (
              <span className={method.logoFrame}>
                <img
                  src={method.logo}
                  alt={method.logoAlt}
                  className={method.logoClassName}
                />
              </span>
            ) : (
              <img
                src={method.logo}
                alt={method.logoAlt}
                className={method.logoClassName}
              />
            )}
            <p className="mt-3 text-xs font-black uppercase tracking-widest text-red-400">
              {method.title}
            </p>
            <p className="mt-1 text-sm text-slate-300">{method.hint}</p>
            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/70 px-4 py-3">
              <span>
                <span className="block text-xs font-bold uppercase tracking-wide text-slate-400">
                  {method.label}
                </span>
                <span className="mt-1 block break-all text-base font-black text-white">
                  {method.value}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void copyText(method.value)}
                className="shrink-0 rounded-lg border border-white/20 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/10"
              >
                {copied === method.value ? "Copiado" : "Copiar"}
              </button>
            </div>
          </div>
        ))}
      </div>

      {conceptCodes.length > 0 && (
        <div className="mt-5 rounded-xl border border-amber-400/30 bg-amber-950/30 p-4 text-left">
          <p className="text-sm font-bold text-amber-200">
            En el mensaje de la transferencia escribe este código
          </p>
          <ul className="mt-3 space-y-2">
            {conceptCodes.map((code) => (
              <li key={code} className="flex items-center justify-between gap-3">
                <span className="text-xl font-black tracking-wide text-white">
                  {code}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(code)}
                  className="rounded-lg border border-white/20 px-3 py-1.5 text-xs font-bold text-white hover:bg-white/10"
                >
                  {copied === code ? "Copiado" : "Copiar"}
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-5 text-amber-100/80">
            {purpose === "recharge"
              ? "El saldo sube cuando el banco avisa este código y el valor."
              : "Total Gol reconoce el pago por el remitente y por el valor de la inscripción, y avisa cuando la polla queda habilitada."}
          </p>
        </div>
      )}

      <div className="mt-5 rounded-xl border border-white/10 bg-white/5 p-4">
        <p className="text-sm text-slate-400">
          {valueLabel}
        </p>
        <p className="mt-1 text-3xl font-black text-white">
          {displayAmount}
        </p>
        <p className="mt-4 rounded-xl border border-amber-400/30 bg-amber-950/40 px-4 py-3 text-sm font-bold leading-6 text-amber-100">
          Cuando el pago ya se haya realizado, pulsa Verificar pago.
        </p>
        <button
          type="button"
          onClick={() => void verifyPayment()}
          disabled={checking}
          className="mt-4 w-full rounded-xl bg-white px-6 py-3 text-sm font-black uppercase tracking-wide text-slate-950 hover:bg-slate-200 disabled:opacity-60"
        >
          {checking ? "Verificando..." : "Verificar pago"}
        </button>
        {notice && (
          <p className={`mt-3 text-sm font-bold ${notice.ok ? "text-emerald-300" : "text-amber-200"}`}>
            {notice.text}
          </p>
        )}
      </div>

      <p className="mt-4 text-xs leading-relaxed text-slate-400">
        {purpose === "recharge"
          ? `Transfiere ${displayAmount} desde tu banco y escribe el código en el mensaje.`
          : `Cualquiera de estos pagos deja la inscripción activa. Escribe ${displayAmount} antes de confirmar y conserva el comprobante.`}
      </p>
    </section>
  );
}
