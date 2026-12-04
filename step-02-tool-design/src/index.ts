import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

/**
 * Note interface - stored in KV
 */
interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

/**
 * Factory function that creates a fresh MCP server for each request.
 * This keeps the server stateless - no request data is stored in module scope.
 */
function createServer(env: Env) {
  const server = new McpServer({
    name: "learn-mcp-step-02",
    version: "1.0.0",
  });

  // Tool 1: list_notes - list all notes (read-only)
  server.registerTool(
    "list_notes",
    {
      description: "List all notes. Returns the ID, title, and creation date of each note. Use this to see what notes exist before getting or deleting one.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
      },
    },
    async () => {
      try {
        // List all keys in the NOTES namespace
        const { keys } = await env.NOTES.list();

        if (keys.length === 0) {
          return {
            content: [
              { type: "text", text: "No notes found. Use create_note to add your first note." },
              {
                type: "resource",
                resource: {
                  uri: "notes://list",
                  mimeType: "application/json",
                  text: JSON.stringify({ notes: [], count: 0 }, null, 2)
                }
              }
            ],
          };
        }

        // Fetch all notes
        const notes: Array<{ id: string; title: string; createdAt: string }> = [];
        for (const key of keys) {
          const noteJson = await env.NOTES.get(key.name);
          if (noteJson) {
            const note: Note = JSON.parse(noteJson);
            notes.push({
              id: note.id,
              title: note.title,
              createdAt: note.createdAt,
            });
          }
        }

        // Sort by creation date (newest first)
        notes.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

        return {
          content: [
            {
              type: "text",
              text: `Found ${notes.length} note${notes.length === 1 ? '' : 's'}. Use get_note with an ID to read the full content.`
            },
            {
              type: "resource",
              resource: {
                uri: "notes://list",
                mimeType: "application/json",
                text: JSON.stringify({ notes, count: notes.length }, null, 2)
              }
            }
          ],
        };
      } catch (error) {
        return {
          content: [
            { type: "text", text: `Error listing notes: ${error instanceof Error ? error.message : 'Unknown error'}` }
          ],
          isError: true,
        };
      }
    }
  );

  // Tool 2: get_note - get a specific note by ID (read-only)
  server.registerTool(
    "get_note",
    {
      description: "Get a specific note by its ID. Returns the full note content including title and text. The ID comes from list_notes.",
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
                text: `Note with ID "${id}" not found. Use list_notes to see available notes.`
              }
            ],
            isError: true,
          };
        }

        const note: Note = JSON.parse(noteJson);

        return {
          content: [
            {
              type: "text",
              text: `**${note.title}**\n\n${note.content}\n\n_Created: ${new Date(note.createdAt).toLocaleString()}_`
            },
            {
              type: "resource",
              resource: {
                uri: `notes://${note.id}`,
                mimeType: "application/json",
                text: JSON.stringify(note, null, 2)
              }
            }
          ],
        };
      } catch (error) {
        return {
          content: [
            { type: "text", text: `Error reading note: ${error instanceof Error ? error.message : 'Unknown error'}` }
          ],
          isError: true,
        };
      }
    }
  );

  // Tool 3: create_note - create a new note
  server.registerTool(
    "create_note",
    {
      description: "Create a new note with a title and content. Returns the new note's ID. The title should be short (under 100 chars), content can be longer.",
      inputSchema: z.object({
        title: z.string().min(1).max(100).describe("Note title (1-100 characters)"),
        content: z.string().min(1).max(5000).describe("Note content (1-5000 characters)"),
      }),
    },
    async ({ title, content }) => {
      try {
        // Generate a unique ID (simple timestamp-based for demo)
        const id = `note-${Date.now()}-${Math.random().toString(36).substring(7)}`;

        const note: Note = {
          id,
          title,
          content,
          createdAt: new Date().toISOString(),
        };

        // Store in KV
        await env.NOTES.put(id, JSON.stringify(note));

        return {
          content: [
            {
              type: "text",
              text: `Note created successfully with ID: ${id}. Use get_note to read it back.`
            },
            {
              type: "resource",
              resource: {
                uri: `notes://${id}`,
                mimeType: "application/json",
                text: JSON.stringify(note, null, 2)
              }
            }
          ],
        };
      } catch (error) {
        return {
          content: [
            { type: "text", text: `Error creating note: ${error instanceof Error ? error.message : 'Unknown error'}` }
          ],
          isError: true,
        };
      }
    }
  );

  // Tool 4: delete_note - delete a note (destructive)
  server.registerTool(
    "delete_note",
    {
      description: "Delete a note by its ID. This action cannot be undone. The ID comes from list_notes.",
      inputSchema: z.object({
        id: z.string().min(1).describe("The note ID to delete (from list_notes)"),
      }),
      annotations: {
        destructiveHint: true,
      },
    },
    async ({ id }) => {
      try {
        // Check if note exists first
        const noteJson = await env.NOTES.get(id);

        if (!noteJson) {
          return {
            content: [
              {
                type: "text",
                text: `Note with ID "${id}" not found. Use list_notes to see available notes.`
              }
            ],
            isError: true,
          };
        }

        const note: Note = JSON.parse(noteJson);

        // Delete from KV
        await env.NOTES.delete(id);

        return {
          content: [
            {
              type: "text",
              text: `Note "${note.title}" (ID: ${id}) deleted successfully.`
            },
            {
              type: "resource",
              resource: {
                uri: `notes://${id}/deleted`,
                mimeType: "application/json",
                text: JSON.stringify({ deleted: true, id, title: note.title }, null, 2)
              }
            }
          ],
        };
      } catch (error) {
        return {
          content: [
            { type: "text", text: `Error deleting note: ${error instanceof Error ? error.message : 'Unknown error'}` }
          ],
          isError: true,
        };
      }
    }
  );

  return server;
}

// Export the Worker's fetch handler with proper typing
export default {
  fetch(request, env, ctx) {
    // Create handler with access to env through closure
    const handler = createMcpHandler(() => createServer(env));
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
