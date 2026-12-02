"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AuthUser, getCurrentUser, logout } from "@/lib/auth";
import { getMyPrizes, owedPrizePesos } from "@/lib/tournaments";
import { getWallet, walletSelfServiceEnabled } from "@/lib/wallet";
import PrizeNotices from "./PrizeNotices";
import { chosenUsesCop, formatDollars, formatPesos, pesosToUsd, presentUsd, saldoFromPrizePesos } from "@/lib/money";

type NavItem = { href: string; label: string };

const publicLinks: NavItem[] = [
  { href: "/", label: "Inicio" },
  { href: "/jornadas", label: "Jornadas" },
  { href: "/clasificacion", label: "Clasificación" },
  { href: "/premios", label: "Premios" },
  { href: "/reglas", label: "Reglamento" },
];

const playerLinks: NavItem[] = [
  { href: "/pronosticos", label: "Mis pronósticos" },
  { href: "/pronosticos/resultados", label: "Mis resultados" },
  { href: "/pago", label: "Mi pago" },
];

// Los controles de partidos, participantes, pagos y puntuación
// se encuentran dentro del detalle de cada torneo.
const adminLinks: NavItem[] = [
  { href: "/admin/tournaments", label: "Administrar Pollas" },
  { href: "/admin/usuarios", label: "Inscritos" },
  { href: "/admin/pagos", label: "Abonos" },
];

