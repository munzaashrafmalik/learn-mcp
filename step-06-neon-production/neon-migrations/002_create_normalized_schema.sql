-- Migration 002: Create normalized 3NF schema
-- Applies 1NF (atomic values), 2NF (no partial dependencies), and 3NF (no transitive dependencies)

-- Categories table (product categories)
CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(org_id, name)
);

CREATE INDEX idx_categories_org_id ON categories(org_id);

-- Customers table (normalized customer data)
CREATE TABLE IF NOT EXISTS customers (
  id SERIAL PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  city TEXT NOT NULL,
  country TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(org_id, email)
);

CREATE INDEX idx_customers_org_id ON customers(org_id);

-- Products table (current catalog)
CREATE TABLE IF NOT EXISTS products (
  id SERIAL PRIMARY KEY,
  org_id TEXT NOT NULL,
  name TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
  current_price DECIMAL(10, 2) NOT NULL CHECK (current_price >= 0),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(org_id, name)
);

CREATE INDEX idx_products_org_id ON products(org_id);
CREATE INDEX idx_products_category_id ON products(category_id);

-- Orders table (order headers)
CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  org_id TEXT NOT NULL,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  order_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CHECK (status IN ('completed', 'pending', 'cancelled'))
);

CREATE INDEX idx_orders_org_id ON orders(org_id);
CREATE INDEX idx_orders_customer_id ON orders(customer_id);
CREATE INDEX idx_orders_order_date ON orders(order_date);

-- Order items table (order lines with price at time of sale)
-- Note: unit_price is intentionally denormalized (breaks 3NF) to preserve historical pricing
CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  org_id TEXT NOT NULL,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price DECIMAL(10, 2) NOT NULL CHECK (unit_price >= 0),
  line_total DECIMAL(10, 2) GENERATED ALWAYS AS (unit_price * quantity) STORED,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(order_id, product_id)
);

CREATE INDEX idx_order_items_org_id ON order_items(org_id);
CREATE INDEX idx_order_items_order_id ON order_items(order_id);
CREATE INDEX idx_order_items_product_id ON order_items(product_id);

-- Comments explaining design decisions
COMMENT ON TABLE categories IS '3NF: Categories in their own table';
COMMENT ON TABLE customers IS '3NF: Customer data in one place, no repeats';
COMMENT ON TABLE products IS '3NF: Product data with current price';
COMMENT ON TABLE orders IS '3NF: Order headers separate from line items';
COMMENT ON TABLE order_items IS 'Intentional denormalization: unit_price preserved at time of sale';
COMMENT ON COLUMN order_items.unit_price IS 'Price at time of sale - must not change when catalog price changes';
COMMENT ON COLUMN products.current_price IS 'Current catalog price - can be updated';
