"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { getCurrentUser } from "@/lib/auth";

export type AccountSection = "recargar" | "retiros" | "movimientos" | "premios";

const sections: Array<{ id: AccountSection; label: string }> = [
  { id: "recargar", label: "Recargar" },
  { id: "retiros", label: "Retiros" },
  { id: "movimientos", label: "Historial de transacciones" },
  { id: "premios", label: "Historial de premios" },
];

const adminLinks = [
  { href: "/admin/tournaments", label: "Administrar Pollas" },
  { href: "/admin/usuarios", label: "Inscritos" },
  { href: "/admin/pagos", label: "Abonos" },
];

function itemClass(active: boolean) {
  return `block w-full rounded-xl px-3 py-3 text-left text-sm font-semibold transition ${active
    ? "bg-red-600 text-white"
    : "text-slate-200 hover:bg-white/5"}`;
}

function adminCurrent(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function AccountMenu({
  section,
  onSection,
}: {
  section?: AccountSection;
  onSection?: (section: AccountSection) => void;
}) {
  const pathname = usePathname();
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    setIsAdmin(getCurrentUser()?.role === "ADMIN");
  }, [pathname]);

  return (
    <aside className="w-full shrink-0 rounded-2xl border border-white/10 bg-[#0b1830] p-3 lg:w-64">
      <p className="px-3 pb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-red-400">
        Mi cuenta
      </p>
      <nav className="flex flex-col gap-1" aria-label="Mi cuenta">
        {sections.map((item) => onSection ? (
          <button
            key={item.id}
            type="button"
            onClick={() => onSection(item.id)}
            aria-current={section === item.id ? "page" : undefined}
            className={itemClass(section === item.id)}
          >
            {item.label}
          </button>
        ) : (
          <Link
            key={item.id}
            href={`/cuenta#${item.id}`}
            className={itemClass(false)}
          >
            {item.label}
          </Link>
        ))}
      </nav>
      {isAdmin && (
        <>
          <p className="mt-6 px-3 text-[11px] font-bold uppercase tracking-[0.18em] text-slate-500">
            Administración
          </p>
          <nav className="mt-2 flex flex-col gap-1" aria-label="Administración">
            {adminLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={adminCurrent(pathname, item.href) ? "page" : undefined}
                className={itemClass(adminCurrent(pathname, item.href))}
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </>
      )}
    </aside>
  );
}
