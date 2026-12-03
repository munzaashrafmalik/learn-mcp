import { describe, it, expect } from "vitest";
import { exports } from "cloudflare:workers";

/**
 * Parse Server-Sent Events (SSE) response into individual events.
 * SSE format: "event: <type>\ndata: <json>\n\n"
 */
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

/**
 * Call an MCP tool using JSON-RPC 2.0 over Streamable HTTP.
 *
 * Headers sent:
 * - Content-Type: application/json
 * - Accept: application/json, text/event-stream
 *
 * Body format (JSON-RPC 2.0):
 * {
 *   "jsonrpc": "2.0",
 *   "method": "tools/call",
 *   "params": { "name": "<tool>", "arguments": {...} },
 *   "id": "<unique-id>"
 * }
 *
 * Note: This sends tools/call directly WITHOUT an initialize handshake.
 * Whether the server accepts this is unknown until the first test run.
 * If the first run fails, we will examine the exact error and adjust.
 */
async function callMcpTool(
  toolName: string,
  args: Record<string, any>,
  requestId: string
): Promise<any> {
  const request = new Request("https://example.com/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Accept": "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      method: "tools/call",
      params: {
        name: toolName,
        arguments: args,
      },
      id: requestId,
    }),
  });

  // Call the Worker directly using exports.default.fetch (per Cloudflare docs)
  const response = await exports.default.fetch(request);

  expect(response.status).toBe(200);

  // Check if response is SSE (Streamable HTTP) or plain JSON
  const contentType = response.headers.get("content-type") || "";
  const text = await response.text();

  let result: any;

  if (contentType.includes("text/event-stream")) {
    // Parse SSE response
    const events = parseSSE(text);
    const responseEvent = events.find(
      (e) => e.data.includes('"result"') || e.data.includes('"error"')
    );
    expect(responseEvent).toBeDefined();
    result = JSON.parse(responseEvent!.data);
  } else {
    // Plain JSON response
    result = JSON.parse(text);
  }

  return result;
}

describe("MCP Server - Concurrent Tool Calls", () => {
  it("handles 20 concurrent greet calls with different names", async () => {
    // Use zero-padded names so no name is a substring of another
    const names = Array.from({ length: 20 }, (_, i) =>
      `Person${String(i + 1).padStart(2, "0")}`
    );

    // Generate unique request IDs
    const requestIds = names.map((_, i) => `req-${i + 1}`);

    // Send all 20 requests concurrently
    const promises = names.map((name, index) =>
      callMcpTool("greet", { name }, requestIds[index])
    );
    const results = await Promise.all(promises);

    // Verify each response contains its own name and NO OTHER names
    results.forEach((result, index) => {
      const expectedName = names[index];
      const expectedId = requestIds[index];

      expect(result.jsonrpc).toBe("2.0");
      expect(result.id).toBe(expectedId);
      expect(result.result).toBeDefined();
      expect(result.result.content).toBeDefined();
      expect(result.result.content[0].type).toBe("text");

      const responseText = result.result.content[0].text;

      // Must contain its own name
      expect(responseText).toContain(expectedName);

      // Must NOT contain any other name
      names.forEach((otherName, otherIndex) => {
        if (otherIndex !== index) {
          expect(responseText).not.toContain(otherName);
        }
      });

      // Must not be an error
      expect(result.result.isError).not.toBe(true);
    });
  });

  it("handles invalid timezone (Mars/Base) with isError=true without throwing", async () => {
    const requestId = "req-mars";
    const result = await callMcpTool("get_time", { timezone: "Mars/Base" }, requestId);

    expect(result.jsonrpc).toBe("2.0");
    expect(result.id).toBe(requestId);
    expect(result.result).toBeDefined();
    expect(result.result.isError).toBe(true);
    expect(result.result.content[0].type).toBe("text");
    expect(result.result.content[0].text).toContain("Invalid timezone");
    expect(result.result.content[0].text).toContain("Mars/Base");
  });
});
