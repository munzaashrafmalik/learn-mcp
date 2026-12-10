/// <reference types="vite/client" />
import { describe, it, expect, beforeAll } from "vitest";
import { env, exports } from "cloudflare:workers";
import migrationSql from "../migrations/0001_init.sql?raw";

const ORIGIN = "https://example.com";

interface JsonRpcResponse {
  jsonrpc: string;
  id: string | number | null;
  result?: Record<string, unknown>;
  error?: { code: number; message: string };
}

function parseSSE(text: string): Array<{ event?: string; data: string }> {
  const events: Array<{ event?: string; data: string }> = [];
  const lines = text.split("\n");
  let currentEvent: { event?: string; data: string } | null = null;

  for (const line of lines) {
    if (line.startsWith("event:")) {
      if (currentEvent) events.push(currentEvent);
      currentEvent = { event: line.slice(6).trim(), data: "" };
    } else if (line.startsWith("data:")) {
      const data = line.slice(5).trim();
      if (currentEvent) {
        currentEvent.data = data;
      } else {
        currentEvent = { data };
      }
    } else if (line === "" && currentEvent) {
      events.push(currentEvent);
      currentEvent = null;
    }
  }
  if (currentEvent) events.push(currentEvent);
  return events;
}

async function callMcp(
  token: string,
  method: string,
  params: Record<string, unknown>,
  id: string
): Promise<{ status: number; body: JsonRpcResponse }> {
  const req = new Request(`${ORIGIN}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", method, params, id }),
  });

  const res = await exports.default.fetch(req);
  const contentType = res.headers.get("content-type") || "";
  const text = await res.text();

  if (contentType.includes("text/event-stream")) {
    const events = parseSSE(text);
    const ev = events.find(
      (e) => e.data.includes('"result"') || e.data.includes('"error"')
    );
    expect(ev).toBeDefined();
    return { status: res.status, body: JSON.parse(ev!.data) as JsonRpcResponse };
  }

  return { status: res.status, body: JSON.parse(text) as JsonRpcResponse };
}

function extractCookies(res: Response): string {
  const setCookies = res.headers.getSetCookie?.() ?? [];
  return setCookies.map((c) => c.split(";")[0]).join("; ");
}

async function generatePkce(): Promise<{ verifier: string; challenge: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const verifier = Buffer.from(bytes).toString("base64url");
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier)
  );
  const challenge = Buffer.from(digest).toString("base64url");
  return { verifier, challenge };
}

async function signUpAndGetToken(params: {
  name: string;
  email: string;
  password: string;
  clientId: string;
  redirectUri: string;
}): Promise<{ accessToken: string; userId: string; cookie: string }> {
  const signUpRes = await exports.default.fetch(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: params.name,
        email: params.email,
        password: params.password,
      }),
    })
  );
  expect(signUpRes.status).toBe(200);
  const signUpData = (await signUpRes.json()) as { user: { id: string } };
  const cookie = extractCookies(signUpRes);

  const token = await issueOAuthTokenForUser({
    cookie,
    clientId: params.clientId,
    redirectUri: params.redirectUri,
  });

  return { accessToken: token, userId: signUpData.user.id, cookie };
}

async function issueOAuthTokenForUser(params: {
  cookie: string;
  clientId: string;
  redirectUri: string;
}): Promise<string> {
  const { verifier, challenge } = await generatePkce();
  const state = crypto.randomUUID();

  const authUrl = new URL(`${ORIGIN}/api/auth/oauth2/authorize`);
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("client_id", params.clientId);
  authUrl.searchParams.set("redirect_uri", params.redirectUri);
  authUrl.searchParams.set("scope", "openid profile email notes:read notes:write");
  authUrl.searchParams.set("state", state);
  authUrl.searchParams.set("code_challenge", challenge);
  authUrl.searchParams.set("code_challenge_method", "S256");
  authUrl.searchParams.set("resource", `${ORIGIN}/mcp`);

  let nextUrl: string | null = authUrl.toString();
  let authCode = "";

  for (let step = 0; step < 5 && nextUrl; step++) {
    const res = await exports.default.fetch(
      new Request(nextUrl, {
        method: "GET",
        headers: { Cookie: params.cookie },
        redirect: "manual",
      })
    );
    expect([200, 302]).toContain(res.status);
    const location = res.headers.get("location");
    expect(location).toBeTruthy();

    const locUrl = new URL(location!, ORIGIN);
    if (locUrl.origin === new URL(params.redirectUri).origin && locUrl.searchParams.has("code")) {
      authCode = locUrl.searchParams.get("code")!;
      break;
    }

    if (locUrl.pathname === "/select-org") {
      const contRes = await exports.default.fetch(
        new Request(`${ORIGIN}/api/auth/oauth2/continue`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: params.cookie,
          },
          body: JSON.stringify({
            postLogin: true,
            oauth_query: locUrl.search.slice(1),
          }),
        })
      );
      expect(contRes.status).toBe(200);
      const contJson = (await contRes.json()) as { url: string };
      nextUrl = new URL(contJson.url, ORIGIN).toString();
      continue;
    }

    if (locUrl.pathname === "/consent") {
      const consentRes = await exports.default.fetch(
        new Request(`${ORIGIN}/api/auth/oauth2/consent`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Cookie: params.cookie,
          },
          body: JSON.stringify({
            accept: true,
            oauth_query: locUrl.search.slice(1),
          }),
        })
      );
      expect(consentRes.status).toBe(200);
      const consentJson = (await consentRes.json()) as { url: string };
      const finalUrl = new URL(consentJson.url, ORIGIN);
      if (finalUrl.searchParams.has("code")) {
        authCode = finalUrl.searchParams.get("code")!;
        break;
      }
      nextUrl = finalUrl.toString();
      continue;
    }

    nextUrl = locUrl.toString();
  }

  expect(authCode).toBeTruthy();

  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code: authCode,
    redirect_uri: params.redirectUri,
    client_id: params.clientId,
    code_verifier: verifier,
    resource: `${ORIGIN}/mcp`,
  });

  const tokenRes = await exports.default.fetch(
    new Request(`${ORIGIN}/api/auth/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    })
  );
  expect(tokenRes.status).toBe(200);
  const tokenJson = (await tokenRes.json()) as { access_token: string };
  expect(tokenJson.access_token).toBeTruthy();
  return tokenJson.access_token;
}

