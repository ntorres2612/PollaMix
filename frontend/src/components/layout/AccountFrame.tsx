"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

import { getCurrentUser, type AuthUser } from "@/lib/auth";
import AccountSidebar, { isAccountPath } from "./AccountSidebar";

export default function AccountFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [user, setUser] = useState<AuthUser | null>(null);

  useEffect(() => {
    setUser(getCurrentUser());
  }, [pathname]);

  const show = Boolean(user) && isAccountPath(pathname);

  return (
    <>
      {show && user && <AccountSidebar user={user} />}
      <div className={show ? "xl:pl-64" : undefined}>{children}</div>
    </>
  );
}
