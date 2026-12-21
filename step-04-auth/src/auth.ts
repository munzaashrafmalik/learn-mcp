import { betterAuth } from "better-auth";
import { jwt, organization } from "better-auth/plugins";
import { mcp } from "@better-auth/mcp";
import { cimd } from "@better-auth/cimd";

export interface AuthEnv {
  AUTH_DB: D1Database;
  NOTES: KVNamespace;
  BETTER_AUTH_SECRET?: string;
  BETTER_AUTH_URL?: string;
}

export interface VerifiedMcpIdentity {
  userId: string;
  orgId: string;
  role: string;
}

/**
 * Workers-compatible CIMD metadata fetcher.
 * Rejects non-HTTPS URLs and non-GET/HEAD methods.
 * Follows HTTPS redirects (safe against SSRF via public DNS and HTTPS-only validation).
 * Cloudflare's edge fetch enforces public-routable DNS resolution.
 */
async function fetchClientMetadataResource(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const req = new Request(input, init);
  const url = new URL(req.url);
  if (url.protocol !== "https:") {
    throw new TypeError("CIMD client_id URL must use HTTPS");
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    throw new TypeError("CIMD transport supports GET and HEAD only");
  }

  // Follow redirects, but validate final URL is still HTTPS
  const response = await fetch(req, { redirect: "follow" });
  const finalUrl = new URL(response.url);
  if (finalUrl.protocol !== "https:") {
    throw new TypeError(
      `CIMD redirect to non-HTTPS URL rejected: ${finalUrl.toString()}`
    );
  }

  return response;
}

/**
 * Look up a user's live membership role in D1.
 * Called on every /mcp request so demotion or removal takes effect immediately.
 */
export async function getLiveMembership(
  db: D1Database,
  userId: string,
  orgId: string
): Promise<{ role: string } | null> {
  const row = await db
    .prepare(
      "SELECT role FROM member WHERE organizationId = ? AND userId = ? LIMIT 1"
    )
    .bind(orgId, userId)
    .first<{ role: string }>();
  return row ?? null;
}

/**
 * List all organizations a user belongs to, with their role in each.
 */
export async function listUserOrganizations(
  db: D1Database,
  userId: string
): Promise<Array<{ id: string; name: string; slug: string; role: string }>> {
  const result = await db
    .prepare(
      `SELECT o.id AS id, o.name AS name, o.slug AS slug, m.role AS role
       FROM member m
       JOIN organization o ON o.id = m.organizationId
       WHERE m.userId = ?
       ORDER BY m.createdAt ASC`
    )
    .bind(userId)
    .all<{ id: string; name: string; slug: string; role: string }>();
  return result.results ?? [];
}

/**
 * Ensure a newly registered user has a personal company with the admin role.
 */
export async function ensurePersonalOrganization(
  db: D1Database,
  user: { id: string; name: string; email: string }
): Promise<string> {
  const existing = await db
    .prepare("SELECT organizationId FROM member WHERE userId = ? LIMIT 1")
    .bind(user.id)
    .first<{ organizationId: string }>();

  if (existing?.organizationId) {
    return existing.organizationId;
  }

  const orgId = crypto.randomUUID();
  const memberId = crypto.randomUUID();
  const displayName = user.name?.trim() || user.email.split("@")[0] || "Personal";
  const orgName = `${displayName}'s Company`;
  const slugBase = displayName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  const slug = `${slugBase || "company"}-${user.id.slice(0, 8)}`;
  const now = new Date().toISOString();

  await db
    .prepare(
      "INSERT INTO organization (id, name, slug, createdAt) VALUES (?, ?, ?, ?)"
    )
    .bind(orgId, orgName, slug, now)
    .run();

  await db
    .prepare(
      "INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)"
    )
    .bind(memberId, orgId, user.id, "admin", now)
    .run();

  return orgId;
}

/**
 * Resolve the canonical origin for Better Auth and MCP resource URLs.
 */
export function resolveBaseUrl(env: AuthEnv, request?: Request): string {
  if (env.BETTER_AUTH_URL) {
    return env.BETTER_AUTH_URL.replace(/\/+$/, "");
  }
  if (request) {
    return new URL(request.url).origin;
  }
  return "http://localhost:8787";
}

/**
 * Build a Better Auth instance bound to the current request's D1 database and origin.
 */
