"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import AccountMenu from "@/components/layout/AccountMenu";
import Header from "@/components/layout/Header";
import QaWallet from "@/components/wallet/QaWallet";
import { getCurrentUser } from "@/lib/auth";
import { presentPrizePesos, presentUsd } from "@/lib/money";
import { getMyPrizes, type MyPrize } from "@/lib/tournaments";
import {
  getWalletActivity,
  walletSelfServiceEnabled,
  type WalletActivityItem,
} from "@/lib/wallet";

type Section = "recargar" | "retiros" | "movimientos" | "premios";

const sections: Array<{ id: Section; label: string }> = [
  { id: "recargar", label: "Recargar" },
  { id: "retiros", label: "Retiros" },
  { id: "movimientos", label: "Historial de transacciones" },
  { id: "premios", label: "Historial de premios" },
];

function sectionFromHash(): Section {
  const value = window.location.hash.replace("#", "");
  return sections.some((item) => item.id === value) ? value as Section : "recargar";
}

export default function CuentaPage() {
  const router = useRouter();
  const [section, setSection] = useState<Section>("recargar");
  const [prizes, setPrizes] = useState<MyPrize[] | null>(null);
  const [activity, setActivity] = useState<WalletActivityItem[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const current = getCurrentUser();
    if (!current) {
      router.replace("/login");
      return;
    }
    setSection(sectionFromHash());
    const onHash = () => setSection(sectionFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [router]);

  useEffect(() => {
    if (section !== "premios") return;
    getMyPrizes()
      .then((result) => setPrizes(result.history))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "No fue posible consultar los premios.");
      });
  }, [section]);

  useEffect(() => {
    if (section !== "movimientos") return;
    getWalletActivity()
      .then((result) => setActivity(result.items))
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "No fue posible consultar las transacciones.");
      });
  }, [section]);

  function open(next: Section) {
    setError("");
    setSection(next);
    window.history.replaceState(null, "", `/cuenta#${next}`);
  }

  return (
    <main className="min-h-screen bg-[#071321] text-white">
      <Header />
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 pb-16 pt-[calc(7rem+env(safe-area-inset-top))] sm:px-6 lg:flex-row">
        <AccountMenu section={section} onSection={open} />

        <section className="min-w-0 flex-1">
          <h1 className="text-3xl font-black">
            {sections.find((item) => item.id === section)?.label}
          </h1>
          {section === "recargar" && walletSelfServiceEnabled() && (
            <QaWallet focus="recharge" onChanged={() => setActivity(null)} />
          )}
          {section === "retiros" && walletSelfServiceEnabled() && (
            <QaWallet focus="withdraw" onChanged={() => setActivity(null)} />
          )}
          {section === "movimientos" && (
            <ActivityList items={activity} />
          )}
          {section === "premios" && (
            <PrizeList prizes={prizes} />
          )}
          {error && <p className="mt-4 text-sm text-red-200">{error}</p>}
        </section>
      </div>
    </main>
  );
}

function ActivityList({ items }: { items: WalletActivityItem[] | null }) {
  if (!items) return <p className="mt-6 text-slate-300">Cargando transacciones...</p>;
  if (items.length === 0) {
    return <p className="mt-6 rounded-xl bg-white/5 p-5 text-slate-300">Todavía no hay recargas ni retiros.</p>;
  }
  return (
    <ul className="mt-6 space-y-3">
      {items.map((item) => (
        <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 p-4">
          <div>
            <p className="font-bold">{kindLabel(item.kind)}</p>
            <p className="mt-1 text-sm text-slate-400">
              {item.detail} · {statusLabel(item.status)} · {new Date(item.createdAt).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Bogota" })}
            </p>
          </div>
          <p className="text-lg font-black">{presentPrizePesos(item.amountPesos)}</p>
        </li>
      ))}
    </ul>
  );
}

function PrizeList({ prizes }: { prizes: MyPrize[] | null }) {
  if (!prizes) return <p className="mt-6 text-slate-300">Cargando premios...</p>;
  if (prizes.length === 0) {
    return <p className="mt-6 rounded-xl bg-white/5 p-5 text-slate-300">Aún no tienes premios acreditados.</p>;
  }
  return (
    <ul className="mt-6 space-y-3">
      {prizes.map((prize, index) => (
        <li key={`${prize.tournamentId}-${index}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-950/60 p-4">
          <div>
            <p className="font-bold">{prize.tournamentName}</p>
            <p className="mt-1 text-sm text-slate-400">
              {prize.paid
                ? "Premio pagado"
                : `Puesto ${prize.position} · ${prize.points} pts${prize.provisional || !prize.closedAt ? " · Provisional" : ""}`}
            </p>
          </div>
          <p className={`text-lg font-black ${prize.paid ? "text-slate-500 line-through" : ""}`}>
            {typeof prize.prizePesos === "number" ? presentPrizePesos(prize.prizePesos) : presentUsd(prize.amountCOP)}
          </p>
        </li>
      ))}
    </ul>
  );
}

function kindLabel(kind: WalletActivityItem["kind"]) {
  if (kind === "RECHARGE") return "Recarga";
  if (kind === "WITHDRAWAL") return "Retiro";
  return "Descuento de saldo";
}

function statusLabel(status: string) {
  if (status === "APPROVED") return "Aprobada";
  if (status === "PENDING") return "Pendiente";
  if (status === "PROCESSING") return "En proceso";
  if (status === "SENT") return "Enviada";
  if (status === "CANCELLED") return "Cancelada";
  if (status === "FAILED") return "Fallida";
  if (status === "REJECTED") return "Rechazada";
  return status;
}
