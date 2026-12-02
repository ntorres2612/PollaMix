import { randomUUID } from 'crypto';

const DEFAULT_BASE = 'https://api.wise-sandbox.com';

export type WiseDeposit = {
  holder: string;
  routing: string;
  account: string;
  bank: string;
};

export type UsPayout = {
  holder: string;
  routing: string;
  account: string;
  accountType: 'CHECKING' | 'SAVINGS';
  addressLine: string;
  city: string;
  state: string;
  postCode: string;
};

export function wiseToken() {
  const token = process.env.WISE_API_TOKEN?.trim() ?? '';
  return token.length >= 12 ? token : '';
}

export function wiseDepositDetails(): WiseDeposit {
  if (cachedDeposit && Date.now() - cachedDeposit.at < 10 * 60 * 1000 && cachedDeposit.details.account) {
    return cachedDeposit.details;
  }
  return {
    holder: process.env.WISE_USD_HOLDER?.trim() ?? '',
    routing: process.env.WISE_USD_ROUTING?.trim() ?? '',
    account: process.env.WISE_USD_ACCOUNT?.trim() ?? '',
    bank: process.env.WISE_USD_BANK?.trim() || 'Wise',
  };
}

export function rememberWiseDeposit(details: WiseDeposit) {
  if (!details.account || !details.routing) return;
  cachedDeposit = { at: Date.now(), details };
}

export class WiseError extends Error {
  constructor(message: string) {
    super(message);
  }
}

let cachedProfile: number | null = null;
let cachedDeposit: { at: number; details: WiseDeposit } | null = null;

export class WiseClient {
  async usdDeposit(): Promise<WiseDeposit> {
    const profile = await this.profileId();
    const payload = await this.request<unknown>('GET', `/v1/profiles/${profile}/account-details`);
    const rows = Array.isArray(payload) ? payload : [payload];
    for (const row of rows) {
      const found = readUsdDetails(row);
      if (found) return found;
    }
    throw new WiseError('Wise no mostró la cuenta en dólares para recibir el pago.');
  }

  async sendUsd(input: UsPayout & { amountUsd: number; reference: string }) {
    const profile = await this.profileId();
    const recipient = await this.request<{ id?: number }>('POST', '/v1/accounts', {
      currency: 'USD',
      type: 'aba',
      profile,
      accountHolderName: input.holder,
      details: {
        legalType: 'PRIVATE',
        abartn: input.routing,
        accountNumber: input.account,
        accountType: input.accountType,
        address: {
          country: 'US',
          city: input.city,
          firstLine: input.addressLine,
          state: input.state,
          postCode: input.postCode,
        },
      },
    });
    if (!recipient.id) throw new WiseError('Wise no registró la cuenta de destino.');
    const quote = await this.request<{ id?: string }>('POST', `/v3/profiles/${profile}/quotes`, {
      sourceCurrency: 'USD',
      targetCurrency: 'USD',
      targetAmount: input.amountUsd,
      payOut: 'BANK_TRANSFER',
      preferredPayIn: 'BALANCE',
    });
    if (!quote.id) throw new WiseError('Wise no cotizó el retiro.');
    const transfer = await this.request<{ id?: number; status?: string }>('POST', '/v1/transfers', {
      targetAccount: recipient.id,
      quoteUuid: quote.id,
      customerTransactionId: randomUUID(),
      details: { reference: input.reference.slice(0, 10) },
    });
    if (!transfer.id) throw new WiseError('Wise no creó el retiro.');
    const funded = await this.request<{ status?: string }>(
      'POST',
      `/v3/profiles/${profile}/transfers/${transfer.id}/payments`,
      { type: 'BALANCE' },
    );
    return {
      id: String(transfer.id),
      status: funded.status || transfer.status || '',
    };
  }

  private async profileId() {
    if (cachedProfile) return cachedProfile;
    const configured = Number(process.env.WISE_PROFILE_ID);
    if (Number.isSafeInteger(configured) && configured > 0) {
      cachedProfile = configured;
      return configured;
    }
    const profiles = await this.request<Array<{ id?: number; type?: string }>>('GET', '/v1/profiles');
    const business = profiles.find((profile) => profile.type === 'BUSINESS') ?? profiles[0];
    if (!business?.id) throw new WiseError('Wise no tiene un perfil para esta llave.');
    cachedProfile = business.id;
    return business.id;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await fetch(`${baseUrl()}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${wiseToken()}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new WiseError(messageOf(payload));
    if (payload === null || typeof payload !== 'object') {
      throw new WiseError('Wise respondió un resultado vacío.');
    }
    return payload as T;
  }
}

function baseUrl() {
  const configured = process.env.WISE_API_BASE?.trim();
  return (configured || DEFAULT_BASE).replace(/\/$/, '');
}

function readUsdDetails(row: unknown): WiseDeposit | null {
  if (!row || typeof row !== 'object') return null;
  const record = row as Record<string, unknown>;
  const currency = record.currency;
  const code = typeof currency === 'string'
    ? currency
    : currency && typeof currency === 'object' && typeof (currency as { code?: unknown }).code === 'string'
      ? (currency as { code: string }).code
      : '';
  if (code && code !== 'USD') return null;
  const pairs = new Map<string, string>();
  collectPairs(record, pairs);
  const routing = firstPair(pairs, ['routingnumber', 'abartn', 'routing']);
  const account = firstPair(pairs, ['accountnumber', 'iban'], ['holder', 'bank', 'routing', 'name']);
  if (!routing || !account) return null;
  return {
    holder: firstPair(pairs, ['accountholder', 'holdername', 'recipientname']) || 'Wise',
    routing,
    account,
    bank: firstPair(pairs, ['bankname']) || 'Wise',
  };
}

function collectPairs(value: unknown, pairs: Map<string, string>) {
  if (!value || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) collectPairs(item, pairs);
    return;
  }
  const record = value as Record<string, unknown>;
  const key = typeof record.type === 'string' ? record.type : typeof record.key === 'string' ? record.key : '';
  const raw = record.value ?? record.description;
  if (key && (typeof raw === 'string' || typeof raw === 'number')) {
    pairs.set(key.toLowerCase().replace(/[^a-z]/g, ''), String(raw));
  }
  for (const nested of Object.values(record)) collectPairs(nested, pairs);
}

function firstPair(pairs: Map<string, string>, names: string[], reject: string[] = []) {
  for (const name of names) {
    for (const [key, value] of pairs) {
      if (reject.some((item) => key.includes(item))) continue;
      if (key.includes(name) && value.trim()) return value.trim();
    }
  }
  return '';
}

function messageOf(payload: unknown) {
  if (!payload || typeof payload !== 'object') return 'Wise no pudo completar la operación.';
  const record = payload as { message?: unknown; errors?: Array<{ message?: unknown }> };
  if (typeof record.message === 'string' && record.message.trim()) return record.message;
  const first = record.errors?.find((item) => typeof item.message === 'string')?.message;
  return typeof first === 'string' && first.trim() ? first : 'Wise no pudo completar la operación.';
}