export function createAuth(env: AuthEnv, origin: string) {
  if (!env.BETTER_AUTH_SECRET) {
    throw new Error("BETTER_AUTH_SECRET is not configured");
  }

  const normalizedOrigin = origin.replace(/\/+$/, "");
  const resourceUrl = `${normalizedOrigin}/mcp`;

  return betterAuth({
    appName: "Stockroom Notes MCP",
    baseURL: normalizedOrigin,
    secret: env.BETTER_AUTH_SECRET,
    database: env.AUTH_DB,
    trustedOrigins: [
      normalizedOrigin,
      "https://claude.ai",
      "https://chatgpt.com",
    ],
    emailAndPassword: {
      enabled: true,
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await ensurePersonalOrganization(env.AUTH_DB, {
              id: user.id,
              name: user.name,
              email: user.email,
            });
          },
        },
      },
      session: {
        create: {
          before: async (session) => {
            const activeOrgId = (session as Record<string, unknown>)
              .activeOrganizationId as string | undefined;
            if (activeOrgId) {
              return { data: session };
            }
            const userRow = await env.AUTH_DB.prepare(
              "SELECT id, name, email FROM user WHERE id = ? LIMIT 1"
            )
              .bind(session.userId)
              .first<{ id: string; name: string; email: string }>();

            if (!userRow) {
              return { data: session };
            }

            const personalOrgId = await ensurePersonalOrganization(
              env.AUTH_DB,
              userRow
            );
            return {
              data: {
                ...session,
                activeOrganizationId: personalOrgId,
              },
            };
          },
        },
      },
    },
    plugins: [
      jwt(),
      organization({
        creatorRole: "admin",
      }),
      mcp({
        loginPage: "/login",
        consentPage: "/consent",
        resource: resourceUrl,
        resourceSeedScope: "process",
        scopes: [
          "openid",
          "profile",
          "email",
          "offline_access",
          "notes:read",
          "notes:write",
        ],
        clientRegistrationDefaultScopes: [
          "openid",
          "profile",
          "email",
          "offline_access",
          "notes:read",
          "notes:write",
        ],
        // Support Dynamic Client Registration as fallback for clients without CIMD
        allowDynamicClientRegistration: true,
        allowUnauthenticatedClientRegistration: true,
        clientRegistrationDefaultApplicationType: "infer",
        postLogin: {
          page: "/select-org",
          shouldRedirect: async ({ user, session, isContinuation }) => {
            const orgs = await listUserOrganizations(env.AUTH_DB, user.id);
            if (orgs.length === 0) {
              const personalOrgId = await ensurePersonalOrganization(
                env.AUTH_DB,
                {
                  id: user.id,
                  name: user.name,
                  email: user.email,
                }
              );
              await env.AUTH_DB.prepare(
                "UPDATE session SET activeOrganizationId = ? WHERE id = ?"
              )
                .bind(personalOrgId, session.id)
                .run();
              return false;
            }

            const activeOrgId = (session as Record<string, unknown>)
              .activeOrganizationId as string | undefined;
            const validActive = orgs.some((org) => org.id === activeOrgId);

            // If the user only belongs to one company, bind it automatically
            if (orgs.length === 1) {
              if (!validActive) {
                await env.AUTH_DB.prepare(
                  "UPDATE session SET activeOrganizationId = ? WHERE id = ?"
                )
                  .bind(orgs[0].id, session.id)
                  .run();
              }
              return false;
            }

            // Multiple companies: prompt once unless returning with a valid selection
            if (isContinuation && validActive) {
              return false;
            }
            return true;
          },
          consentReferenceId: async ({ user, session }) => {
            const activeOrgId = (session as Record<string, unknown>)
              .activeOrganizationId as string | undefined;
            if (activeOrgId) {
              const membership = await getLiveMembership(
                env.AUTH_DB,
                user.id,
                activeOrgId
              );
              if (membership) {
                return activeOrgId;
              }
            }
            const orgs = await listUserOrganizations(env.AUTH_DB, user.id);
            if (orgs.length > 0) {
              return orgs[0].id;
            }
            return ensurePersonalOrganization(env.AUTH_DB, {
              id: user.id,
              name: user.name,
              email: user.email,
            });
          },
        },
        customAccessTokenClaims: async ({ user, referenceId }) => {
          if (!user) {
            return {};
          }
          let orgId = referenceId;
          if (!orgId) {
            const orgs = await listUserOrganizations(env.AUTH_DB, user.id);
            orgId = orgs[0]?.id;
          }
          if (!orgId) {
            throw new Error("Cannot issue MCP access token without a company");
          }
          return {
            org_id: orgId,
          };
        },
      }),
      cimd({
        fetchClientMetadataResource,
        metadataProfile: "mcp-2026-07-28",
      }),
    ],
  });
}
