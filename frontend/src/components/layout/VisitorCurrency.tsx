"use client";

import { useEffect, useState } from "react";

import { apiFetch } from "@/lib/api";
import { setVisitorCurrency } from "@/lib/money";

export default function VisitorCurrency({
  children,
}: {
  children: React.ReactNode;
}) {
  const [, setVersion] = useState(0);

  useEffect(() => {
    const refresh = () => setVersion((version) => version + 1);
    window.addEventListener("display-country", refresh);
    return () => window.removeEventListener("display-country", refresh);
  }, []);

  useEffect(() => {
    let active = true;
    apiFetch<{ currency: "USD" | "COP" }>("/visitor/country")
      .then((result) => {
        if (!active) return;
        setVisitorCurrency(result.currency === "COP" ? "COP" : "USD");
        setVersion((version) => version + 1);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  return children;
}
