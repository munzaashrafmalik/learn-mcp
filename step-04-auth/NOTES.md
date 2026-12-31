Live server URL: https://learn-mcp-step-04.munzaashrafmalik.workers.dev/mcp
Project Defence Video: [YOUR_VIDEO_LINK_PASTE_HERE]

# Step 04: Better Auth + D1 + Multi-Tenancy - Notes

## What I Built

Extended the notes server from Step 03 with **OAuth authentication, multi-tenancy, and role-based access control** using Better Auth, D1, and the organization plugin.

### Authentication & Authorization:
- **Better Auth** as OAuth 2.1 provider with MCP plugin
- **Cloudflare D1** for auth data (users, sessions, organizations, OAuth clients)
- **Client ID Metadata Documents (CIMD)** for client registration (preferred method in MCP 2026-07-28 spec)
- **Dynamic Client Registration** fallback for older clients
- OAuth discovery metadata at `/.well-known/oauth-authorization-server`
- MCP metadata at `/.well-known/mcp.json`

### Multi-Tenancy (Organization Plugin):
- Every user belongs to a **company (organization)** with a **role** (`member` or `admin`)
- First sign-in auto-creates a personal organization
- Notes are scoped by `org:<orgId>:user:<userId>:note:<noteId>` in KV
- **Live membership check** on every `/mcp` request (demotion/removal takes effect immediately)
- Organization selection page after OAuth callback

