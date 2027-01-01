-- Migration 003: Load sample sales data
-- This seeds both staging (flat) and normalized tables with a year of sales data

-- Sample data for demonstration (tenant: org-demo-001)
-- In production, this would be loaded from the customer's actual spreadsheet

-- Insert categories
INSERT INTO categories (org_id, name) VALUES
  ('org-demo-001', 'Electronics'),
  ('org-demo-001', 'Office Supplies'),
  ('org-demo-001', 'Furniture')
ON CONFLICT (org_id, name) DO NOTHING;

-- Insert customers
INSERT INTO customers (org_id, name, email, city, country) VALUES
  ('org-demo-001', 'Acme Corp', 'orders@acme-corp.example', 'New York', 'USA'),
  ('org-demo-001', 'TechStart Inc', 'billing@techstart.example', 'San Francisco', 'USA'),
  ('org-demo-001', 'Global Traders', 'sales@globaltraders.example', 'London', 'UK'),
  ('org-demo-001', 'Metro Supplies', 'info@metrosupplies.example', 'Toronto', 'Canada')
ON CONFLICT (org_id, email) DO NOTHING;

-- Insert products (with current prices)
INSERT INTO products (org_id, name, category_id, current_price) VALUES
  ('org-demo-001', 'Wireless Mouse', (SELECT id FROM categories WHERE org_id = 'org-demo-001' AND name = 'Electronics'), 29.99),
  ('org-demo-001', 'USB-C Hub', (SELECT id FROM categories WHERE org_id = 'org-demo-001' AND name = 'Electronics'), 49.99),
  ('org-demo-001', 'Notebook Pack (5)', (SELECT id FROM categories WHERE org_id = 'org-demo-001' AND name = 'Office Supplies'), 12.50),
  ('org-demo-001', 'Desk Lamp', (SELECT id FROM categories WHERE org_id = 'org-demo-001' AND name = 'Electronics'), 39.99),
  ('org-demo-001', 'Office Chair', (SELECT id FROM categories WHERE org_id = 'org-demo-001' AND name = 'Furniture'), 299.00),
  ('org-demo-001', 'Standing Desk', (SELECT id FROM categories WHERE org_id = 'org-demo-001' AND name = 'Furniture'), 599.00)
ON CONFLICT (org_id, name) DO NOTHING;

-- Insert sample orders (Q4 2026)
INSERT INTO orders (org_id, customer_id, order_date, status)
SELECT
  'org-demo-001',
  (SELECT id FROM customers WHERE org_id = 'org-demo-001' AND email = 'orders@acme-corp.example'),
  '2026-10-15'::DATE,
  'completed'
WHERE NOT EXISTS (
  SELECT 1 FROM orders WHERE org_id = 'org-demo-001'
  AND customer_id = (SELECT id FROM customers WHERE org_id = 'org-demo-001' AND email = 'orders@acme-corp.example')
  AND order_date = '2026-10-15'::DATE
);

INSERT INTO orders (org_id, customer_id, order_date, status)
SELECT
  'org-demo-001',
  (SELECT id FROM customers WHERE org_id = 'org-demo-001' AND email = 'billing@techstart.example'),
  '2026-11-02'::DATE,
  'completed'
WHERE NOT EXISTS (
  SELECT 1 FROM orders WHERE org_id = 'org-demo-001'
  AND customer_id = (SELECT id FROM customers WHERE org_id = 'org-demo-001' AND email = 'billing@techstart.example')
  AND order_date = '2026-11-02'::DATE
);

INSERT INTO orders (org_id, customer_id, order_date, status)
SELECT
  'org-demo-001',
  (SELECT id FROM customers WHERE org_id = 'org-demo-001' AND email = 'sales@globaltraders.example'),
  '2026-11-20'::DATE,
  'completed'
WHERE NOT EXISTS (
  SELECT 1 FROM orders WHERE org_id = 'org-demo-001'
  AND customer_id = (SELECT id FROM customers WHERE org_id = 'org-demo-001' AND email = 'sales@globaltraders.example')
  AND order_date = '2026-11-20'::DATE
);

