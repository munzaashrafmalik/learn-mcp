import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

/**
 * Factory function that creates a fresh MCP server for each request.
 * This keeps the server stateless - no request data is stored in module scope.
 */
function createServer() {
  const server = new McpServer({
    name: "learn-mcp-step-01",
    version: "1.0.0",
  });

  // Tool 1: greet - takes a required name and returns a friendly greeting
  server.registerTool(
    "greet",
    {
      description: "Return a friendly greeting for the given name",
      inputSchema: z.object({
        name: z.string().min(1).describe("The name to greet"),
      }),
    },
    async ({ name }) => ({
      content: [{ type: "text", text: `Hello, ${name}! Welcome to the MCP server.` }],
    })
  );

  // Tool 2: get_time - takes an optional IANA timezone and returns the current time
  server.registerTool(
    "get_time",
    {
      description: "Get the current time, optionally in a specific IANA timezone (e.g., 'America/New_York', 'Europe/London', 'Asia/Tokyo')",
      inputSchema: z.object({
        timezone: z.string().optional().describe("IANA timezone name (optional, defaults to UTC)"),
      }),
    },
    async ({ timezone }) => {
      try {
        const now = new Date();
        const timeZone = timezone || "UTC";

        // Intl.DateTimeFormat will throw RangeError if timezone is invalid
        const formatter = new Intl.DateTimeFormat("en-US", {
          timeZone,
          dateStyle: "full",
          timeStyle: "long",
        });

        const formattedTime = formatter.format(now);

        return {
          content: [
            {
              type: "text",
              text: `Current time in ${timeZone}: ${formattedTime}`,
            },
          ],
        };
      } catch (error) {
        // Catch RangeError for invalid timezone
        if (error instanceof RangeError) {
          return {
            content: [
              {
                type: "text",
                text: `Error: Invalid timezone "${timezone}". Please provide a valid IANA timezone name (e.g., 'America/New_York', 'UTC', 'Asia/Tokyo').`,
              },
            ],
            isError: true,
          };
        }
        // Re-throw unexpected errors
        throw error;
      }
    }
  );

  return server;
}

// Create the handler once at module level (README requirement)
// The handler will call createServer() for each request, ensuring statelessness
const handler = createMcpHandler(createServer);

// Export the Worker's fetch handler with proper typing
export default {
  fetch(request, env, ctx) {
    return handler(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
