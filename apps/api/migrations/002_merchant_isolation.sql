CREATE TABLE IF NOT EXISTS merchants (
  id text PRIMARY KEY,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO merchants (id, name)
VALUES ('merchant_demo', 'Northline Goods')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS merchant_api_keys (
  id text PRIMARY KEY,
  merchant_id text NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
  key_hash text NOT NULL UNIQUE,
  label text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

ALTER TABLE products ADD COLUMN IF NOT EXISTS merchant_id text;
UPDATE products SET merchant_id = 'merchant_demo' WHERE merchant_id IS NULL;
ALTER TABLE products ALTER COLUMN merchant_id SET NOT NULL;
ALTER TABLE products ADD CONSTRAINT products_merchant_fk
  FOREIGN KEY (merchant_id) REFERENCES merchants(id);
CREATE INDEX IF NOT EXISTS products_merchant_idx ON products(merchant_id, created_at);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS merchant_id text;
UPDATE orders SET merchant_id = 'merchant_demo' WHERE merchant_id IS NULL;
ALTER TABLE orders ALTER COLUMN merchant_id SET NOT NULL;
ALTER TABLE orders ADD CONSTRAINT orders_merchant_fk
  FOREIGN KEY (merchant_id) REFERENCES merchants(id);
CREATE INDEX IF NOT EXISTS orders_merchant_idx ON orders(merchant_id, created_at DESC);

ALTER TABLE idempotency_keys ADD COLUMN IF NOT EXISTS merchant_id text;
UPDATE idempotency_keys SET merchant_id = 'merchant_demo' WHERE merchant_id IS NULL;
ALTER TABLE idempotency_keys ALTER COLUMN merchant_id SET NOT NULL;
ALTER TABLE idempotency_keys ADD CONSTRAINT idempotency_merchant_fk
  FOREIGN KEY (merchant_id) REFERENCES merchants(id);
ALTER TABLE idempotency_keys DROP CONSTRAINT idempotency_keys_pkey;
ALTER TABLE idempotency_keys ADD PRIMARY KEY (merchant_id, key);

ALTER TABLE simulated_payments ADD COLUMN IF NOT EXISTS merchant_id text;
UPDATE simulated_payments SET merchant_id = 'merchant_demo' WHERE merchant_id IS NULL;
ALTER TABLE simulated_payments ALTER COLUMN merchant_id SET NOT NULL;
ALTER TABLE simulated_payments ADD CONSTRAINT payments_merchant_fk
  FOREIGN KEY (merchant_id) REFERENCES merchants(id);
ALTER TABLE simulated_payments DROP CONSTRAINT simulated_payments_pkey;
ALTER TABLE simulated_payments ADD PRIMARY KEY (merchant_id, operation_key);

ALTER TABLE outbox_events ADD COLUMN IF NOT EXISTS merchant_id text;
UPDATE outbox_events SET merchant_id = 'merchant_demo' WHERE merchant_id IS NULL;
ALTER TABLE outbox_events ALTER COLUMN merchant_id SET NOT NULL;
ALTER TABLE outbox_events ADD CONSTRAINT outbox_merchant_fk
  FOREIGN KEY (merchant_id) REFERENCES merchants(id);
CREATE INDEX IF NOT EXISTS outbox_merchant_idx ON outbox_events(merchant_id, created_at DESC);

