import { requireMcpAuth } from "@better-auth/mcp";
import type { AuthInfo } from "@modelcontextprotocol/server";
import {
  createAuth,
  getLiveMembership,
  listUserOrganizations,
  resolveBaseUrl,
  type AuthEnv,
} from "./auth";
import { createMcpHandlerWithEnv } from "./mcp";
import {
  renderConsentPage,
  renderHomePage,
  renderLoginPage,
  renderSelectOrgPage,
} from "./pages";

function extractBearerToken(request: Request): string {
  const header = request.headers.get("authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match ? match[1].trim() : "";
}

function addCorsHeaders(request: Request, response: Response): Response {
  const origin = request.headers.get("origin");
  if (!origin) return response;

  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Credentials", "true");
  headers.set(
    "Access-Control-Allow-Headers",
    "Content-Type, Accept, Authorization, mcp-session-id, MCP-Protocol-Version"
  );
  headers.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const authEnv: AuthEnv = env;
    const url = new URL(request.url);
    const baseUrl = resolveBaseUrl(authEnv, request);

    // Create MCP handler with env for database access
    const mcpHandler = createMcpHandlerWithEnv({
      NEON_DATABASE_URL: env.NEON_DATABASE_URL,
    });

    // Handle CORS preflight for browser-based clients (e.g. MCP Inspector)
    if (request.method === "OPTIONS") {
      return addCorsHeaders(request, new Response(null, { status: 204 }));
    }

    const auth = createAuth(authEnv, baseUrl);

    // Protect /mcp with Better Auth OAuth 2.1 JWT verification + live D1 membership check
    if (url.pathname === "/mcp") {
      const protectedMcp = requireMcpAuth(
        auth,
        async (req, claims) => {
          const userId = typeof claims.sub === "string" ? claims.sub : "";
          const orgId =
            typeof claims.org_id === "string" ? claims.org_id : "";

          if (!userId || !orgId) {
            return Response.json(
              {
                jsonrpc: "2.0",
                error: {
                  code: -32001,
                  message: "Access token missing required user or company claim",
                },
                id: null,
              },
              { status: 403 }
            );
          }

          // Re-check membership and role against D1 on every request
          const membership = await getLiveMembership(
            authEnv.AUTH_DB,
            userId,
            orgId
          );
          if (!membership) {
            return Response.json(
              {
                jsonrpc: "2.0",
                error: {
                  code: -32001,
                  message: "User is no longer a member of this company",
                },
                id: null,
              },
              { status: 403 }
            );
          }

          const authInfo: AuthInfo = {
            token: extractBearerToken(req),
            clientId: String(claims.azp ?? claims.client_id ?? "mcp-client"),
            scopes:
              typeof claims.scope === "string"
                ? claims.scope.split(" ").filter(Boolean)
                : [],
            expiresAt: typeof claims.exp === "number" ? claims.exp : undefined,
            resource: new URL(`${baseUrl}/mcp`),
            extra: {
              userId,
              orgId,
              role: membership.role,
            },
          };

          return mcpHandler.fetch(req, { authInfo });
        },
        {
          resource: `${baseUrl}/mcp`,
        }
      );

      const mcpResponse = await protectedMcp(request);
      return addCorsHeaders(request, mcpResponse);
    }

    // MCP metadata endpoint (must be before general /.well-known/* handler)
    if (url.pathname === "/.well-known/mcp.json") {
      return Response.json({
        name: "learn-mcp-step-05",
        version: "1.0.0",
        authorization_server: `${baseUrl}/.well-known/oauth-authorization-server`,
        capabilities: {
          tools: true,
          resources: true,
          prompts: true,
        },
      });
    }

    // Alias root authorization-server metadata to Better Auth's issuer path
    if (url.pathname === "/.well-known/oauth-authorization-server") {
      const aliasedUrl = new URL(request.url);
      aliasedUrl.pathname = "/.well-known/oauth-authorization-server/api/auth";
      const aliasedReq = new Request(aliasedUrl.toString(), request);
      const res = await auth.handler(aliasedReq);
      return addCorsHeaders(request, res);
    }

    // Better Auth routes (/api/auth/* and /.well-known/*)
    if (
      url.pathname.startsWith("/api/auth/") ||
      url.pathname.startsWith("/.well-known/")
    ) {
      const res = await auth.handler(request);
      return addCorsHeaders(request, res);
    }

    // Interactive OAuth HTML pages for Claude and ChatGPT sign-in
    if (url.pathname === "/login" && request.method === "GET") {
      return renderLoginPage();
    }

    if (url.pathname === "/select-org" && request.method === "GET") {
      const sessionData = await auth.api.getSession({
        headers: request.headers,
      });
      if (!sessionData?.user) {
        return Response.redirect(`${baseUrl}/login${url.search}`, 302);
      }
      const orgs = await listUserOrganizations(
        authEnv.AUTH_DB,
        sessionData.user.id
      );
      const activeOrgId = (sessionData.session as Record<string, unknown>)
        .activeOrganizationId as string | undefined;
      return renderSelectOrgPage(orgs, activeOrgId);
    }

    if (url.pathname === "/consent" && request.method === "GET") {
      const sessionData = await auth.api.getSession({
        headers: request.headers,
      });
      if (!sessionData?.user) {
        return Response.redirect(`${baseUrl}/login${url.search}`, 302);
      }
      const clientId = url.searchParams.get("client_id") || "MCP Client";
      const scopes = (url.searchParams.get("scope") || "")
        .split(" ")
        .filter(Boolean);
      const activeOrgId = (sessionData.session as Record<string, unknown>)
        .activeOrganizationId as string | undefined;
      let companyName: string | undefined;
      if (activeOrgId) {
        const orgs = await listUserOrganizations(
          authEnv.AUTH_DB,
          sessionData.user.id
        );
        companyName = orgs.find((o) => o.id === activeOrgId)?.name;
      }
      return renderConsentPage(clientId, scopes, companyName);
    }

    if (url.pathname === "/" && request.method === "GET") {
      return renderHomePage(baseUrl);
    }

    return new Response("Not Found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
