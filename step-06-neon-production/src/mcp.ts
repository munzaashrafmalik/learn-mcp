import {
  McpServer,
  type McpRequestContext,
} from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";
import type { VerifiedMcpIdentity } from "./auth";
import {
  describeSchema,
  answerBusinessQuestion,
  answerBusinessQuestionSchema,
  compareDesigns,
  compareDesignsSchema,
  type ToolEnv,
} from "./tools";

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

/**
 * Create server factory that accepts env from outside
 */
export function createServerFactory(toolEnv: ToolEnv) {
  return (ctx: McpRequestContext): McpServer => {
    const identity = getIdentity(ctx);

    const server = new McpServer({
      name: "learn-mcp-step-05",
      version: "1.0.0",
    });

    // Tool 1: describe_schema
    server.registerTool(
      "describe_schema",
      {
        title: "Describe Database Schema",
        description:
          "Show the sales database schema: tables, columns, data types, and constraints. Use this to understand what data is available.",
        inputSchema: z.object({}),
        annotations: {
          readOnlyHint: true,
        },
      },
      async () => {
        return await describeSchema(toolEnv, identity.orgId);
      }
    );

    // Tool 2: answer_business_question
    server.registerTool(
      "answer_business_question",
      {
        title: "Answer Business Question",
        description:
          "Answer one of several predefined business questions about sales data: monthly revenue, top products, best customers, revenue by category, or recent orders. All queries use fixed, reviewed SQL scoped to your company.",
        inputSchema: answerBusinessQuestionSchema,
        annotations: {
          readOnlyHint: true,
        },
      },
      async (input) => {
        const validated = answerBusinessQuestionSchema.parse(input);
        return await answerBusinessQuestion(toolEnv, identity.orgId, validated);
      }
    );

    // Tool 3: compare_designs
    server.registerTool(
      "compare_designs",
      {
        title: "Compare Flat vs Normalized Design",
        description:
          "Educational tool: runs the same question against the flat (staging_sales) and normalized (3NF) schemas to demonstrate why normalization matters. Shows how the flat table can have data inconsistencies.",
        inputSchema: compareDesignsSchema,
        annotations: {
          readOnlyHint: true,
        },
      },
      async (input) => {
        const validated = compareDesignsSchema.parse(input);
        return await compareDesigns(toolEnv, identity.orgId, validated);
      }
    );

    return server;
  };
}

/**
 * Create MCP handler with env
 */
export function createMcpHandlerWithEnv(env: ToolEnv) {
  return createMcpHandler(createServerFactory(env));
}
