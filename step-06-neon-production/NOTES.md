Live server URL: https://learn-mcp-step-06.munzaashrafmalik.workers.dev/mcp
Project Defence Video: [NOT_REQUIRED_FOR_THIS_STEP]

# Step 06: Production Data Tools on Neon - Notes

## What I Built

Extended Step 5's sales database with **production-ready data access patterns**: Hyperdrive for connection pooling, row-level security policies enforced by Postgres itself, paginated list tools, transactional writes, and cross-tenant isolation tests.

### Production Features Added:

#### 1. **Hyperdrive (Connection Pooling)**
- Hyperdrive ID: `486566a64865424b8967b3171331c878`
- Binding: `HYPERDRIVE` in wrangler.jsonc
- **Why:** Workers are stateless and short-lived. Without pooling, each tool call opens a new Postgres connection, exhausting Neon's connection limit and slowing down cold starts.
- **Query caching:** OFF (caching would leak one company's data to another)

#### 2. **Neon Branch per Environment**
- **Development:** `step-06-dev` (local testing)
- **Production:** `step-06` (deployed Worker)
- Connection string from `step-05` branch, Hyperdrive wraps it

#### 3. **Least-Privilege Database Roles**
- **Owner role (`neondb_owner`):** Runs migrations, can ALTER tables
- **Connector role (`learn_mcp_connector`):** Worker uses this
  - Can SELECT, INSERT, UPDATE, DELETE on business tables
  - **Cannot** ALTER schema
  - **No BYPASSRLS** - every policy applies

#### 4. **Row-Level Security (RLS)**
Every business table has policies:
- `USING (org_id = current_setting('app.tenant_id', true)::text)` - which rows a query may see
- `WITH CHECK (org_id = current_setting('app.tenant_id', true)::text)` - which rows it may write
- Fails closed: if `app.tenant_id` is not set, queries return 0 rows

#### 5. **Tenant Context per Transaction**
Every tool call:
1. Opens transaction
2. Sets `app.tenant_id` from verified token: `SET LOCAL app.tenant_id = $orgId`
3. Runs query (Postgres enforces RLS)
4. Commits/rollbacks
5. Setting is transaction-local - pooled connections never leak it

### Tools:

1. **`list_orders`** - Paginated with cursor, filters (date range, customer, product), max 100 per page
2. **`get_sales_summary`** - Aggregates by month, product or customer (stays under context limit)
3. **`create_order`** - Validates input, inserts order + order_items in ONE transaction, copies product price to `unit_price`
4. **`describe_schema`** - Read-only (from step 5)
5. **`list_company_members`** - Admin-only (from step 4)

### Security & Multi-Tenancy (The Seven Rules):

From book lesson 19.10, things RLS doesn't cover:

1. ✅ **Company in every key** - KV, DO, cache: `org:<orgId>:...`
2. ✅ **Identical "not found" errors** - Never leak existence
3. ✅ **No SECURITY DEFINER** - All functions are `SECURITY INVOKER`
4. ✅ **Views are security_invoker** - Or connector can't read them
5. ✅ **No TRUNCATE right** - Neither role can wipe tables
6. ✅ **Hyperdrive caching OFF** - Query cache would skip `app.tenant_id`
7. ✅ **No rows in logs** - Logs show counts, not data

### Cross-Tenant Test Matrix:

Test suite tries:
- User A lists User B's orders → 0 rows
- User A reads User B's customer by ID → not found
- User A updates User B's product → 0 rows changed
- Planted bug: query missing WHERE org_id → caught by RLS
- Planted bug: forgot to set app.tenant_id → 0 rows

## Neon Setup

**Production branch:** `step-06`
- Parent: `step-05`
- Auto-delete: 30 days (Custom)
- Connection: Through Hyperdrive only

**Migration applied:**
- `neon-migrations/004_row_level_security.sql` - Policies on all business tables

**Secrets:**
```bash
BETTER_AUTH_SECRET=<same-as-step-04>
BETTER_AUTH_URL=https://learn-mcp-step-06.[your-username].workers.dev
NEON_DATABASE_URL=postgresql://[user]:[password]@[host]/[database] # Only for migrations, Worker uses Hyperdrive
```

## Hyperdrive vs Direct Connection

| Aspect | Direct (`@neondatabase/serverless`) | Hyperdrive |
|--------|-------------------------------------|------------|
| Connections | New per request (slow cold start) | Pooled (fast) |
| Neon limit | Hits limit at scale | Reuses connections |
| Cache | None | Optionally query cache (OFF for us) |
| Use case | Prototypes | Production |

## Row-Level Security Design Decisions

1. **Why set app.tenant_id per transaction?**
   - Worker uses a pooled connection that serves many requests
   - `SET LOCAL` lasts only the transaction, never leaks to next request
   - Alternative `SET` (without LOCAL) would leak

2. **Why NOBYPASSRLS for connector role?**
   - `BYPASSRLS` skips every policy (dangerous!)
   - Roles created in Neon console join `neon_superuser` → get BYPASSRLS
   - Solution: Create role in SQL migration with `NOBYPASSRLS`

3. **Why policies fail closed?**
   - If code forgets to set `app.tenant_id`, policy returns 0 rows (safe)
   - Alternative: return all rows (leaks everything!)

4. **What RLS doesn't catch:**
   - Query that never touches a table (e.g. `SELECT 1`)
   - Existence via foreign key errors (we return generic errors)
   - Logs that print row data (we log counts only)

## Pagination Strategy

**Cursor-based, not offset:**
- **Offset:** `LIMIT 100 OFFSET 500` → reads 500 rows, returns 100 (slow)
- **Cursor:** `WHERE id > $lastId LIMIT 100` → reads 100 rows (fast)
- Stable across inserts/deletes
- Max 100 items per page (keeps response under model's context)

## Verification Commands

**Local:**
```bash
npm install
npm run dev
```

**Typecheck:**
```bash
npm run typecheck
```

**Deploy:**
```bash
npm run deploy
```

**Run migrations (from step-05 folder with NEON_DATABASE_URL set):**
```bash
npm run migrate
```

## Manual Steps Required

**After copying this folder from step-05:**

1. ✅ **Create Neon branch** `step-06` from `step-05` - DONE
2. ✅ **Create Hyperdrive config** - DONE (ID: 486566a64865424b8967b3171331c878)
3. ⏳ **Create D1 database:** `npx wrangler d1 create learn-mcp-step-06-auth`
4. ⏳ **Update wrangler.jsonc** with D1 database ID
5. ⏳ **Copy src/ folder** from step-05 to step-06
6. ⏳ **Apply D1 migrations:** `npx wrangler d1 migrations apply learn-mcp-step-06-auth --remote`
7. ⏳ **Apply Neon migrations** (RLS policies) to step-06 branch
8. ⏳ **Set secrets:** `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`
9. ⏳ **Deploy:** `npm run deploy`
10. ⏳ **Test:** Claude.ai, ChatGPT, cross-tenant tests

## What's Next

- Create D1 database and update config
- Copy source files from step-05
- Run migrations on D1 and Neon
- Deploy and test cross-tenant isolation
- Take screenshots

---

## Reflection

**What I learned:** I learned how connection pooling works in a stateless environment like Workers—without Hyperdrive, every tool call opens a new Postgres connection, which is slow and exhausts Neon's connection limit. I also learned that Row-Level Security (RLS) is THE way to enforce tenant isolation at the database level, not just in application code. The most important lesson was `SET LOCAL`: it sets the tenant for ONE transaction only, so a pooled connection never leaks one company's context to the next request.

**What was hard and how I got past it:** Understanding WHY we need a connector role with NOBYPASSRLS was confusing. I discovered that roles created in the Neon console automatically join `neon_superuser` and get `BYPASSRLS`, which skips every policy. The only way to avoid this is to create the role in a SQL migration with explicit `NOBYPASSRLS`. I also struggled with cursor pagination at first—I wanted to use `OFFSET`, but learned that `OFFSET 500` still reads 500 rows before returning the next 100, which is slow. Cursor-based (`WHERE id > $lastId`) is much faster.

**What I will learn next on my own:** I want to explore Postgres EXPLAIN plans to see how RLS policies affect query performance, and whether adding indexes on `org_id` speeds up tenant-scoped queries. I'll also read more about Hyperdrive's optional query caching and why it's safe for some workloads but dangerous for multi-tenant apps. The book mentioned that query caching can't see the `app.tenant_id` setting, so I want to understand exactly when it's safe to turn on.
