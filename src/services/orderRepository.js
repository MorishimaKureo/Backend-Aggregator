import { findCatalogEntry, getMenuLookup } from './menuLookup.js';

async function resolveMenuId(client, merchantId, item) {
  const { sourceId, catalogId } = getMenuLookup(item);
  if (sourceId == null && catalogId == null) return null;

  const { rows } = await client.query(
    `SELECT menu_id, external_menu_id AS id, menu_name AS name
     FROM menu_items
     WHERE merchant_id = $1 AND external_menu_id IN ($2, $3)`,
    [merchantId, sourceId, catalogId],
  );

  // Pertahankan lookup langsung untuk sumber lama tanpa kode katalog tambahan.
  if (catalogId == null) return rows[0]?.menu_id ?? null;
  return findCatalogEntry(item, rows)?.menu_id ?? null;
}

export class MemoryOrderRepository {
  constructor() {
    this.hasSharedDatabase = false;
    this.orders = new Map();
    this.menuItems = new Map();
    this.customers = new Map();
    this.chatSessions = new Map();
    this.chatMessages = new Map();
    this.nextCustomerId = 1;
    this.nextChatSessionId = 1;
    this.nextMessageId = 1;
  }

  async save(orders) {
    for (const order of orders) {
      if (order.platform === 'GrabFood') this.orders.set(order.id, order);
    }
  }

  async list() {
    return [...this.orders.values()].filter((order) => order.platform === 'GrabFood');
  }

  async saveMenu(payload) {
    const items = Array.isArray(payload?.data) ? payload.data : [];
    for (const item of items) {
      if (item?.id == null) continue;
      this.menuItems.set(String(item.id), {
        externalMenuId: String(item.id),
        menuName: String(item.name ?? 'Menu'),
        price: numericOrNull(item.price),
      });
    }
  }

  async startChatSession({ name, phone, visitorId }) {
    let customer = null;
    if (name && phone) {
      customer = this.customers.get(phone);
      if (!customer) {
        customer = { customerId: this.nextCustomerId++, customerName: name, phone };
        this.customers.set(phone, customer);
      } else {
        customer.customerName = name;
      }
    }

    const now = new Date().toISOString();
    const session = {
      chatSessionId: this.nextChatSessionId++,
      sessionType: 'CUSTOMER',
      customerId: customer?.customerId ?? null,
      visitorId: visitorId ?? null,
      startedAt: now,
      lastActivityAt: now,
      endedAt: null,
      sessionStatus: 'ACTIVE',
    };
    this.chatSessions.set(session.chatSessionId, session);
    return session;
  }

  async getActiveChatSession(chatSessionId) {
    const session = this.chatSessions.get(Number(chatSessionId));
    return session?.sessionStatus === 'ACTIVE' ? session : null;
  }

  async addChatMessage(chatSessionId, messageText, senderRole = 'CUSTOMER') {
    const session = this.chatSessions.get(Number(chatSessionId));
    if (!session || session.sessionStatus !== 'ACTIVE') return null;

    const message = {
      messageId: this.nextMessageId++,
      chatSessionId: session.chatSessionId,
      senderRole,
      messageText,
      createdAt: new Date().toISOString(),
    };
    session.lastActivityAt = message.createdAt;
    this.chatMessages.set(message.messageId, message);
    return message;
  }
}

export class PostgresOrderRepository {
  constructor(connectionString = process.env.DATABASE_URL) {
    if (!connectionString) throw new Error('DATABASE_URL harus diatur untuk PostgreSQL.');
    this.connectionString = connectionString;
    this.hasSharedDatabase = true;
    this.pool = null;
    this.ready = null;
  }

