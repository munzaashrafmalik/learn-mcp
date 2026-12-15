Live server URL: https://learn-mcp-step-04.munzaashrafmalik.workers.dev/mcp
Project Defence Video: [ADD_YOUR_VIDEO_LINK_HERE]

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
