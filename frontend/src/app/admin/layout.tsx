"use client";

import AccountMenu from "@/components/layout/AccountMenu";
import Header from "@/components/layout/Header";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#071321] text-white">
      <Header />
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 pb-16 pt-[calc(7rem+env(safe-area-inset-top))] sm:px-6 lg:flex-row">
        <AccountMenu />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