  async save(orders) {
    if (orders.length === 0) return;
    await this.initialize();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const merchantId = await this.getMerchantId(client, orders[0]?.sourceData);

      for (const order of orders) {
        const source = order.sourceData ?? {};
        const sourceItems = Array.isArray(source.items)
          ? source.items
          : Array.isArray(source.item_list) ? source.item_list : [];
        const existing = await client.query(
          'SELECT order_pk, status FROM orders WHERE aggregator_order_id = $1 FOR UPDATE',
          [order.id],
        );
        const previous = existing.rows[0];
        const result = await client.query(
          `INSERT INTO orders
            (merchant_id, customer_id, aggregator_order_id, external_order_id, order_number,
             payment_type, cutlery, order_time, submit_time, status, price, currency,
             feature_flags, receiver, total, platform)
           VALUES ($1, NULL, $2, $3, $4, $5, $6, $7::timestamptz, $8::timestamptz, $9,
             $10::jsonb, $11::jsonb, $12::jsonb, $13::jsonb, $14, $15)
           ON CONFLICT (aggregator_order_id) DO UPDATE SET
             merchant_id = EXCLUDED.merchant_id,
             external_order_id = EXCLUDED.external_order_id,
             order_number = EXCLUDED.order_number,
             payment_type = EXCLUDED.payment_type,
             cutlery = EXCLUDED.cutlery,
             order_time = EXCLUDED.order_time,
             submit_time = EXCLUDED.submit_time,
             status = EXCLUDED.status,
             price = EXCLUDED.price,
             currency = EXCLUDED.currency,
             feature_flags = EXCLUDED.feature_flags,
             receiver = EXCLUDED.receiver,
             total = EXCLUDED.total,
             platform = EXCLUDED.platform,
             updated_at = now()
           RETURNING order_pk`,
          [
            merchantId,
            order.id,
            order.orderId,
            order.orderNumber,
            source.paymentType ?? null,
            typeof source.cutlery === 'boolean' ? source.cutlery : null,
            nullableTimestamp(order.orderTime),
            nullableTimestamp(source.submitTime),
            order.status,
            JSON.stringify(source.price ?? {}),
            JSON.stringify(source.currency ?? order.currency),
            JSON.stringify(source.featureFlags ?? {}),
            JSON.stringify(source.receiver ?? source.customer ?? {}),
            order.total,
            order.platform,
          ],
        );
        const orderPk = result.rows[0].order_pk;

        await client.query('DELETE FROM order_items WHERE order_pk = $1', [orderPk]);
        for (let index = 0; index < order.items.length; index += 1) {
          const item = order.items[index];
          const sourceItem = sourceItems[index] ?? {};
          const menuId = await resolveMenuId(client, merchantId, sourceItem);
          await client.query(
            `INSERT INTO order_items
              (order_pk, menu_id, source_item_id, grab_item_id, item_name, quantity,
               unit_price, tax, specifications, out_of_stock_instruction, modifiers)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb)`,
            [
              orderPk,
              menuId,
              sourceItem.id == null ? null : String(sourceItem.id),
              sourceItem.grabItemID == null ? null : String(sourceItem.grabItemID),
              item.name,
              item.quantity,
              item.unitPrice,
              numericOrNull(sourceItem.tax),
              item.specifications || null,
              JSON.stringify(sourceItem.outOfStockInstruction ?? {}),
              JSON.stringify(sourceItem.modifiers ?? []),
            ],
          );
        }

        if (!previous || previous.status !== order.status) {
          await client.query(
            `INSERT INTO order_status_history (order_pk, status, change_source)
             VALUES ($1, $2, 'grabfood')`,
            [orderPk, order.status],
          );
        }
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async saveMenu(payload) {
    await this.initialize();
    const items = Array.isArray(payload?.data) ? payload.data : [];
    if (!items.length) return;
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const merchantId = await this.getMerchantId(client, payload);
      for (const item of items) {
        if (item?.id == null) continue;
        await client.query(
          `INSERT INTO menu_items (merchant_id, external_menu_id, menu_name, price)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (merchant_id, external_menu_id) DO UPDATE SET
             menu_name = EXCLUDED.menu_name, price = EXCLUDED.price`,
          [merchantId, String(item.id), String(item.name ?? 'Menu'), numericOrNull(item.price)],
        );
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async list() {
    await this.initialize();
    const { rows } = await this.pool.query(
      `SELECT o.aggregator_order_id, o.external_order_id, o.order_number, o.status,
              o.order_time, o.total, o.platform, o.receiver, o.currency,
              oi.source_item_id, oi.grab_item_id, oi.item_name, oi.quantity,
              oi.unit_price, oi.specifications
       FROM orders o
       LEFT JOIN order_items oi ON oi.order_pk = o.order_pk
       WHERE o.platform = 'GrabFood'
       ORDER BY o.order_time DESC NULLS LAST, o.updated_at DESC, oi.order_item_pk`,
    );
    const orders = new Map();
    for (const row of rows) {
      let order = orders.get(row.aggregator_order_id);
      if (!order) {
        const receiver = row.receiver ?? {};
        const address = receiver.address;
        order = {
          id: row.aggregator_order_id,
          platform: row.platform,
          orderId: row.external_order_id,
          orderNumber: row.order_number,
          status: row.status,
          orderTime: row.order_time?.toISOString() ?? '',
          customer: {
            name: receiver.name ?? 'Pelanggan',
            phone: receiver.phones ?? receiver.phone ?? '',
            address: typeof address === 'string'
              ? address
              : address?.address ?? address?.full_address ?? receiver.full_address ?? '',
          },
          items: [],
          total: Number(row.total),
          currency: row.currency?.code ?? (typeof row.currency === 'string' ? row.currency : 'IDR'),
          notes: address?.deliveryInstruction ?? '',
          source: 'grabfood',
        };
        orders.set(row.aggregator_order_id, order);
      }
      if (row.item_name !== null) {
        order.items.push({
          id: row.grab_item_id ?? row.source_item_id ?? '',
          name: row.item_name,
          quantity: row.quantity,
          unitPrice: Number(row.unit_price),
          specifications: row.specifications ?? '',
        });
      }
    }
    return [...orders.values()];
  }

  async startChatSession({ name, phone, visitorId }) {
    await this.initialize();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      let customerId = null;
      if (name && phone) {
        const customer = await client.query(
          `INSERT INTO customers (customer_name, phone)
           VALUES ($1, $2)
           ON CONFLICT (phone) DO UPDATE SET customer_name = EXCLUDED.customer_name
           RETURNING customer_id`,
          [name, phone],
        );
        customerId = customer.rows[0].customer_id;
      }
      const { rows } = await client.query(
        `INSERT INTO chat_sessions (session_type, customer_id, visitor_id, session_status)
         VALUES ('CUSTOMER', $1, $2, 'ACTIVE')
         RETURNING chat_session_id, session_type, customer_id, visitor_id,
                   started_at, last_activity_at, ended_at, session_status`,
        [customerId, visitorId ?? null],
      );
      await client.query('COMMIT');
      return mapChatSession(rows[0]);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async getActiveChatSession(chatSessionId) {
    await this.initialize();
    const { rows } = await this.pool.query(
      `SELECT chat_session_id, session_type, customer_id, visitor_id,
              started_at, last_activity_at, ended_at, session_status
       FROM chat_sessions
       WHERE chat_session_id = $1 AND LOWER(session_status) = 'active'`,
      [chatSessionId],
    );
    return rows[0] ? mapChatSession(rows[0]) : null;
  }

  async addChatMessage(chatSessionId, messageText, senderRole = 'CUSTOMER') {
    if (!['CUSTOMER', 'ASSISTANT'].includes(senderRole)) {
      throw new TypeError('Peran pengirim chat tidak valid.');
    }
    await this.initialize();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const session = await client.query(
        `UPDATE chat_sessions SET last_activity_at = now()
         WHERE chat_session_id = $1 AND LOWER(session_status) = 'active'
         RETURNING chat_session_id`,
        [chatSessionId],
      );
      if (session.rowCount === 0) {
        await client.query('ROLLBACK');
        return null;
      }
      const { rows } = await client.query(
        `INSERT INTO chat_messages (chat_session_id, sender_role, message_text)
         VALUES ($1, $2, $3)
         RETURNING message_id, chat_session_id, sender_role, message_text, created_at`,
        [chatSessionId, senderRole, messageText],
      );
      await client.query('COMMIT');
      return mapChatMessage(rows[0]);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async getMerchantId(client, source = {}) {
    const merchantCode = source?.merchantID
      ?? process.env.MERCHANT_CODE
      ?? 'TABUH-NGOPI';
    const partnerCode = source?.partnerMerchantID
      ?? process.env.PARTNER_MERCHANT_CODE
      ?? '';
    const name = process.env.MERCHANT_NAME ?? 'Tabuh Ngopi';
    const description = process.env.MERCHANT_DESCRIPTION ?? '';
    const result = await client.query(
      `INSERT INTO merchants (merchant_code, partner_merchant_code, merchant_name, description)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (merchant_code) DO UPDATE SET
         partner_merchant_code = EXCLUDED.partner_merchant_code,
         merchant_name = EXCLUDED.merchant_name,
         description = EXCLUDED.description
       RETURNING merchant_id`,
      [merchantCode, partnerCode, name, description],
    );
    return result.rows[0].merchant_id;
  }

  async initialize() {
    this.ready ??= (async () => {
      const { Pool } = await import('pg');
      this.pool = new Pool({ connectionString: this.connectionString });
      await this.pool.query(`
      CREATE TABLE IF NOT EXISTS merchants (
        merchant_id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        merchant_code varchar(100) NOT NULL UNIQUE,
        partner_merchant_code varchar(100),
        merchant_name varchar(150) NOT NULL,
        description text
      );
      CREATE TABLE IF NOT EXISTS menu_items (
        menu_id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        merchant_id bigint NOT NULL REFERENCES merchants(merchant_id),
        external_menu_id varchar(100),
        menu_name varchar(150) NOT NULL,
        price numeric(12,2),
        UNIQUE (merchant_id, external_menu_id)
      );
      CREATE TABLE IF NOT EXISTS customers (
        customer_id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        customer_name varchar(150) NOT NULL,
        phone varchar(30) NOT NULL UNIQUE
      );
      CREATE TABLE IF NOT EXISTS orders (
        order_pk bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        merchant_id bigint NOT NULL REFERENCES merchants(merchant_id),
        customer_id bigint REFERENCES customers(customer_id),
        aggregator_order_id varchar(150) NOT NULL UNIQUE,
        external_order_id varchar(100),
        order_number varchar(50),
        payment_type varchar(50),
        cutlery boolean,
        order_time timestamptz,
        submit_time timestamptz,
        status varchar(40) NOT NULL,
        price jsonb NOT NULL DEFAULT '{}'::jsonb,
        currency jsonb NOT NULL DEFAULT '{}'::jsonb,
        feature_flags jsonb NOT NULL DEFAULT '{}'::jsonb,
        receiver jsonb NOT NULL DEFAULT '{}'::jsonb,
        total numeric(12,2) NOT NULL DEFAULT 0,
        platform varchar(30) NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS order_items (
        order_item_pk bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        order_pk bigint NOT NULL REFERENCES orders(order_pk) ON DELETE CASCADE,
        menu_id bigint REFERENCES menu_items(menu_id),
        source_item_id varchar(100),
        grab_item_id varchar(150),
        item_name varchar(150) NOT NULL,
        quantity integer NOT NULL,
        unit_price numeric(12,2) NOT NULL,
        tax numeric(12,2),
        specifications text,
        out_of_stock_instruction jsonb NOT NULL DEFAULT '{}'::jsonb,
        modifiers jsonb NOT NULL DEFAULT '[]'::jsonb
      );
      CREATE TABLE IF NOT EXISTS chat_sessions (
        chat_session_id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        session_type varchar(20) NOT NULL,
        customer_id bigint REFERENCES customers(customer_id),
        visitor_id varchar(100),
        started_at timestamptz NOT NULL DEFAULT now(),
        last_activity_at timestamptz NOT NULL DEFAULT now(),
        ended_at timestamptz,
        session_status varchar(20) NOT NULL DEFAULT 'ACTIVE'
      );
      CREATE TABLE IF NOT EXISTS chat_messages (
        message_id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        chat_session_id bigint NOT NULL REFERENCES chat_sessions(chat_session_id) ON DELETE CASCADE,
        sender_role varchar(20) NOT NULL,
        message_text text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS order_status_history (
        status_history_id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
        order_pk bigint NOT NULL REFERENCES orders(order_pk) ON DELETE CASCADE,
        status varchar(40) NOT NULL,
        changed_at timestamptz NOT NULL DEFAULT now(),
        change_source varchar(30) NOT NULL
      );
      `);
    })();
    await this.ready;
  }

  async close() {
    await this.pool?.end();
  }
}

function nullableTimestamp(value) {
  if (!value) return null;
  return Number.isNaN(Date.parse(value)) ? null : value;
}

function numericOrNull(value) {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function mapChatSession(row) {
  return {
    chatSessionId: row.chat_session_id,
    sessionType: row.session_type,
    customerId: row.customer_id,
    visitorId: row.visitor_id,
    startedAt: row.started_at.toISOString(),
    lastActivityAt: row.last_activity_at.toISOString(),
    endedAt: row.ended_at?.toISOString() ?? null,
    sessionStatus: row.session_status,
  };
}

function mapChatMessage(row) {
  return {
    messageId: row.message_id,
    chatSessionId: row.chat_session_id,
    senderRole: row.sender_role,
    messageText: row.message_text,
    createdAt: row.created_at.toISOString(),
  };
}

export function createOrderRepository() {
  return process.env.DATABASE_URL
    ? new PostgresOrderRepository()
    : new MemoryOrderRepository();
}
