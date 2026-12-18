import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { websiteMenu } from '../services/websiteMenu.js';

const MAX_ORDER_ITEMS = 30;
const MAX_ITEM_QUANTITY = 50;

class InvalidOrderError extends Error {}

export function createCustomerOrderRouter({ orderRepository }) {
  const router = Router();

  router.post('/', async (req, res, next) => {
    try {
      const order = createWebsiteOrder(req.body);
      const savedOrder = await orderRepository.createWebsiteOrder(order);
      res.status(201).json({ success: true, data: savedOrder });
    } catch (error) {
      if (error instanceof InvalidOrderError) {
        return res.status(400).json({
          error: 'invalid_order',
          message: error.message,
        });
      }
      next(error);
    }
  });

  return router;
}

function createWebsiteOrder(body) {
  const customerName = validText(body?.customer?.name, 150);
  const phone = validPhone(body?.customer?.phone);
  const notes = optionalText(body?.notes, 500);

  if (!customerName) throw new InvalidOrderError('Nama pelanggan wajib diisi.');
  if (!phone) throw new InvalidOrderError('Nomor WhatsApp tidak valid.');
  if (!Array.isArray(body?.items) || body.items.length === 0 || body.items.length > MAX_ORDER_ITEMS) {
    throw new InvalidOrderError(`Pesanan harus memiliki 1 sampai ${MAX_ORDER_ITEMS} jenis menu.`);
  }

  const items = body.items.map((item) => {
    const menuItem = websiteMenu[String(item?.id ?? '')];
    const quantity = Number(item?.quantity);
    if (!menuItem) throw new InvalidOrderError('Menu pada pesanan tidak tersedia.');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_ITEM_QUANTITY) {
      throw new InvalidOrderError(`Jumlah setiap menu harus 1 sampai ${MAX_ITEM_QUANTITY}.`);
    }
    return {
      id: String(item.id),
      name: menuItem.name,
      quantity,
      unitPrice: menuItem.price,
    };
  });

  const now = new Date().toISOString();
  const id = `TN-${randomUUID()}`;
  const total = items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);

  return {
    id,
    platform: 'Website',
    orderId: id,
    orderNumber: id,
    status: 'PENDING_PAYMENT',
    paymentStatus: 'pending',
    orderTime: now,
    customer: { name: customerName, phone, address: '' },
    items,
    total,
    currency: 'IDR',
    notes,
    source: 'Website',
  };
}

function validText(value, maxLength) {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  return text.length > 0 && text.length <= maxLength ? text : '';
}

function validPhone(value) {
  if (typeof value !== 'string' || value.length > 30 || !/^[+()\d\s-]+$/.test(value)) {
    return '';
  }
  const digits = value.replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? value.trim() : '';
}

function optionalText(value, maxLength) {
  if (value == null || value === '') return '';
  if (typeof value !== 'string' || value.length > maxLength) {
    throw new InvalidOrderError(`Catatan pesanan maksimal ${maxLength} karakter.`);
  }
  return value.trim();
}
