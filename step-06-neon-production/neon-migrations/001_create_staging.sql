-- Migration 001: Create staging table for flat sales data
-- This table represents the messy spreadsheet: one row per order line,
-- with customer and product details repeated.

CREATE TABLE IF NOT EXISTS staging_sales (
  id SERIAL PRIMARY KEY,
  org_id TEXT NOT NULL,

  -- Customer info (repeated for each order line)
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  customer_city TEXT NOT NULL,
  customer_country TEXT NOT NULL,

  -- Order info
  order_date DATE NOT NULL,

  -- Product info (repeated)
  product_name TEXT NOT NULL,
  product_category TEXT NOT NULL,
  unit_price DECIMAL(10, 2) NOT NULL,
  quantity INTEGER NOT NULL,

  -- Computed
  line_total DECIMAL(10, 2) GENERATED ALWAYS AS (unit_price * quantity) STORED,

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Index for tenant isolation
CREATE INDEX idx_staging_sales_org_id ON staging_sales(org_id);

COMMENT ON TABLE staging_sales IS 'Flat sales data before normalization - demonstrates 1NF violations';
