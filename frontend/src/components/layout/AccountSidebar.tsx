"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import type { AuthUser } from "@/lib/auth";

type Item = { href: string; label: string };

const playerLinks: Item[] = [
  { href: "/pronosticos", label: "Mis pronósticos" },
  { href: "/pronosticos/resultados", label: "Mis resultados" },
  { href: "/pago", label: "Mi pago" },
  { href: "/premios", label: "Premios" },
];

const adminLinks: Item[] = [
  { href: "/admin/tournaments", label: "Administrar Pollas" },
  { href: "/admin/usuarios", label: "Inscritos" },
  { href: "/admin/pagos", label: "Abonos" },
];

export function isAccountPath(pathname: string) {
  return pathname === "/perfil"
    || pathname === "/pago"
    || pathname === "/premios"
    || pathname.startsWith("/pronosticos");
}

function isCurrent(pathname: string, href: string) {
  if (href === "/pronosticos") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function AccountSidebar({ user }: { user: AuthUser }) {
  const pathname = usePathname();
  const others = user.role === "ADMIN" ? adminLinks : playerLinks;

  return (
    <aside
      aria-label="Cuenta"
      className="fixed left-0 z-40 hidden w-64 overflow-y-auto border-r border-white/10 bg-[#071321] px-3 py-5 xl:block"
      style={{
        top: "calc(5rem + env(safe-area-inset-top))",
        height: "calc(100vh - 5rem - env(safe-area-inset-top))",
      }}
    >
      <p className="px-3 text-[11px] font-bold uppercase tracking-[0.18em] text-red-400">
        Mi cuenta
      </p>

      <p className="mt-6 px-3 text-[11px] font-bold uppercase tracking-[0.18em] text-slate-500">
        {user.role === "ADMIN" ? "Administración" : "Mi juego"}
      </p>
      <nav className="mt-2 flex flex-col gap-1">
        {others.map((item) => {
          const current = isCurrent(pathname, item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={current ? "page" : undefined}
              className={rowClass(current)}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      {user.role === "ADMIN" && (
        <p className="mt-4 px-3 text-xs leading-relaxed text-slate-500">
          Selecciona una Polla para gestionar partidos, participantes, pagos, puntuación y ranking.
        </p>
      )}
    </aside>
  );
}

function rowClass(current: boolean) {
  return `mt-1 block rounded-xl px-3 py-3 text-sm font-semibold transition ${current
    ? "bg-red-600 text-white shadow-lg shadow-red-950/40"
    : "text-slate-200 hover:bg-white/5 hover:text-white"}`;
}
