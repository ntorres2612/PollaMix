// Misma TRM del 19 de noviembre de 2026 que usa la pantalla.
export const COP_PER_USD = 3326.96;

export function walletBankAmountMatches(incoming: number, usd: number) {
  if (!Number.isFinite(incoming) || !Number.isFinite(usd) || incoming <= 0 || usd <= 0) {
    return false;
  }
  if (Math.round(incoming * 100) === Math.round(usd * 100)) return true;
  return incoming === Math.round(usd * COP_PER_USD);
}

const METHODS = new Set(['ZELLE', 'BREB', 'ACH', 'TURBO']);

export function readBankDestination(input: {
  method?: unknown;
  account?: unknown;
  holder?: unknown;
}) {
  const method = typeof input.method === 'string' ? input.method.trim().toUpperCase() : '';
  const account = typeof input.account === 'string' ? input.account.trim() : '';
  const holder = typeof input.holder === 'string' ? input.holder.replace(/\s+/g, ' ').trim() : '';

  if (!METHODS.has(method)) return null;
  if (holder.length < 3 || holder.length > 80) return null;
  if (method === 'ACH' && !/^\d{6,17}$/.test(account)) return null;
  if (method === 'ZELLE' && !/^[A-Za-z0-9@.+_-]{6,80}$/.test(account)) return null;
  if (method === 'BREB' && !/^@?[A-Za-z0-9._-]{4,40}$/.test(account)) return null;
  if (method === 'TURBO' && !/^\d{6,17}$/.test(account)) return null;

  return { method, account, holder };
}

const DOCUMENT_TYPES = new Set(['CC', 'CE', 'NIT', 'PP']);
const ACCOUNT_SUBTYPES = new Set(['SAVINGS', 'CHECKING', 'ELECTRONIC_DEPOSIT']);

export function readOnepayPayout(input: {
  method?: unknown;
  account?: unknown;
  holder?: unknown;
  bankId?: unknown;
  accountSubtype?: unknown;
  documentType?: unknown;
  documentNumber?: unknown;
}) {
  const destination = readBankDestination(input);
  if (!destination || destination.method === 'ZELLE') return null;
  if (destination.method === 'BREB') return { ...destination, kind: 'BREB' as const };
  const bankId = typeof input.bankId === 'string' ? input.bankId.trim() : '';
  const accountSubtype = typeof input.accountSubtype === 'string' ? input.accountSubtype : '';
  const documentType = typeof input.documentType === 'string' ? input.documentType : '';
  const documentNumber = typeof input.documentNumber === 'string'
    ? input.documentNumber.replace(/\s+/g, '')
    : '';
  if (!/^[0-9a-f-]{32,36}$/i.test(bankId)) return null;
  if (!ACCOUNT_SUBTYPES.has(accountSubtype) || !DOCUMENT_TYPES.has(documentType)) return null;
  if (!/^[A-Za-z0-9]{5,15}$/.test(documentNumber)) return null;
  const account = accountSubtype === 'ELECTRONIC_DEPOSIT'
    ? destination.account.replace(/\D/g, '')
    : destination.account;
  if (accountSubtype === 'ELECTRONIC_DEPOSIT' && !/^\d{10}$/.test(account)) return null;
  return {
    kind: 'BANK' as const,
    method: destination.method === 'TURBO' ? 'TURBO' as const : 'ACH' as const,
    account,
    holder: destination.holder,
    bankId,
    accountSubtype: accountSubtype as 'SAVINGS' | 'CHECKING' | 'ELECTRONIC_DEPOSIT',
    documentType,
    documentNumber,
  };
}

export function readUsPayout(input: {
  holder?: unknown;
  routing?: unknown;
  account?: unknown;
  accountType?: unknown;
  addressLine?: unknown;
  city?: unknown;
  state?: unknown;
  postCode?: unknown;
}) {
  const holder = typeof input.holder === 'string' ? input.holder.replace(/\s+/g, ' ').trim() : '';
  const routing = typeof input.routing === 'string' ? input.routing.replace(/\D/g, '') : '';
  const account = typeof input.account === 'string' ? input.account.replace(/\D/g, '') : '';
  const accountType = input.accountType === 'SAVINGS' ? 'SAVINGS' : input.accountType === 'CHECKING' ? 'CHECKING' : '';
  const addressLine = clean(input.addressLine, 80);
  const city = clean(input.city, 40);
  const state = typeof input.state === 'string' ? input.state.trim().toUpperCase() : '';
  const postCode = typeof input.postCode === 'string' ? input.postCode.replace(/\D/g, '') : '';
  if (holder.length < 3 || holder.length > 80) return null;
  if (!/^\d{9}$/.test(routing)) return null;
  if (!/^\d{4,17}$/.test(account)) return null;
  if (!accountType || addressLine.length < 4 || city.length < 2) return null;
  if (!/^[A-Z]{2}$/.test(state) || !/^\d{5}$/.test(postCode)) return null;
  return { holder, routing, account, accountType, addressLine, city, state, postCode };
}

function clean(value: unknown, max: number) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, max);
}
