ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS payment_status varchar(20) NOT NULL DEFAULT 'paid';

UPDATE orders
SET payment_status = 'pending'
WHERE platform = 'Website';
