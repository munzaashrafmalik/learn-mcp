Live server URL: https://learn-mcp-step-05.munzaashrafmalik.workers.dev/mcp
Project Defence Video: [NOT_REQUIRED_FOR_THIS_STEP]

# Step 05: Relational Databases and Normal Forms with Neon - Notes

## What I Built

Extended the OAuth-authenticated MCP server from Step 4 with a **real business database on Neon Postgres**. Replaced the KV notes store with a normalized sales database (customers, products, orders, order_items, categories) designed through 1NF, 2NF and 3NF, exposed through read-only tools with fixed SQL.

### Database Design (3NF):
- **Neon Postgres** as the business database (separate from D1 auth)
- **1NF**: One value per cell, no repeating groups
- **2NF**: All non-key columns depend on the whole primary key
- **3NF**: No transitive dependencies (each fact in one place)
- **Intentional denormalization**: `unit_price` stored in `order_items` (price at time of sale must not change when catalog changes)

### Schema (all tables have `org_id` for multi-tenancy):
- `customers` (id, org_id, name, email, city, country)
- `categories` (id, org_id, name)
- `products` (id, org_id, name, category_id, current_price)
- `orders` (id, org_id, customer_id, order_date, status)
- `order_items` (id, org_id, order_id, product_id, quantity, unit_price)

### Tools:
1. **`describe_schema`** - Lists tables, columns, keys and constraints (read-only)
2. **`answer_business_question`** - Runs one of 10 named queries (monthly revenue, top products, best customers, etc.) with tenant isolation
3. **`compare_designs`** ⚠️ **Education-only** - Shows the same question against flat vs. normalized tables to demonstrate why normalization matters

### Security & Multi-Tenancy:
- Every business table has `org_id` column
- All queries filtered by authenticated user's company
- Fixed SQL behind tools (model never writes SQL)
- Neon connection string in Wrangler secrets
- Auth stays in D1, business data in Neon

## Neon Setup

**Database:** `learn-mcp-step-05` (or similar name)
- Connection string: stored in `NEON_DATABASE_URL` secret
- Driver: `@neondatabase/serverless` (works from Cloudflare Workers)
- Region: Choose closest to your users

**Secrets:**
```bash
BETTER_AUTH_SECRET=<same-as-step-04>
BETTER_AUTH_URL=https://learn-mcp-step-05.[your-username].workers.dev
NEON_DATABASE_URL=postgresql://[user]:[password]@[host]/[database]?sslmode=require
```

## Normal Forms Applied

### 1NF (First Normal Form):
- Atomic values: No "product1, product2" in a single cell
- No repeating groups: Separate `order_items` table instead of product1_id, product2_id columns

### 2NF (Second Normal Form):
- Every non-key column depends on the WHOLE key
- Example: In `order_items`, `unit_price` depends on (order_id, product_id), not just product_id alone

### 3NF (Third Normal Form):
- No transitive dependencies
- Bad: `orders.customer_city` (city depends on customer, not order)
- Good: `customers.city`, then join through `orders.customer_id`

### Intentional Denormalization:
- `order_items.unit_price` breaks 3NF deliberately
- **Why:** Sale price must not change when catalog price changes
- Product's current price is in `products.current_price`
- Price at time of sale is in `order_items.unit_price`

## Migrations

**D1 (Auth):**
- `migrations/0001_init.sql` - Better Auth tables from Step 4

**Neon (Business):**
- `neon-migrations/001_create_staging.sql` - Flat staging table
- `neon-migrations/002_create_normalized_schema.sql` - 3NF tables + constraints
- `neon-migrations/003_load_sample_data.sql` - Seed a year of sales data

## Multi-Tenancy Design Decisions

1. **Why org_id in every business table?**
   - Every row in Neon carries `org_id`
   - Queries ALWAYS filter by authenticated user's company
   - Even if Neon credentials leaked, queries are tenant-scoped

2. **Why separate D1 (auth) and Neon (business)?**
   - D1: Small, fast, edge-distributed (perfect for sessions)
   - Neon: Large, durable, relational (perfect for business data)
   - Each database optimized for its job

3. **Why fixed SQL behind tools?**
   - Model never writes SQL directly
   - Every tool runs reviewed, parameterized queries
   - Prevents SQL injection and unintended queries

## Testing

**Local:** `npm run dev`
**Typecheck:** `npm run typecheck`
**Deploy:** `npm run deploy`

## Verification Commands

- `npx wrangler d1 migrations list learn-mcp-step-05-auth --remote` - Check D1 migrations
- `npx wrangler secret list` - List production secrets
- `psql $NEON_DATABASE_URL -c "\dt"` - List Neon tables (from your terminal with psql installed)

## What's Next

- Test in Claude and ChatGPT
- Take screenshots showing schema exploration and business questions
- Compare flat vs. normalized results to see anomalies

## Reflection

**What I learned:** I learned how to design a proper relational database using normal forms—1NF (no repeating groups), 2NF (whole key dependency), and 3NF (no transitive dependencies). The most important lesson was understanding when to deliberately break 3NF: storing `unit_price` in `order_items` is intentional denormalization because the price at the time of sale must never change when the catalog price changes later. I also learned how to separate concerns: D1 for auth (small, fast, edge-distributed) and Neon for business data (large, durable, relational).

**What was hard and how I got past it:** Understanding the difference between 2NF and 3NF was confusing at first. I got past it by working through the sales example: in 2NF, I realized that in a composite key table like `order_items`, every column must depend on the FULL key (order_id AND product_id), not just part of it. For 3NF, the "customer city" example clicked—city depends on customer, not on order, so it belongs in the `customers` table, not `orders`. I also struggled with connecting Neon from Workers until I found that `@neondatabase/serverless` is the right driver (not `pg`).

**What I will learn next on my own:** I want to explore Neon's branching feature for testing schema changes safely before applying them to production. I'll also read more about query optimization—indexes, EXPLAIN plans, and when denormalization makes sense for performance. The book mentioned Hyperdrive (Cloudflare's connection pooler) in later steps, so I'll study how that fits with Neon for production workloads.
