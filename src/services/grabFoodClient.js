const DEFAULT_SCOPE = 'food.partner_api';

export class UpstreamError extends Error {
  constructor(message, status = 502, code = 'upstream_error') {
    super(message);
    this.name = 'UpstreamError';
    this.status = status;
    this.code = code;
  }
}

export class GrabFoodClient {
  constructor({
    baseUrl = process.env.GRAB_API ?? process.env.API_BASE_URL ?? 'http://localhost:3001',
    clientId = process.env.CLIENT_ID,
    clientSecret = process.env.CLIENT_SECRET,
    scope = process.env.SCOPE ?? DEFAULT_SCOPE,
    bearerToken = process.env.BEARER,
    fetchImpl = globalThis.fetch,
  } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.clientId = clientId;
    this.clientSecret = clientSecret;
    this.scope = scope;
    this.bearerToken = bearerToken?.replace(/^Bearer\s+/i, '');
    this.fetchImpl = fetchImpl;
    this.cachedToken = null;
    this.tokenExpiresAt = 0;
  }

  async getToken(forceRefresh = false) {
    if (this.bearerToken) return this.bearerToken;

    if (!this.clientId || !this.clientSecret) {
      throw new UpstreamError(
        'Konfigurasi CLIENT_ID dan CLIENT_SECRET belum tersedia.',
        503,
        'upstream_not_configured',
      );
    }

    if (!forceRefresh && this.cachedToken && Date.now() < this.tokenExpiresAt) {
      return this.cachedToken;
    }

    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/oauth/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: this.clientId,
          client_secret: this.clientSecret,
          grant_type: 'client_credentials',
          scope: this.scope,
        }),
      });
    } catch {
      throw new UpstreamError('Tidak dapat terhubung ke layanan GrabFood.');
    }

    const body = await readJson(response);
    if (!response.ok || typeof body.access_token !== 'string') {
      throw new UpstreamError('Layanan GrabFood menolak autentikasi backend.');
    }

    this.cachedToken = body.access_token;
    this.tokenExpiresAt = Date.now() + Math.max(0, Number(body.expires_in ?? 3600) - 30) * 1000;
    return this.cachedToken;
  }

  async request(path, options = {}, retried = false) {
    const token = await this.getToken(retried);
    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        ...options,
        headers: {
          ...options.headers,
          Authorization: `Bearer ${token}`,
        },
      });
    } catch {
      throw new UpstreamError('Tidak dapat terhubung ke layanan GrabFood.');
    }

    if (response.status === 401 && !retried && !this.bearerToken) {
      this.cachedToken = null;
      return this.request(path, options, true);
    }
    if (!response.ok) {
      throw new UpstreamError(
        `Layanan GrabFood merespons dengan status ${response.status}.`,
        502,
        'upstream_error',
      );
    }

    return readJson(response);
  }

  getOrders() {
    return this.request('/grabfood/orders');
  }

  getMenu() {
    return this.request('/grabfood/menu');
  }

  getOrder(id) {
    return this.request(`/grabfood/orders/${encodeURIComponent(id)}`);
  }

  simulateOrder() {
    return this.request('/grabfood/orders/simulate-new');
  }

  updateOrderStatus(id, status) {
    return this.request(`/grabfood/orders/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ orderState: status }),
    });
  }
}

async function readJson(response) {
  try {
    return await response.json();
  } catch {
    throw new UpstreamError('Layanan sumber mengembalikan respons JSON yang tidak valid.');
  }
}