export default function Navbar() {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [balanceCOP, setBalanceCOP] = useState<number | null>(null);
  const [balancePesos, setBalancePesos] = useState<number | null>(null);
  const [currencyVersion, setCurrencyVersion] = useState(0);

  useEffect(() => {
    const refresh = () => setCurrencyVersion((version) => version + 1);
    window.addEventListener("display-country", refresh);
    return () => window.removeEventListener("display-country", refresh);
  }, []);

  useEffect(() => {
    const current = getCurrentUser();
    setUser(current);
    setMobileOpen(false);

    if (!current) {
      setBalanceCOP(null);
      setBalancePesos(null);
      return;
    }

    let active = true;
    const applyPrizes = () => {
      getMyPrizes()
        .then((prizes) => {
          if (!active) return;
          const prizePesos = owedPrizePesos(prizes);
          if (walletSelfServiceEnabled() && current.role === "PLAYER") {
            getWallet()
              .then((wallet) => {
                if (!active) return;
                if (prizePesos === null) {
                  setBalancePesos(null);
                  setBalanceCOP(wallet.available);
                  return;
                }
                setBalanceCOP(null);
                setBalancePesos(saldoFromPrizePesos(prizePesos, wallet.available, wallet.prizeBalance));
              })
              .catch(() => {
                if (!active) return;
                if (prizePesos === null) {
                  setBalancePesos(null);
                  setBalanceCOP(prizes.balanceCOP);
                  return;
                }
                setBalanceCOP(null);
                setBalancePesos(prizePesos);
              });
            return;
          }
          if (prizePesos === null) {
            setBalancePesos(null);
            setBalanceCOP(prizes.balanceCOP);
            return;
          }
          setBalanceCOP(null);
          setBalancePesos(prizePesos);
        })
        .catch(() => {
          if (!active) return;
          setBalanceCOP(null);
          setBalancePesos(null);
        });
    };
    applyPrizes();
    window.addEventListener("wallet-changed", applyPrizes);

    return () => {
      active = false;
      window.removeEventListener("wallet-changed", applyPrizes);
    };
  }, [pathname]);

  const isAdmin = user?.role === "ADMIN";
  const isPlayer = user?.role === "PLAYER";
  const visiblePublicLinks = (isAdmin
    ? publicLinks.filter((item) => item.href !== "/clasificacion")
    : publicLinks
  ).filter((item) => user || item.href === "/" || item.href === "/reglas");
  const roleLinks = user
    ? [
        ...(isAdmin ? adminLinks : isPlayer ? playerLinks : []),
      ]
    : [];
  const roleTitle = isAdmin ? "Administración" : "Mi juego";

  function isActive(href: string) {
    if (href === "/") return pathname === "/";
    // Evita marcar "Mis pronósticos" al visitar "Mis resultados".
    if (href === "/pronosticos") return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  function handleLogout() {
    logout();
    setUser(null);
    setMobileOpen(false);
    router.push("/");
    router.refresh();
  }

  const balanceLabel = currencyVersion >= 0 && balancePesos !== null
    ? chosenUsesCop() ? formatPesos(balancePesos) : formatDollars(pesosToUsd(balancePesos))
    : balanceCOP === null
      ? null
      : presentUsd(balanceCOP);

  function linkStyle(href: string, mobile = false) {
    const base = mobile
      ? "block rounded-xl px-4 py-3 text-sm font-semibold transition"
      : "block rounded-xl px-3 py-2 text-sm font-semibold transition";
    return `${base} ${isActive(href)
      ? "bg-red-600/20 text-red-400"
      : "text-slate-200 hover:bg-white/10 hover:text-red-400"}`;
  }

  return (
    <>
      <nav aria-label="Navegación principal" className="hidden items-center gap-1 xl:flex">
        {visiblePublicLinks.map((item) => (
          <Link key={item.href} href={item.href} className={linkStyle(item.href)}
            aria-current={isActive(item.href) ? "page" : undefined}>
            {item.label}
          </Link>
        ))}

        {user && (
          <Link href="/cuenta" className={linkStyle("/cuenta")}
            aria-current={isActive("/cuenta") ? "page" : undefined}>
            Mi cuenta
          </Link>
        )}

        {user ? (
          <>
            <PrizeNotices />
            {balanceLabel && (
              <Link href="/cuenta#recargar" className="ml-2 rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-right hover:border-red-500">
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Saldo</p>
                <p className="text-sm font-black text-white">{balanceLabel}</p>
              </Link>
            )}
            <Link href="/cuenta" className="ml-2 min-w-0 border-l border-slate-700 pl-4 text-right">
              <p className="max-w-32 truncate text-sm font-bold text-white" title={user.name}>{user.name}</p>
              <p className="text-xs text-slate-400">{isAdmin ? "Administrador" : "Jugador"}</p>
            </Link>
            <button type="button" onClick={handleLogout}
              className="ml-2 rounded-xl border border-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-600">
              Salir
            </button>
          </>
        ) : (
          <>
            <Link href="/login" className="ml-2 rounded-xl border border-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-600">Ingresar</Link>
            <Link href="/register" className="rounded-xl bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700">Registrarse</Link>
          </>
        )}
      </nav>

      {user && (
        <div className="xl:hidden">
          <PrizeNotices />
        </div>
      )}

      <button type="button" aria-label={mobileOpen ? "Cerrar menú" : "Abrir menú"}
        aria-controls="golpro-mobile-menu" aria-expanded={mobileOpen}
        onClick={() => setMobileOpen((open) => !open)}
        className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-white transition hover:border-red-500 xl:hidden">
        <span className="text-2xl leading-none" aria-hidden="true">{mobileOpen ? "×" : "☰"}</span>
      </button>

      {mobileOpen && (
        <div id="golpro-mobile-menu" className="absolute left-4 right-4 top-full z-[60] mt-2 max-h-[calc(100vh-6rem-env(safe-area-inset-top))] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-950 p-4 shadow-2xl xl:hidden">
          <nav aria-label="Navegación móvil" className="flex flex-col gap-1">
            {visiblePublicLinks.map((item) => (
              <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)} className={linkStyle(item.href, true)}>{item.label}</Link>
            ))}
            {user && (
              <>
                <p className="mt-3 border-t border-slate-800 px-4 pt-4 text-xs font-bold uppercase tracking-widest text-red-400">Mi cuenta</p>
                <Link href="/cuenta#recargar" onClick={() => setMobileOpen(false)} className="block rounded-xl px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-white/10">Recargar</Link>
                <Link href="/cuenta#retiros" onClick={() => setMobileOpen(false)} className="block rounded-xl px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-white/10">Retiros</Link>
                <Link href="/cuenta#movimientos" onClick={() => setMobileOpen(false)} className="block rounded-xl px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-white/10">Historial de transacciones</Link>
                <Link href="/cuenta#premios" onClick={() => setMobileOpen(false)} className="block rounded-xl px-4 py-3 text-sm font-semibold text-slate-200 hover:bg-white/10">Historial de premios</Link>
                <p className="mt-3 px-4 text-xs font-bold uppercase tracking-widest text-slate-500">{roleTitle}</p>
                {roleLinks.map((item) => (
                  <Link key={item.href} href={item.href} onClick={() => setMobileOpen(false)} className={linkStyle(item.href, true)}>{item.label}</Link>
                ))}
                {isAdmin && <p className="px-4 py-2 text-xs text-slate-400">Abre una Polla para administrar partidos, participantes, pagos, puntuación y ranking.</p>}
              </>
            )}
            {user ? (
              <>
                <div className="mt-3 border-t border-slate-800 px-4 pt-4">
                  <Link href="/cuenta" onClick={() => setMobileOpen(false)} className="font-bold text-white">{user.name}</Link>
                  <p className="text-xs text-slate-400">{isAdmin ? "Administrador" : "Jugador"}</p>
                  {balanceLabel && (
                    <Link href="/cuenta#recargar" onClick={() => setMobileOpen(false)} className="mt-3 block rounded-xl border border-white/10 bg-slate-900 px-4 py-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Saldo</p>
                      <p className="text-lg font-black text-white">{balanceLabel}</p>
                    </Link>
                  )}
                </div>
                <button type="button" onClick={handleLogout} className="mt-2 rounded-xl border border-red-600 px-4 py-3 text-left text-sm font-semibold text-white hover:bg-red-600">Salir</button>
              </>
            ) : (
              <>
                <Link href="/login" onClick={() => setMobileOpen(false)} className={linkStyle("/login", true)}>Ingresar</Link>
                <Link href="/register" onClick={() => setMobileOpen(false)} className="rounded-xl bg-red-600 px-4 py-3 text-sm font-semibold text-white">Registrarse</Link>
              </>
            )}
          </nav>
        </div>
      )}
    </>
  );
}