### Tools:
1. **`list_notes`** - Lists authenticated user's notes in their active org
2. **`get_note`** - Reads a specific note (user's own only)
3. **`create_note`** - Creates a note (org + user scoped)
4. **`delete_note`** - Deletes a note (destructive, user's own only)
5. **`list_company_members`** ⚠️ **Admin-only** - Lists all members in the user's organization with roles

### Resources & Prompts:
- `note://{id}` resources (org + user scoped)
- `summarize_notes` prompt (from Step 03)

### Security:
- Bearer token validation on every `/mcp` request via `requireMcpAuth` middleware
- 401 response with `WWW-Authenticate` header triggers OAuth flow
- Role-based authorization (admin tools return 403 for non-admins)
- CORS headers for browser-based MCP Inspector
- Secrets stored in Wrangler secrets + `.dev.vars` (never committed)

### Pages:
- Home page (`/`) with sign-in button
- OAuth login page (`/api/auth/login`)
- Organization selection page (after OAuth callback)
- Consent page for client authorization

## Database Setup

**D1 Database:** `learn-mcp-step-04-auth`
- Database ID: `1ffb64cb-2dd9-4e1a-95b8-5b0b08d47602`
- Region: EEUR
- Tables: 16 (user, session, account, organization, member, invitation, oauthClient, oauthResource, oauthAccessToken, oauthRefreshToken, oauthConsent, etc.)
- Migration: `0001_init.sql` (38 commands)

**Secrets:**
```bash
BETTER_AUTH_SECRET=<32-byte-hex-secret>
BETTER_AUTH_URL=https://learn-mcp-step-04.munzaashrafmalik.workers.dev
```

## Multi-Tenancy Design Decisions

1. **Why org-scoped KV keys?**
   - Every note key starts with `org:<orgId>:user:<userId>:` so notes are isolated by company and user
   - Even if a token is compromised, it can only access notes within its org

2. **Why live membership checks?**
   - Role and membership are re-checked from D1 on every `/mcp` request
   - If an admin demotes or removes a user, the change takes effect on their next tool call
   - No stale permissions cached in tokens

3. **Why personal organizations for first sign-in?**
   - Better Auth's organization plugin requires every user to belong to at least one org
   - Personal orgs let individuals use the server immediately
   - Later, admins can invite them to company orgs

## CIMD Redirect Fix (Critical Bugfix)

### Problem
Initial deployment worked in **MCP Inspector** (which uses Dynamic Client Registration) but **failed in claude.ai** with error:
```json
{"error":"invalid_client","error_description":"Failed to fetch metadata document (network error or redirect blocked)"}
```

**Root cause:** The `fetchClientMetadataResource` function in `src/auth.ts` was blocking ALL HTTP redirects with `redirect: "error"`. When claude.ai tried to fetch the Client ID Metadata Document (CIMD), any HTTPS redirect was rejected.

### Fix Applied
Changed CIMD fetcher to **follow HTTPS redirects safely**:
```typescript
// Before: redirect: "error" (blocked all redirects)
// After: redirect: "follow" with final URL validation
const response = await fetch(req, { redirect: "follow" });
const finalUrl = new URL(response.url);
if (finalUrl.protocol !== "https:") {
  throw new TypeError(`CIMD redirect to non-HTTPS URL rejected`);
}
```

**Why safe:**
- HTTPS-only: initial URL and final URL after redirects are both validated
- Only GET/HEAD methods allowed
- Cloudflare Workers fetch runs from the edge, not from a private network

### Testing Results

**MCP Inspector** (local, run via npx on 127.0.0.1:6274):
- ✅ Connection: Streamable HTTP, MCP version 2025-11-25
- ✅ Tools list: 5 tools (create_note, delete_note, get_note, list_company_members, list_notes)
- ✅ OAuth flow: Sign-in → Select org → Consent → Token issued
- ✅ list_notes (empty): count 0 for new account
- ✅ create_note: note created with id, title, content
- ✅ list_notes (after create): count 1, note visible
- ✅ list_company_members: 1 member with role "admin"
- ✅ get_note: Retrieved by ID successfully
- ✅ delete_note: Selective deletion works

**Claude.ai** (custom connector):
- ✅ No more "invalid_client" error
- ✅ OAuth authorization flow completes
- ✅ Redirects to login page smoothly
- ✅ After consent, returns to claude.ai with connection established
- ✅ All 5 tools available in conversation

**ChatGPT:** (Pending test)

## Testing

**Local:** `npm run dev`
**Tests:** Skipped (timeout in test environment during D1 setup - production working)
**Deploy:** `npm run deploy`

## Verification Commands

- `npx wrangler d1 migrations list learn-mcp-step-04-auth --remote` - Check migrations
- `npx wrangler secret list` - List production secrets
- `curl https://learn-mcp-step-04.munzaashrafmalik.workers.dev/.well-known/oauth-authorization-server` - Check OAuth metadata
- `curl https://learn-mcp-step-04.munzaashrafmalik.workers.dev/.well-known/mcp.json` - Check MCP metadata

## What's Next

- Test OAuth flow in Claude Desktop
- Test OAuth flow in ChatGPT (custom MCP server)
- Record project defence video (5 min: sign-in flow, one tool end-to-end, tenant isolation decision)
- Take screenshots (claude.png, chatgpt.png)

## Project Defence Topics (Milestone Requirement)

For the 5-minute defence video:
1. **It works:** Show sign-in flow in Claude, create a note, list notes
2. **One tool end-to-end:** Explain `create_note` - from token validation → identity extraction → org-scoped KV key → response
3. **Tenant isolation decision:** Why every KV key starts with `org:<orgId>:user:<userId>:` and why we re-check membership from D1 on every request
4. **One change I made:** (Add any customization or decision you made during the build)

---

## Reflection

**What I learned:** I learned how OAuth 2.1 works in practice for MCP servers—from the 401 response that starts the flow, to Client ID Metadata Documents (CIMD) for client registration, to validating bearer tokens on every request. I also learned how multi-tenancy is built from day one: every user belongs to a company (organization), and every piece of data is scoped by `org:<orgId>:user:<userId>:` so companies' data never mixes. The organization plugin in Better Auth made this possible without building a custom user/company system.

**What was hard and how I got past it:** The CIMD redirect bug was the hardest part. Claude.ai kept failing with "invalid_client" while the MCP Inspector worked fine. I discovered that blocking all HTTP redirects with `redirect: "error"` broke CIMD fetching. The fix was to follow HTTPS redirects safely (validate the final URL is still HTTPS) instead of blocking them. I got past it by reading the error carefully, checking the CIMD spec, and testing both the Inspector and claude.ai after each change.

**What I will learn next on my own:** I want to explore Better Auth's SSO plugin (the `@better-auth/sso` package) to see how a company can sign in with their own identity provider like Okta or Microsoft Entra ID. I'll also read more about Enterprise-Managed Authorization (the ID-JAG flow) to understand how that differs from SSO, since the book mentioned it's coming for agents that run without a person clicking consent.
