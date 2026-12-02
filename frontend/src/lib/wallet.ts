import { apiFetch } from "@/lib/api";

export type WalletTopUp = {
  id: number;
  amount: number;
  status: string;
  concept: string;
  qr?: string | null;
  amountCop?: number | null;
  provider?: "onepay" | "wise" | string | null;
  deposit?: {
    holder: string;
    routing: string;
    account: string;
    bank: string;
  } | null;
};

export type WalletWithdrawal = {
  id: number;
  amount: number;
  method: string;
  account: string;
  holder: string;
  status: string;
};

export type PlayerWallet = {
  enabled: boolean;
  prizeBalance: number;
  credit: number;
  available: number;
  inscription: number | null;
  tournamentId: number | null;
  tournamentName: string | null;
  entryId: number | null;
  canStake: boolean;
  pendingTopUp: WalletTopUp | null;
  pendingWithdrawal: WalletWithdrawal | null;
  payout?: "qa" | "onepay" | "wise" | "manual";
  rails?: { co: "onepay" | "qa" | "manual"; us: "manual" | "wise" | "qa" };
  collect?: { co: "onepay" | "qa" | "manual"; us: "manual" | "wise" | "qa" };
  availablePesos?: number;
};

export type WalletDesk = {
  topUps: Array<WalletTopUp & { playerName: string; amountPesos?: number }>;
  withdrawals: Array<WalletWithdrawal & { playerName: string; amountPesos?: number }>;
  stakes: Array<{ id: number; amount: number; amountPesos?: number; playerName: string }>;
};

export function walletSelfServiceEnabled() {
  return process.env.NEXT_PUBLIC_WALLET_SELF_SERVICE === "true";
}

export function walletQaPayoutEnabled() {
  return process.env.NEXT_PUBLIC_WALLET_QA_PAYOUT === "true";
}

export type WalletActivityItem = {
  id: string;
  kind: "RECHARGE" | "WITHDRAWAL" | "STAKE";
  amount: number;
  amountPesos: number;
  status: string;
  createdAt: string;
  detail: string;
};

export function getWallet() {
  return apiFetch<PlayerWallet>("/wallet");
}

export function getWalletActivity() {
  return apiFetch<{ items: WalletActivityItem[] }>("/wallet/activity");
}

export function getWalletBanks() {
  return apiFetch<{ banks: Array<{ id: string; name: string }> }>("/wallet/banks");
}

export function withdrawWallet(input: {
  amount: number;
  country: "CO" | "US";
  method: "ZELLE" | "BREB" | "ACH" | "TURBO";
  account: string;
  holder: string;
  bankId?: string;
  accountSubtype?: "SAVINGS" | "CHECKING" | "ELECTRONIC_DEPOSIT";
  documentType?: "CC" | "CE" | "NIT" | "PP";
  documentNumber?: string;
  routing?: string;
  accountType?: "CHECKING" | "SAVINGS";
  addressLine?: string;
  city?: string;
  state?: string;
  postCode?: string;
}) {
  return apiFetch<PlayerWallet & { dispatched?: boolean }>("/wallet/withdraw", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function rechargeWallet(amount: number, country: "CO" | "US") {
  return apiFetch<PlayerWallet & { topUp: WalletTopUp }>("/wallet/recharge", {
    method: "POST",
    body: JSON.stringify({ amount, country }),
  });
}

export function cancelWalletTopUp(id: number) {
  return apiFetch<PlayerWallet>(`/wallet/topups/${id}/cancel`, { method: "POST" });
}

export function verifyWalletTopUp(id: number) {
  return apiFetch<{ approved: boolean; notified: boolean }>(
    `/payments/wallet-topups/${id}/verify`,
    { method: "POST" },
  );
}

export function stakeWallet(paymentId?: number) {
  return apiFetch<{ requested: boolean; stakeId: number; settled?: boolean }>("/wallet/stake", {
    method: "POST",
    body: JSON.stringify(paymentId ? { paymentId } : {}),
  });
}

export function approveWalletStake(id: number) {
  return apiFetch<{ approved: boolean }>(`/wallet/stakes/${id}/approve`, { method: "POST" });
}

export function getWalletDesk() {
  return apiFetch<WalletDesk>("/wallet/desk");
}

export function approveWalletTopUp(id: number) {
  return apiFetch<{ approved: boolean }>(`/wallet/topups/${id}/approve`, { method: "POST" });
}

export function sendWalletWithdrawal(id: number) {
  return apiFetch<{ sent: boolean }>(`/wallet/withdrawals/${id}/sent`, { method: "POST" });
}

export function rejectWalletWithdrawal(id: number) {
  return apiFetch<{ rejected: boolean }>(`/wallet/withdrawals/${id}/reject`, { method: "POST" });
}