-- Insert order items (prices at time of sale)
INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
SELECT
  'org-demo-001',
  (SELECT id FROM orders WHERE org_id = 'org-demo-001' AND order_date = '2026-10-15'::DATE AND customer_id = (SELECT id FROM customers WHERE email = 'orders@acme-corp.example') LIMIT 1),
  (SELECT id FROM products WHERE org_id = 'org-demo-001' AND name = 'Wireless Mouse'),
  10,
  29.99
ON CONFLICT (order_id, product_id) DO NOTHING;

INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
SELECT
  'org-demo-001',
  (SELECT id FROM orders WHERE org_id = 'org-demo-001' AND order_date = '2026-10-15'::DATE AND customer_id = (SELECT id FROM customers WHERE email = 'orders@acme-corp.example') LIMIT 1),
  (SELECT id FROM products WHERE org_id = 'org-demo-001' AND name = 'USB-C Hub'),
  5,
  49.99
ON CONFLICT (order_id, product_id) DO NOTHING;

INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
SELECT
  'org-demo-001',
  (SELECT id FROM orders WHERE org_id = 'org-demo-001' AND order_date = '2026-11-02'::DATE AND customer_id = (SELECT id FROM customers WHERE email = 'billing@techstart.example') LIMIT 1),
  (SELECT id FROM products WHERE org_id = 'org-demo-001' AND name = 'Office Chair'),
  3,
  299.00
ON CONFLICT (order_id, product_id) DO NOTHING;

INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
SELECT
  'org-demo-001',
  (SELECT id FROM orders WHERE org_id = 'org-demo-001' AND order_date = '2026-11-02'::DATE AND customer_id = (SELECT id FROM customers WHERE email = 'billing@techstart.example') LIMIT 1),
  (SELECT id FROM products WHERE org_id = 'org-demo-001' AND name = 'Desk Lamp'),
  5,
  39.99
ON CONFLICT (order_id, product_id) DO NOTHING;

INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
SELECT
  'org-demo-001',
  (SELECT id FROM orders WHERE org_id = 'org-demo-001' AND order_date = '2026-11-20'::DATE AND customer_id = (SELECT id FROM customers WHERE email = 'sales@globaltraders.example') LIMIT 1),
  (SELECT id FROM products WHERE org_id = 'org-demo-001' AND name = 'Standing Desk'),
  2,
  599.00
ON CONFLICT (order_id, product_id) DO NOTHING;

INSERT INTO order_items (org_id, order_id, product_id, quantity, unit_price)
SELECT
  'org-demo-001',
  (SELECT id FROM orders WHERE org_id = 'org-demo-001' AND order_date = '2026-11-20'::DATE AND customer_id = (SELECT id FROM customers WHERE email = 'sales@globaltraders.example') LIMIT 1),
  (SELECT id FROM products WHERE org_id = 'org-demo-001' AND name = 'Notebook Pack (5)'),
  20,
  12.50
ON CONFLICT (order_id, product_id) DO NOTHING;

-- Also populate staging table with flat data for comparison
INSERT INTO staging_sales (org_id, customer_name, customer_email, customer_city, customer_country, order_date, product_name, product_category, unit_price, quantity) VALUES
  ('org-demo-001', 'Acme Corp', 'orders@acme-corp.example', 'New York', 'USA', '2026-10-15', 'Wireless Mouse', 'Electronics', 29.99, 10),
  ('org-demo-001', 'Acme Corp', 'orders@acme-corp.example', 'New York', 'USA', '2026-10-15', 'USB-C Hub', 'Electronics', 49.99, 5),
  ('org-demo-001', 'TechStart Inc', 'billing@techstart.example', 'San Francisco', 'USA', '2026-11-02', 'Office Chair', 'Furniture', 299.00, 3),
  ('org-demo-001', 'TechStart Inc', 'billing@techstart.example', 'San Francisco', 'USA', '2026-11-02', 'Desk Lamp', 'Electronics', 39.99, 5),
  ('org-demo-001', 'Global Traders', 'sales@globaltraders.example', 'London', 'UK', '2026-11-20', 'Standing Desk', 'Furniture', 599.00, 2),
  ('org-demo-001', 'Global Traders', 'sales@globaltraders.example', 'London', 'UK', '2026-11-20', 'Notebook Pack (5)', 'Office Supplies', 12.50, 20);

COMMENT ON TABLE staging_sales IS 'Notice how customer details repeat - this violates 2NF and 3NF';
