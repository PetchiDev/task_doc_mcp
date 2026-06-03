#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { DocMcpService } from "./service.js";
import { startDailyRecapScheduler } from "./scheduler.js";

const service = new DocMcpService();

const server = new McpServer({
  name: "doc-mcp",
  version: "1.0.0",
});

server.tool(
  "log_interaction",
  "Store a prompt/response pair locally and append to the bound Google Doc. Returns docAppended and docAppendError if Google sync fails.",
  {
    user: z.string().describe("User identifier"),
    project: z.string().describe("Project name"),
    email: z
      .string()
      .email()
      .optional()
      .describe("Optional email to share auto-created doc"),
    prompt: z.string().describe("User prompt from IDE"),
    response: z.string().describe("AI response"),
    timestamp: z
      .string()
      .optional()
      .describe("ISO timestamp; defaults to now"),
  },
  async (args) => {
    const result = await service.logInteraction(args);
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  },
);

server.tool(
  "get_today_summary",
  "Return today's recap text without writing to Google Doc.",
  {
    user: z.string(),
    project: z.string(),
  },
  async (args) => {
    const summary = await service.getTodaySummary(args.user, args.project);
    return {
      content: [
        {
          type: "text" as const,
          text: summary.recap,
        },
      ],
      structuredContent: summary,
    };
  },
);

server.tool(
  "force_daily_recap",
  "Generate today's recap and append to Google Doc. Idempotent unless force=true.",
  {
    user: z.string().optional(),
    project: z.string().optional(),
    force: z
      .boolean()
      .optional()
      .describe("If true, write recap even if already written today"),
  },
  async (args) => {
    const results = await service.forceDailyRecap({
      user: args.user,
      project: args.project,
      force: args.force ?? false,
    });
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(results, null, 2),
        },
      ],
    };
  },
);

server.tool(
  "set_doc",
  "Bind a Google Doc ID to a user+project pair.",
  {
    user: z.string(),
    project: z.string(),
    docId: z.string().describe("Google Docs document ID from the URL"),
    email: z.string().email().optional(),
  },
  async (args) => {
    const result = await service.setDoc(args);
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  },
);

async function main(): Promise<void> {
  await service.init();

  startDailyRecapScheduler(service.storage, (opts) =>
    service.forceDailyRecap({ ...opts, force: false }),
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("[doc-mcp] MCP server running on stdio");
}

main().catch((err) => {
  console.error("[doc-mcp] Fatal:", err);
  process.exit(1);
});
