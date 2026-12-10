import {
  McpServer,
  ResourceNotFoundError,
  ResourceTemplate,
  type McpRequestContext,
} from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { env } from "cloudflare:workers";
import { z } from "zod";
import type { VerifiedMcpIdentity } from "./auth";

interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: string;
}

function getIdentity(ctx: McpRequestContext): VerifiedMcpIdentity {
  const extra = ctx.authInfo?.extra as Partial<VerifiedMcpIdentity> | undefined;
  if (!extra?.userId || !extra?.orgId || !extra?.role) {
    throw new Error("Missing verified MCP identity on request context");
  }
  return {
    userId: extra.userId,
    orgId: extra.orgId,
    role: extra.role,
  };
}

function notePrefix(identity: VerifiedMcpIdentity): string {
  return `org:${identity.orgId}:user:${identity.userId}:note:`;
}

function noteKey(identity: VerifiedMcpIdentity, noteId: string): string {
  return `${notePrefix(identity)}${noteId}`;
}

async function loadUserNotes(identity: VerifiedMcpIdentity): Promise<Note[]> {
  const { keys } = await env.NOTES.list({ prefix: notePrefix(identity) });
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

function formatNoteResourceText(note: Note): string {
  return `# ${note.title}\n\n${note.content}\n\nCreated: ${note.createdAt}`;
}

function createServer(ctx: McpRequestContext): McpServer {
  const identity = getIdentity(ctx);

  const server = new McpServer({
    name: "learn-mcp-step-04",
    version: "1.0.0",
  });

  // Tool 1: list_notes - lists only notes owned by the authenticated user in their active company
  server.registerTool(
    "list_notes",
    {
      title: "List Notes",
      description:
        "List all of your notes in your current company workspace. Returns ID, title, and creation date.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
      },
    },
    async () => {
      try {
        const allNotes = await loadUserNotes(identity);
        const summaries = allNotes.map(({ id, title, createdAt }) => ({
          id,
          title,
          createdAt,
        }));

        const summaryText =
          summaries.length === 0
            ? "No notes found for your account in this company. Use create_note to add your first note."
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

  // Tool 2: get_note - reads a single note scoped to org + user
  server.registerTool(
    "get_note",
    {
      title: "Get Note",
      description:
        "Get one of your notes by its ID. Returns the full title and content.",
      inputSchema: z.object({
        id: z.string().min(1).describe("The note ID (from list_notes)"),
      }),
      annotations: {
        readOnlyHint: true,
      },
    },
    async ({ id }) => {
      try {
        const noteJson = await env.NOTES.get(noteKey(identity, id));

        if (!noteJson) {
          return {
            content: [
              {
                type: "text",
                text: `Note with ID "${id}" not found. Use list_notes to see your notes.`,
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

  // Tool 3: create_note - writes under org:<orgId>:user:<userId>:note:<noteId>
  server.registerTool(
    "create_note",
    {
      title: "Create Note",
      description:
        "Create a new private note in your current company workspace. Returns the new note ID.",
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

        await env.NOTES.put(noteKey(identity, id), JSON.stringify(note));
        mcpHandler.notify.resourcesChanged();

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

  // Tool 4: delete_note - deletes only a note owned by this user in this company
  server.registerTool(
    "delete_note",
    {
      title: "Delete Note",
      description:
        "Delete one of your notes by its ID. This action cannot be undone.",
      inputSchema: z.object({
        id: z.string().min(1).describe("The note ID to delete (from list_notes)"),
      }),
      annotations: {
        destructiveHint: true,
      },
    },
    async ({ id }) => {
      try {
        const key = noteKey(identity, id);
        const noteJson = await env.NOTES.get(key);

        if (!noteJson) {
          return {
            content: [
              {
                type: "text",
                text: `Note with ID "${id}" not found. Use list_notes to see your notes.`,
              },
            ],
            isError: true,
          };
        }

        const note: Note = JSON.parse(noteJson);
        await env.NOTES.delete(key);
        mcpHandler.notify.resourcesChanged();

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

  // Tool 5: list_company_members - admin-only role-checked tool
  server.registerTool(
    "list_company_members",
    {
      title: "List Company Members",
      description:
        "Admin-only: list all members and roles in your current company workspace.",
      inputSchema: z.object({}),
      annotations: {
        readOnlyHint: true,
      },
    },
    async () => {
      if (identity.role !== "admin" && identity.role !== "owner") {
        return {
          content: [
            {
              type: "text",
              text: `Forbidden (403): Your role is "${identity.role}". Only company admins can list company members.`,
            },
          ],
          isError: true,
        };
      }

      try {
        const result = await env.AUTH_DB.prepare(
          `SELECT u.id AS userId, u.name AS name, u.email AS email, m.role AS role, m.createdAt AS joinedAt
           FROM member m
           JOIN user u ON u.id = m.userId
           WHERE m.organizationId = ?
           ORDER BY m.createdAt ASC`
        )
          .bind(identity.orgId)
          .all<{
            userId: string;
            name: string;
            email: string;
            role: string;
            joinedAt: string;
          }>();

        const members = result.results ?? [];

        return {
          content: [
            {
              type: "text",
              text: `Found ${members.length} member${members.length === 1 ? "" : "s"} in your company.`,
            },
            {
              type: "resource",
              resource: {
                uri: `company://${identity.orgId}/members`,
                mimeType: "application/json",
                text: JSON.stringify({ orgId: identity.orgId, members }, null, 2),
              },
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Error listing company members: ${error instanceof Error ? error.message : "Unknown error"}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // Resource: note://{id} scoped strictly to the authenticated user & company
  server.registerResource(
    "note",
    new ResourceTemplate("note://{id}", {
      list: async () => {
        const notes = await loadUserNotes(identity);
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
      description: "Read one of your saved notes as plain text.",
      mimeType: "text/plain",
    },
    async (uri, variables) => {
      const rawId = variables.id;
      const id = Array.isArray(rawId) ? rawId[0] : rawId;

      if (!id) {
        throw new ResourceNotFoundError(uri.href, "Missing note ID in URI.");
      }

      const noteJson = await env.NOTES.get(noteKey(identity, id));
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

  // Prompt: summarize_notes
  server.registerPrompt(
    "summarize_notes",
    {
      title: "Summarize Notes",
      description:
        "Prepare a concise summary of your saved notes, optionally filtered by a tag or keyword.",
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
export const mcpHandler = createMcpHandler(createServer);
