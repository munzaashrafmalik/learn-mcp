import {
  McpServer,
  ResourceNotFoundError,
  ResourceTemplate,
} from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { env } from "cloudflare:workers";
import { z } from "zod";

/**
 * Note interface - stored in Workers KV under key = id.
 */
interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

/**
 * Load all notes from KV, sorted newest first.
 */
async function loadAllNotes(): Promise<Note[]> {
  const { keys } = await env.NOTES.list();
  const rawValues = await Promise.all(keys.map((key) => env.NOTES.get(key.name)));
  const notes: Note[] = [];

  for (const raw of rawValues) {
    if (raw) {
      notes.push(JSON.parse(raw) as Note);
    }
  }

  notes.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  return notes;
}

/**
 * Format a note as plain text for resources/read.
 */
function formatNoteResourceText(note: Note): string {
  return `# ${note.title}\n\n${note.content}\n\nCreated: ${note.createdAt}`;
}

/**
 * Build a fresh, stateless McpServer instance per request.
 */
function createServer(): McpServer {
  const server = new McpServer({
    name: "learn-mcp-step-03",
    version: "1.0.0",
  });

  // Tool 1: list_notes - model-controlled discovery of existing note IDs and titles
  server.registerTool(
    "list_notes",
    {
      title: "List Notes",
      description:
        "List all notes. Returns the ID, title, and creation date of each note. Use this to see what notes exist before getting or deleting one.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
      },
    },
    async () => {
      try {
        const allNotes = await loadAllNotes();
        const summaries = allNotes.map(({ id, title, createdAt }) => ({
          id,
          title,
          createdAt,
        }));

        const summaryText =
          summaries.length === 0
            ? "No notes found. Use create_note to add your first note."
            : `Found ${summaries.length} note${summaries.length === 1 ? "" : "s"}. Use get_note with an ID to read the full content.`;

        return {
          content: [
            { type: "text", text: summaryText },
            {
              type: "resource",
              resource: {
                uri: "note://list",
                mimeType: "application/json",
                text: JSON.stringify(
                  { notes: summaries, count: summaries.length },
                  null,
                  2
                ),
              },
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Error listing notes: ${error instanceof Error ? error.message : "Unknown error"}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // Tool 2: get_note - model-controlled read of a specific note by ID
  server.registerTool(
    "get_note",
    {
      title: "Get Note",
      description:
        "Get a specific note by its ID. Returns the full note content including title and text. The ID comes from list_notes.",
      inputSchema: z.object({
        id: z.string().min(1).describe("The note ID (from list_notes)"),
      }),
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ id }) => {
      try {
        const noteJson = await env.NOTES.get(id);

        if (!noteJson) {
          return {
            content: [
              {
                type: "text",
                text: `Note with ID "${id}" not found. Use list_notes to see available notes.`,
              },
            ],
            isError: true,
          };
        }

        const note: Note = JSON.parse(noteJson);

        return {
          content: [
            {
              type: "text",
              text: `**${note.title}**\n\n${note.content}\n\n_Created: ${new Date(note.createdAt).toLocaleString()}_`,
            },
            {
              type: "resource",
              resource: {
                uri: `note://${note.id}`,
                mimeType: "application/json",
                text: JSON.stringify(note, null, 2),
              },
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Error reading note: ${error instanceof Error ? error.message : "Unknown error"}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // Tool 3: create_note - creates a note and emits a resources/list_changed notification
  server.registerTool(
    "create_note",
    {
      title: "Create Note",
      description:
        "Create a new note with a title and content. Returns the new note's ID. The title should be short (under 100 chars), content can be longer.",
      inputSchema: z.object({
        title: z.string().min(1).max(100).describe("Note title (1-100 characters)"),
        content: z
          .string()
          .min(1)
          .max(5000)
          .describe("Note content (1-5000 characters)"),
      }),
    },
    async ({ title, content }) => {
      try {
        const id = `note-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`;

        const note: Note = {
          id,
          title,
          content,
          createdAt: new Date().toISOString(),
        };

        await env.NOTES.put(id, JSON.stringify(note));

        // Notify any open subscriptions/listen stream on this isolate that the resource list changed
        handler.notify.resourcesChanged();

        return {
          content: [
            {
              type: "text",
              text: `Note created successfully with ID: ${id}. Use get_note to read it back.`,
            },
            {
              type: "resource",
              resource: {
                uri: `note://${id}`,
                mimeType: "application/json",
                text: JSON.stringify(note, null, 2),
              },
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Error creating note: ${error instanceof Error ? error.message : "Unknown error"}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // Tool 4: delete_note - deletes a note and emits a resources/list_changed notification
  server.registerTool(
    "delete_note",
    {
      title: "Delete Note",
      description:
        "Delete a note by its ID. This action cannot be undone. The ID comes from list_notes.",
      inputSchema: z.object({
        id: z.string().min(1).describe("The note ID to delete (from list_notes)"),
      }),
      annotations: {
        destructiveHint: true,
      },
    },
    async ({ id }) => {
      try {
        const noteJson = await env.NOTES.get(id);

        if (!noteJson) {
          return {
            content: [
              {
                type: "text",
                text: `Note with ID "${id}" not found. Use list_notes to see available notes.`,
              },
            ],
            isError: true,
          };
        }

        const note: Note = JSON.parse(noteJson);
        await env.NOTES.delete(id);

        // Notify any open subscriptions/listen stream on this isolate that the resource list changed
        handler.notify.resourcesChanged();

        return {
          content: [
            {
              type: "text",
              text: `Note "${note.title}" (ID: ${id}) deleted successfully.`,
            },
            {
              type: "resource",
              resource: {
                uri: `note://${id}/deleted`,
                mimeType: "application/json",
                text: JSON.stringify(
                  { deleted: true, id, title: note.title },
                  null,
                  2
                ),
              },
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Error deleting note: ${error instanceof Error ? error.message : "Unknown error"}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // Resource: expose every saved note via the note://{id} resource template
  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      list: async () => {
        const notes = await loadAllNotes();
        return {
          resources: notes.map((note) => ({
            uri: `note://${note.id}`,
            name: note.id,
            title: note.title,
            description: `Note created ${new Date(note.createdAt).toLocaleDateString()}`,
            mimeType: "text/plain",
          })),
        };
      },
    }),
    {
      title: "Saved Note",
      description: "Read a saved note by its ID as plain text so it can be attached to a chat.",
      mimeType: "text/plain",
    },
    async (uri, variables) => {
      const rawId = variables.id;
      const id = Array.isArray(rawId) ? rawId[0] : rawId;

      if (!id) {
        throw new ResourceNotFoundError(uri.href, "Missing note ID in URI.");
      }

      const noteJson = await env.NOTES.get(id);
      if (!noteJson) {
        throw new ResourceNotFoundError(uri.href, `Note "${id}" not found.`);
      }

      const note: Note = JSON.parse(noteJson);
      return {
        contents: [
          {
            uri: uri.href,
            mimeType: "text/plain",
            text: formatNoteResourceText(note),
          },
        ],
      };
    }
  );

  // Prompt: summarize_notes - user-picked template with optional tag filter
  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize Notes",
      description:
        "Prepare a concise summary of saved notes, optionally filtered by a tag or keyword.",
      argsSchema: z.object({
        tag: z
          .string()
          .optional()
          .describe("Optional tag or keyword to focus the summary on"),
      }),
    },
    ({ tag }) => {
      const filterClause = tag
        ? ` focusing only on notes related to "${tag}"`
        : "";

      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text:
                `Please summarize my saved notes${filterClause}. ` +
                `First call the list_notes tool to see what notes exist, or read any note://{id} resources already attached to this chat. ` +
                `For any note you still need to read, call get_note with its ID, then give me a clear, bulleted summary organized by topic and action items.`,
            },
          },
        ],
      };
    }
  );

  return server;
}

// Create the stateless MCP handler once at module level
const handler = createMcpHandler(createServer);

// Export the Worker's fetch handler
export default {
  fetch(request, env, ctx) {
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
