import { describe, it, expect } from "vitest";
import { exports } from "cloudflare:workers";

interface JsonRpcResponse {
  jsonrpc: string;
  id: string;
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

async function sendMcpRequest(
  method: string,
  params: Record<string, unknown>,
  requestId: string
): Promise<JsonRpcResponse> {
  const request = new Request("https://example.com/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      method,
      params,
      id: requestId,
    }),
  });

  const response = await exports.default.fetch(request);
  expect(response.status).toBe(200);

  const contentType = response.headers.get("content-type") || "";
  const text = await response.text();

  if (contentType.includes("text/event-stream")) {
    const events = parseSSE(text);
    const responseEvent = events.find(
      (e) => e.data.includes('"result"') || e.data.includes('"error"')
    );
    expect(responseEvent).toBeDefined();
    return JSON.parse(responseEvent!.data) as JsonRpcResponse;
  }

  return JSON.parse(text) as JsonRpcResponse;
}

describe("Step 03 MCP Server - Tools, Resources, and Prompts", () => {
  it("creates a note, exposes it via resources/list & resources/read, and deletes it", async () => {
    const createRes = await sendMcpRequest(
      "tools/call",
      {
        name: "create_note",
        arguments: {
          title: "Karachi Foods Q4",
          content: "Follow up on wholesale order pricing.",
        },
      },
      "req-create"
    );

    expect(createRes.error).toBeUndefined();
    const createResult = createRes.result as {
      content: Array<{ type: string; text?: string; resource?: { uri: string } }>;
      isError?: boolean;
    };
    expect(createResult.isError).not.toBe(true);
    const createdUri = createResult.content[1].resource?.uri;
    expect(createdUri).toMatch(/^note:\/\/note-/);

    // List resource templates
    const templatesRes = await sendMcpRequest(
      "resources/templates/list",
      {},
      "req-templates"
    );
    const templatesResult = templatesRes.result as {
      resourceTemplates: Array<{ uriTemplate: string; name: string }>;
    };
    expect(
      templatesResult.resourceTemplates.some(
        (t) => t.uriTemplate === "note://{id}"
      )
    ).toBe(true);

    // List concrete resources
    const listRes = await sendMcpRequest("resources/list", {}, "req-list-res");
    const listResult = listRes.result as {
      resources: Array<{ uri: string; title?: string; mimeType?: string }>;
    };
    expect(listResult.resources.some((r) => r.uri === createdUri)).toBe(true);

    // Read the note resource
    const readRes = await sendMcpRequest(
      "resources/read",
      { uri: createdUri },
      "req-read-res"
    );
    const readResult = readRes.result as {
      contents: Array<{ uri: string; mimeType: string; text: string }>;
    };
    expect(readResult.contents[0].uri).toBe(createdUri);
    expect(readResult.contents[0].text).toContain("Karachi Foods Q4");
    expect(readResult.contents[0].text).toContain(
      "Follow up on wholesale order pricing."
    );

    // Delete the note via tool and verify resources/read returns an error
    const noteId = createdUri!.replace("note://", "");
    const deleteRes = await sendMcpRequest(
      "tools/call",
      { name: "delete_note", arguments: { id: noteId } },
      "req-delete"
    );
    expect(deleteRes.error).toBeUndefined();

    const missingReadRes = await sendMcpRequest(
      "resources/read",
      { uri: createdUri },
      "req-read-missing"
    );
    expect(missingReadRes.error).toBeDefined();
  });

  it("lists and gets the summarize_notes prompt with and without tag", async () => {
    const promptsListRes = await sendMcpRequest(
      "prompts/list",
      {},
      "req-prompts-list"
    );
    const promptsList = promptsListRes.result as {
      prompts: Array<{ name: string; title?: string }>;
    };
    expect(promptsList.prompts.some((p) => p.name === "summarize_notes")).toBe(
      true
    );

    const promptWithTagRes = await sendMcpRequest(
      "prompts/get",
      { name: "summarize_notes", arguments: { tag: "Karachi" } },
      "req-prompt-tag"
    );
    const promptWithTag = promptWithTagRes.result as {
      messages: Array<{ role: string; content: { type: string; text: string } }>;
    };
    expect(promptWithTag.messages[0].role).toBe("user");
    expect(promptWithTag.messages[0].content.text).toContain('related to "Karachi"');
    expect(promptWithTag.messages[0].content.text).toContain("list_notes");
    expect(promptWithTag.messages[0].content.text).toContain("note://{id}");

    const promptNoTagRes = await sendMcpRequest(
      "prompts/get",
      { name: "summarize_notes", arguments: {} },
      "req-prompt-notag"
    );
    const promptNoTag = promptNoTagRes.result as {
      messages: Array<{ role: string; content: { type: string; text: string } }>;
    };
    expect(promptNoTag.messages[0].content.text).toContain(
      "Please summarize my saved notes."
    );
  });
});
