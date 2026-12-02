const ONEPAY_BASE = 'https://api.onepay.la/v1';

export type OnepayQr = {
  id: string;
  amount: number | null;
  image: string | null;
  payload: string;
  alias: string | null;
};

export type OnepayCashout = {
  id: string;
  status: string;
};

export function onepaySecret() {
  const secret = process.env.ONEPAY_SECRET_KEY?.trim() ?? '';
  return secret.length >= 12 ? secret : '';
}

export class OnepayError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export class OnepayClient {
  constructor(private readonly secret: string) {}

  async createBrebQr(input: { amountCop: number; externalId: string; title: string }) {
    const body = await this.request<Record<string, unknown>>('POST', '/charges/bre-b', {
      amount: input.amountCop,
      title: input.title,
      description: 'Recarga de saldo Total Gol',
      external_id: input.externalId,
      expires_in: 30,
    }, `qr-${input.externalId}`);
    const qr = objectOf(body.qr);
    const key = objectOf(body.key);
    const image = typeof qr.image === 'string' ? qr.image : null;
    const amount = typeof body.amount === 'number' ? body.amount : Number(body.amount);
    return {
      id: stringOf(body.id),
      amount: Number.isFinite(amount) ? amount : null,
      image,
      payload: typeof qr.string === 'string' ? qr.string : '',
      alias: typeof key.alias === 'string' ? key.alias : null,
    } satisfies OnepayQr;
  }

  async listBanks() {
    const body = await this.get('/accounts/banks');
    const rows = Array.isArray(body)
      ? body
      : arrayOf(objectOf(body).data) ?? arrayOf(objectOf(body).banks) ?? [];
    return rows.flatMap((row) => {
      const record = objectOf(row);
      const id = stringOf(record.id ?? record.bank_id);
      const name = stringOf(record.name ?? record.title);
      return id && name ? [{ id, name }] : [];
    }).sort((left, right) => left.name.localeCompare(right.name, 'es'));
  }

  async createCustomer(input: {
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    documentType: string;
    documentNumber: string;
    externalId: string;
  }) {
    const body = await this.request<Record<string, unknown>>('POST', '/customers', {
      user_type: input.documentType === 'NIT' ? 'company' : 'natural',
      first_name: input.firstName,
      last_name: input.lastName,
      email: input.email,
      phone: input.phone,
      document_type: input.documentType,
      document_number: input.documentNumber,
      external_id: input.externalId,
    }, `customer-${input.externalId}`);
    return stringOf(body.id);
  }

  async createAccount(input: {
    customerId: string;
    bankId: string;
    subtype: 'SAVINGS' | 'CHECKING' | 'ELECTRONIC_DEPOSIT';
    accountNumber: string;
    externalId: string;
  }) {
    const body = await this.request<Record<string, unknown>>('POST', '/accounts', {
      customer_id: input.customerId,
      bank_id: input.bankId,
      subtype: input.subtype,
      account_number: input.accountNumber,
      external_id: input.externalId,
    }, `account-${input.externalId}`);
    return stringOf(body.id);
  }

  async createCashout(input: {
    customerId: string;
    accountId: string;
    amountCop: number;
    method: 'ACH' | 'TURBO' | 'BREB';
    externalId: string;
  }) {
    const body = await this.request<Record<string, unknown>>('POST', '/cashouts', {
      amount: input.amountCop,
      customer_id: input.customerId,
      account_id: input.accountId,
      currency: 'COP',
      method: input.method,
      description: 'Retiro de saldo Total Gol',
      external_id: input.externalId,
    }, `cashout-${input.externalId}`);
    return {
      id: stringOf(body.id),
      status: stringOf(body.status),
    } satisfies OnepayCashout;
  }

  async createBrebCashout(input: { key: string; amountCop: number; externalId: string }) {
    const body = await this.request<Record<string, unknown>>('POST', '/cashouts/bre-b', {
      key: input.key,
      amount: input.amountCop,
      currency: 'COP',
      description: 'Retiro de saldo Total Gol',
      external_id: input.externalId,
    }, `cashout-${input.externalId}`);
    return {
      id: stringOf(body.id),
      status: stringOf(body.status),
    } satisfies OnepayCashout;
  }

  private get(path: string) {
    return this.request<unknown>('GET', path);
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    idempotency?: string,
  ): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.secret}`,
    };
    if (method === 'POST') {
      headers['Content-Type'] = 'application/json';
      headers['x-idempotency'] = idempotency ?? '';
    }
    const response = await fetch(`${ONEPAY_BASE}${path}`, {
      method,
      headers,
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const message = payload && typeof payload === 'object' && typeof (payload as { message?: unknown }).message === 'string'
        ? (payload as { message: string }).message
        : 'OnePay no pudo completar la operación.';
      throw new OnepayError(message);
    }
    if (!payload || typeof payload !== 'object') {
      throw new OnepayError('OnePay respondió un resultado vacío.');
    }
    return payload as T;
  }
}

function arrayOf(value: unknown) {
  return Array.isArray(value) ? value : null;
}

function objectOf(value: unknown) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function stringOf(value: unknown) {
  return typeof value === 'string' ? value : '';
}
