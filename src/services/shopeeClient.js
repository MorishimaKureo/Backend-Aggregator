import { createHmac } from 'node:crypto';
import { UpstreamError } from './grabFoodClient.js';

const ORDER_LIST_PATH = '/api/v2/order/get_order_list';
const ORDER_DETAIL_PATH = '/api/v2/order/get_order_detail';
const CREATE_ORDER_PATH = '/api/v2/order/create_order';
const UPDATE_ORDER_STATUS_PATH = '/api/v2/order/update_order_status';
const MAX_PAGE_SIZE = 100;
const MAX_ORDER_DETAILS = 50;
const FIFTEEN_DAYS = 15 * 24 * 60 * 60;

export class ShopeeClient {
  constructor({
    baseUrl = process.env.SHOPEE_API ?? 'http://localhost:3000',
    partnerId = process.env.PARTNER_ID,
    partnerKey = process.env.PARTNER_KEY,
    accessToken = process.env.ACCESS_TOKEN,
    shopId = process.env.SHOP_ID,
    fetchImpl = globalThis.fetch,
    now = Date.now,
  } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.partnerId = partnerId;
    this.partnerKey = partnerKey;
    this.accessToken = accessToken;
    this.shopId = shopId;
    this.fetchImpl = fetchImpl;
    this.now = now;
  }

  get isConfigured() {
    return Boolean(
      this.partnerId && this.partnerKey && this.accessToken && this.shopId,
    );
  }

  async getOrders() {
    this.assertConfigured();

    const timeTo = Math.floor(this.now() / 1000);
    const timeFrom = timeTo - FIFTEEN_DAYS;
    const orderNumbers = [];
    let cursor = '';
    const cursors = new Set();

    do {
      const { response } = await this.request(ORDER_LIST_PATH, {
        time_from: String(timeFrom),
        time_to: String(timeTo),
        time_range_field: 'update_time',
        page_size: String(MAX_PAGE_SIZE),
        cursor,
        response_optional_fields: 'order_status',
      });
      const page = response.order_list;
      if (!Array.isArray(page)) {
        throw new UpstreamError('Shopee API mengembalikan daftar pesanan yang tidak valid.');
      }
      orderNumbers.push(...page.map((order) => order?.order_sn).filter(Boolean));

      const nextCursor = response.next_cursor ?? '';
      if (response.more && (!nextCursor || cursors.has(nextCursor))) {
        throw new UpstreamError('Shopee API mengembalikan cursor pagination yang tidak valid.');
      }
      if (response.more) cursors.add(nextCursor);
      cursor = response.more ? nextCursor : '';
    } while (cursor);

    const orders = [];
    for (let index = 0; index < orderNumbers.length; index += MAX_ORDER_DETAILS) {
      const batch = orderNumbers.slice(index, index + MAX_ORDER_DETAILS);
      const { response } = await this.request(ORDER_DETAIL_PATH, {
        order_sn_list: batch.join(','),
        response_optional_fields: [
          'total_amount',
          'payment_method',
          'buyer_username',
          'recipient_address',
          'item_list',
          'note',
        ].join(','),
      });
      if (!Array.isArray(response.order_list)) {
        throw new UpstreamError('Shopee API mengembalikan detail pesanan yang tidak valid.');
      }
      orders.push(...response.order_list);
    }

    return { orders };
  }

  simulateOrder() {
    return this.request(CREATE_ORDER_PATH, {}, { method: 'POST' });
  }

  updateOrderStatus(orderSn, orderStatus) {
    this.assertConfigured();
    return this.request(UPDATE_ORDER_STATUS_PATH, {}, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        order_sn: orderSn,
        order_status: orderStatus,
      }),
    });
  }

  async request(apiPath, businessParams, options = {}) {
    const timestamp = Math.floor(this.now() / 1000);
    const sign = createHmac('sha256', this.partnerKey)
      .update(`${this.partnerId}${apiPath}${timestamp}${this.accessToken}${this.shopId}`)
      .digest('hex');
    const params = new URLSearchParams({
      partner_id: String(this.partnerId),
      timestamp: String(timestamp),
      access_token: this.accessToken,
      shop_id: String(this.shopId),
      sign,
      ...businessParams,
    });

    let response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${apiPath}?${params}`, {
        ...options,
        method: options.method ?? 'GET',
      });
    } catch {
      throw new UpstreamError('Tidak dapat terhubung ke layanan Shopee.');
    }

    let body;
    try {
      body = await response.json();
    } catch {
      throw new UpstreamError('Shopee API mengembalikan respons JSON yang tidak valid.');
    }

    if (!body || typeof body !== 'object') {
      throw new UpstreamError('Shopee API mengembalikan respons JSON yang tidak valid.');
    }
    if (!response.ok || body.error) {
      throw new UpstreamError(
        body.message || `Shopee API merespons dengan status ${response.status}.`,
        502,
        'shopee_api_error',
      );
    }
    if (!body.response || typeof body.response !== 'object') {
      throw new UpstreamError('Shopee API mengembalikan response yang tidak valid.');
    }
    return body;
  }

  assertConfigured() {
    if (!this.isConfigured) {
      throw new UpstreamError(
        'Konfigurasi SHOPEE_API, PARTNER_ID, PARTNER_KEY, ACCESS_TOKEN, dan SHOP_ID belum lengkap.',
        503,
        'upstream_not_configured',
      );
    }
  }
}
