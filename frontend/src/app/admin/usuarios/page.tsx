"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";

import { getCurrentUser, isAuthenticated } from "@/lib/auth";
import { apiFetch } from "@/lib/api";
import { presentPrizePesos } from "@/lib/money";
import { deductPrizeBalance } from "@/lib/tournaments";
import { rejectWalletWithdrawal, sendWalletWithdrawal } from "@/lib/wallet";

type PendingWithdrawal = {
  id: number;
  amount: number;
  amountPesos: number;
  method: string;
  account: string;
  holder: string;
  status: string;
};

type RegisteredUser = {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  createdAt: string;
  tournaments: { id: number; name: string }[];
  prizeBalancePesos: number;
  withdrawal: PendingWithdrawal | null;
};

function payoutMethod(method: string) {
  if (method === "ZELLE") return "Zelle";
  if (method === "BREB") return "Bre-B";
  if (method === "ACH") return "ACH";
  return method;
}

function whatsappHref(phone: string) {
  const digits = phone.replace(/\D/g, "");
  return digits ? `https://wa.me/${digits}` : null;
}

export default function RegisteredUsersPage() {
  const router = useRouter();
  const [users, setUsers] = useState<RegisteredUser[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [deductingUserId, setDeductingUserId] = useState<number | null>(null);
  const [deductAmounts, setDeductAmounts] = useState<Record<number, string>>({});

  async function load() {
    try {
      setLoading(true);
      setError("");
      const data = await apiFetch<RegisteredUser[]>("/users");
      setUsers(data);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "No fue posible cargar los inscritos.",
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const current = getCurrentUser();

    if (!isAuthenticated()) {
      router.replace("/login");
      return;
    }

    if (!current || current.role !== "ADMIN") {
      router.replace("/");
      return;
    }

    void load();
  }, [router]);

  async function deductBalance(userId: number, maxPesos: number) {
    const pesos = Number((deductAmounts[userId] ?? "").replace(/[^\d]/g, ""));
    if (!Number.isInteger(pesos) || pesos <= 0 || pesos > maxPesos) {
      setError("Escribe cuánto deseas descontar, un valor mayor que cero y menor o igual al saldo.");
      return;
    }
    setDeductingUserId(userId);
    setError("");
    try {
      await deductPrizeBalance(userId, pesos);
      setDeductAmounts((current) => {
        const next = { ...current };
        delete next[userId];
        return next;
      });
      await load();
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "No fue posible descontar el saldo.",
      );
    } finally {
      setDeductingUserId(null);
    }
  }

  async function manageWithdrawal(id: number, action: "sent" | "reject") {
    setBusyId(id);
    setError("");
    try {
      if (action === "sent") await sendWalletWithdrawal(id);
      else await rejectWalletWithdrawal(id);
      await load();
    } catch (actionError) {
      setError(
        actionError instanceof Error
          ? actionError.message
          : "No fue posible actualizar el retiro.",
      );
    } finally {
      setBusyId(null);
    }
  }

  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    const matched = term
      ? users.filter((user) =>
          [user.name, user.email, user.phone ?? ""]
            .join(" ")
            .toLowerCase()
            .includes(term),
        )
      : users;

    return [...matched].sort((left, right) => {
      const byBalance = (right.prizeBalancePesos ?? 0) - (left.prizeBalancePesos ?? 0);
      if (byBalance !== 0) return byBalance;
      return left.name.localeCompare(right.name, "es");
    });
  }, [query, users]);

  return (
    <div>
        <p className="text-sm font-bold uppercase tracking-[0.2em] text-red-400">
          Administración
        </p>
        <h1 className="mt-2 text-4xl font-black">Inscritos</h1>
        <p className="mt-3 max-w-2xl text-slate-400">
          Datos de contacto, saldo de premios y retiros pendientes de cada persona.
        </p>

        <label className="mt-8 block">
          <span className="mb-2 block text-sm text-slate-300">Buscar</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Nombre, correo o celular"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 outline-none focus:border-red-500"
          />
        </label>

        {loading && (
          <p className="mt-8 text-slate-400">Cargando inscritos...</p>
        )}

        {error && (
          <p role="alert" className="mt-8 rounded-xl border border-red-500/30 bg-red-950/30 p-4 text-red-300">
            {error}
          </p>
        )}

        {!loading && !error && visible.length === 0 && (
          <p className="mt-8 text-slate-400">No hay inscritos para mostrar.</p>
        )}

        {!loading && !error && visible.length > 0 && (
          <div className="mt-6 overflow-x-auto rounded-2xl border border-white/10">
            <table className="w-full min-w-[980px] border-collapse text-sm">
              <thead className="bg-slate-900 text-left text-xs font-bold uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="px-4 py-3">Nombre</th>
                  <th className="px-4 py-3">Correo</th>
                  <th className="px-4 py-3">Celular</th>
                  <th className="px-4 py-3">Saldo de premios</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((user) => {
                  const whatsapp = user.phone ? whatsappHref(user.phone) : null;

                  return (
                    <tr key={user.id} className="border-t border-white/10 bg-[#071321]">
                      <td className="whitespace-nowrap px-4 py-3 font-bold text-white">
                        {user.name}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-300">
                        {user.email}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-300">
                        {user.phone ?? "Sin celular"}
                      </td>
                      <td className="px-4 py-3">
                        <p className="whitespace-nowrap font-black text-white">
                          {presentPrizePesos(user.prizeBalancePesos ?? 0)}
                        </p>
                        {user.withdrawal && (
                          <div className="mt-2 max-w-xs text-xs text-slate-300">
                            <p>
                              Retiro {payoutMethod(user.withdrawal.method)}
                              {" · "}
                              {presentPrizePesos(user.withdrawal.amountPesos)}
                            </p>
                            <p className="mt-1 break-all">{user.withdrawal.holder}</p>
                            <p className="break-all text-slate-400">{user.withdrawal.account}</p>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={busyId === user.withdrawal.id}
                                onClick={() => void manageWithdrawal(user.withdrawal!.id, "sent")}
                                className="rounded-lg bg-emerald-600 px-3 py-1.5 font-bold text-white hover:bg-emerald-500 disabled:opacity-60"
                              >
                                Ya envié la transferencia
                              </button>
                              <button
                                type="button"
                                disabled={busyId === user.withdrawal.id}
                                onClick={() => void manageWithdrawal(user.withdrawal!.id, "reject")}
                                className="rounded-lg border border-white/15 px-3 py-1.5 font-bold hover:bg-white/10 disabled:opacity-60"
                              >
                                Devolver el saldo
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-2">
                          {(user.prizeBalancePesos ?? 0) > 0 && (
                            <>
                              <input
                                inputMode="numeric"
                                aria-label={`Cuánto descontar a ${user.name}`}
                                placeholder="Cuánto"
                                value={deductAmounts[user.id] ?? ""}
                                onChange={(event) => setDeductAmounts((current) => ({
                                  ...current,
                                  [user.id]: event.target.value,
                                }))}
                                className="w-28 rounded-xl border border-white/15 bg-slate-950 px-3 py-2 text-sm text-white outline-none focus:border-red-500"
                              />
                              <button
                                type="button"
                                disabled={deductingUserId !== null || busyId !== null}
                                onClick={() => void deductBalance(user.id, user.prizeBalancePesos ?? 0)}
                                className="whitespace-nowrap rounded-xl bg-red-600 px-4 py-2 text-sm font-bold hover:bg-red-500 disabled:opacity-60"
                              >
                                {deductingUserId === user.id ? "Descontando..." : "Descontar saldo"}
                              </button>
                            </>
                          )}
                          {whatsapp && (
                            <a
                              href={whatsapp}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="whitespace-nowrap rounded-xl border border-white/10 px-4 py-2 text-sm font-bold hover:bg-white/10"
                            >
                              Escribir por WhatsApp
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
    </div>
  );
}
