import { Pool } from 'pg';

export class MemoryOrderRepository {
  constructor() {
    this.orders = new Map();
  }

  async save(orders) {
    for (const order of orders) {
      if (order.platform === 'GrabFood') this.orders.set(order.id, order);
    }
  }

  async list() {
    return [...this.orders.values()].filter((order) => order.platform === 'GrabFood');
  }
}

export class PostgresOrderRepository {
  constructor(connectionString = process.env.DATABASE_URL) {
    if (!connectionString) throw new Error('DATABASE_URL harus diatur untuk PostgreSQL.');
    this.pool = new Pool({ connectionString });
    this.ready = null;
  }

  async save(orders) {
    if (orders.length === 0) return;
    await this.initialize();
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (const order of orders) {
        await client.query(
          `INSERT INTO aggregator_orders
            (id, platform, order_id, order_number, status, order_time, total, payload, updated_at)
           VALUES ($1, $2, $3, $4, $5, NULLIF($6, '')::timestamptz, $7, $8::jsonb, now())
           ON CONFLICT (id) DO UPDATE SET
             order_number = EXCLUDED.order_number,
             status = EXCLUDED.status,
             order_time = EXCLUDED.order_time,
             total = EXCLUDED.total,
             payload = EXCLUDED.payload,
             updated_at = now()`,
          [
            order.id,
            order.platform,
            order.orderId,
            order.orderNumber,
            order.status,
            order.orderTime,
            order.total,
            JSON.stringify(order),
          ],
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
      `SELECT payload FROM aggregator_orders
       WHERE platform = 'GrabFood'
       ORDER BY order_time DESC NULLS LAST, updated_at DESC`,
    );
    return rows.map(({ payload }) => payload);
  }

  async initialize() {
    this.ready ??= this.pool.query(
      `CREATE TABLE IF NOT EXISTS aggregator_orders (
        id text PRIMARY KEY,
        platform text NOT NULL,
        order_id text NOT NULL,
        order_number text NOT NULL,
        status text NOT NULL,
        order_time timestamptz,
        total numeric(14, 2) NOT NULL DEFAULT 0,
        payload jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (platform, order_id)
      )`,
    );
    await this.ready;
  }

  async close() {
    await this.pool.end();
  }
}

export function createOrderRepository() {
  return process.env.DATABASE_URL
    ? new PostgresOrderRepository()
    : new MemoryOrderRepository();
}
