Live server URL: https://learn-mcp-step-03.munzaashrafmalik.workers.dev/mcp

# Step 03: Resources and Prompts - Notes

## What I Built

Expanded the Step 02 notes server in `step-03-resources-and-prompts/` to implement all three MCP primitives using `@modelcontextprotocol/server` v2 and `createMcpHandler` (`agents/mcp/server`), backed by Workers KV (`NOTES`):

### 1. Tools (Model-Controlled)
- `list_notes` (`readOnlyHint: true`): Lists all saved note IDs, titles, and creation dates.
- `get_note` (`readOnlyHint: true`): Fetches a single note by ID.
- `create_note`: Creates a note in KV and calls `handler.notify.resourcesChanged()`.
- `delete_note` (`destructiveHint: true`): Deletes a note from KV and calls `handler.notify.resourcesChanged()`.

### 2. Resources (Application / User-Controlled)
- Registered a `ResourceTemplate("note://{id}", { list })` with `server.registerResource(...)`.
- `resources/list` enumerates all notes from KV as `note://{id}` resources.
- `resources/templates/list` exposes `note://{id}`.
- `resources/read` returns the plain-text markdown note content (or a `ResourceNotFoundError` if the ID does not exist).

### 3. Prompts (User-Controlled)
- Registered `summarize_notes` with an optional `tag` string argument via `server.registerPrompt(...)`.
- Returns a user message guiding the model to inspect attached `note://{id}` resources or call `list_notes` / `get_note` to build a structured summary.

## Why List-Changed Notifications Are Isolate-Local

When `create_note` or `delete_note` calls `handler.notify.resourcesChanged()`, the Agents SDK uses an in-memory event bus inside that Worker isolate. Therefore, `notifications/resources/list_changed` only reaches clients that currently have an open `subscriptions/listen` stream on that exact Worker isolate. For this step that is acceptable because clients can also call `resources/list` directly on demand, and persistent cross-isolate fan-out would require Durable Objects or Pub/Sub.

## Why MCP Prompts Are Rarely Used Today (vs. Skills Over MCP in Step 10)

- **Prompts (`prompts/list`, `prompts/get`):** The **user** must explicitly pick a prompt from a slash menu or UI picker and supply arguments before the conversation even uses it. Client support for MCP prompts also varies across hosts.
- **Skills over MCP (`skill://` resources, Step 10):** The **model** decides when a procedure is relevant, loads the skill resource on demand (`resources/read`), and follows multi-step instructions automatically without forcing the user to memorize slash commands. Because skills build on `resources/read`, they work more consistently across clients and scale better for real business workflows.

## Tool, Resource, or Prompt? (Server Review)

| Feature | Primitive | Why |
| --- | --- | --- |
| `create_note`, `delete_note` | **Tool** | Have side effects (write/delete in KV); the model invokes them when the user asks to save or remove data. |
| `list_notes`, `get_note` | **Tool** (plus **Resource** mirror) | Model-controlled lookups so the assistant can fetch notes autonomously during a conversation. Keeping `list_notes` and `get_note` alongside resources ensures compatibility even in clients with limited resource UI. |
| `note://{id}` | **Resource** | Read-only data with a stable URI that the user or host app can intentionally browse and attach as context without waiting for a tool call. |
| `summarize_notes` | **Prompt** | A repeatable user-triggered workflow template; kept minimal here because reusable procedures work better as Skills in Step 10. |

## Verification Commands

- Typecheck: `npm run typecheck`
- Tests: `npm test`
- Deploy: `npm run deploy`