describe("Step 04 MCP Server - Better Auth + D1 + Tenant Isolation", () => {
  let clientId = "";
  const redirectUri = "https://claude.ai/api/mcp/auth_callback";

  beforeAll(async () => {
    const statements = migrationSql
      .split(";")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    for (const stmt of statements) {
      await env.AUTH_DB.prepare(stmt).run();
    }

    // Register an OAuth client via Dynamic Client Registration fallback
    const regRes = await exports.default.fetch(
      new Request(`${ORIGIN}/api/auth/oauth2/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Vitest MCP Client",
          redirect_uris: [redirectUri],
          token_endpoint_auth_method: "none",
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
        }),
      })
    );
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as { client_id: string };
    clientId = regJson.client_id;
  });

  it("returns 401 with WWW-Authenticate resource_metadata when unauthenticated, and serves discovery docs", async () => {
    const unauthRes = await exports.default.fetch(
      new Request(`${ORIGIN}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", method: "tools/list", id: "1" }),
      })
    );
    expect(unauthRes.status).toBe(401);
    const wwwAuth = unauthRes.headers.get("www-authenticate") || "";
    expect(wwwAuth).toContain("Bearer");
    expect(wwwAuth).toContain("resource_metadata=");

    const prmRes = await exports.default.fetch(
      new Request(`${ORIGIN}/.well-known/oauth-protected-resource/mcp`)
    );
    expect(prmRes.status).toBe(200);
    const prm = (await prmRes.json()) as {
      resource: string;
      authorization_servers: string[];
    };
    expect(prm.resource).toBe(`${ORIGIN}/mcp`);
    expect(prm.authorization_servers.length).toBeGreaterThan(0);

    const asRes = await exports.default.fetch(
      new Request(`${ORIGIN}/.well-known/oauth-authorization-server`)
    );
    expect(asRes.status).toBe(200);
    const asMeta = (await asRes.json()) as {
      authorization_endpoint: string;
      token_endpoint: string;
      client_id_metadata_document_supported?: boolean;
    };
    expect(asMeta.authorization_endpoint).toContain("/oauth2/authorize");
    expect(asMeta.token_endpoint).toContain("/oauth2/token");
    expect(asMeta.client_id_metadata_document_supported).toBe(true);
  });

  it("isolates notes per user & company and enforces admin-only list_company_members + live membership checks", async () => {
    const alice = await signUpAndGetToken({
      name: "Alice Admin",
      email: "alice@stockroom.test",
      password: "Password123!",
      clientId,
      redirectUri,
    });

    const bob = await signUpAndGetToken({
      name: "Bob Member",
      email: "bob@stockroom.test",
      password: "Password123!",
      clientId,
      redirectUri,
    });

    // Alice creates a private note
    const createRes = await callMcp(
      alice.accessToken,
      "tools/call",
      {
        name: "create_note",
        arguments: {
          title: "Alice Confidential",
          content: "Only Alice should read this note.",
        },
      },
      "alice-create"
    );
    expect(createRes.status).toBe(200);
    const aliceResult = createRes.body.result as {
      content: Array<{ text?: string; resource?: { uri: string } }>;
      isError?: boolean;
    };
    expect(aliceResult.isError).not.toBe(true);
    const aliceNoteId = aliceResult.content[1].resource!.uri.replace(
      "note://",
      ""
    );

    // Bob cannot read Alice's note
    const bobReadAlice = await callMcp(
      bob.accessToken,
      "tools/call",
      {
        name: "get_note",
        arguments: { id: aliceNoteId },
      },
      "bob-read-alice"
    );
    expect(bobReadAlice.status).toBe(200);
    const bobReadResult = bobReadAlice.body.result as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
    expect(bobReadResult.isError).toBe(true);
    expect(bobReadResult.content[0].text).toContain("not found");

    // Alice (admin of her personal company) can call list_company_members
    const aliceMembers = await callMcp(
      alice.accessToken,
      "tools/call",
      { name: "list_company_members", arguments: {} },
      "alice-members"
    );
    const aliceMembersResult = aliceMembers.body.result as {
      isError?: boolean;
      content: Array<{ text?: string }>;
    };
    expect(aliceMembersResult.isError).not.toBe(true);
    expect(aliceMembersResult.content[0].text).toContain("Found 1 member");

    // Add Bob as a "member" in Alice's company and switch Bob's active org
    const aliceOrg = await env.AUTH_DB.prepare(
      "SELECT organizationId FROM member WHERE userId = ? LIMIT 1"
    )
      .bind(alice.userId)
      .first<{ organizationId: string }>();
    expect(aliceOrg?.organizationId).toBeTruthy();

    await env.AUTH_DB.prepare(
      "INSERT INTO member (id, organizationId, userId, role, createdAt) VALUES (?, ?, ?, ?, ?)"
    )
      .bind(
        crypto.randomUUID(),
        aliceOrg!.organizationId,
        bob.userId,
        "member",
        new Date().toISOString()
      )
      .run();

    // Update Bob's session activeOrganizationId to Alice's company and get a token for it
    await env.AUTH_DB.prepare(
      "UPDATE session SET activeOrganizationId = ? WHERE userId = ?"
    )
      .bind(aliceOrg!.organizationId, bob.userId)
      .run();

    const bobInAliceOrgToken = await issueOAuthTokenForUser({
      cookie: bob.cookie,
      clientId,
      redirectUri,
    });

    // Bob (role = member) tries to call admin-only list_company_members -> 403-style error
    const bobMembers = await callMcp(
      bobInAliceOrgToken,
      "tools/call",
      { name: "list_company_members", arguments: {} },
      "bob-members"
    );
    const bobMembersResult = bobMembers.body.result as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };
    expect(bobMembersResult.isError).toBe(true);
    expect(bobMembersResult.content[0].text).toContain("Forbidden (403)");

    // Even inside Alice's company, Bob still cannot read Alice's personal note
    const bobSameOrgRead = await callMcp(
      bobInAliceOrgToken,
      "tools/call",
      { name: "get_note", arguments: { id: aliceNoteId } },
      "bob-same-org-read"
    );
    expect((bobSameOrgRead.body.result as { isError?: boolean }).isError).toBe(true);

    // Remove Bob from Alice's company -> next request with same token is rejected immediately (403)
    await env.AUTH_DB.prepare(
      "DELETE FROM member WHERE organizationId = ? AND userId = ?"
    )
      .bind(aliceOrg!.organizationId, bob.userId)
      .run();

    const removedRes = await callMcp(
      bobInAliceOrgToken,
      "tools/call",
      { name: "list_notes", arguments: {} },
      "bob-removed"
    );
    expect(removedRes.status).toBe(403);
    expect(removedRes.body.error?.message).toContain("no longer a member");
  });
});
