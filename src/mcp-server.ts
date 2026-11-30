import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { WebhookStore } from "./store.js";

// Tool results are text the model reads; pretty-printed JSON is easy for it to parse.
function json(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

export function createMcpServer(store: WebhookStore): McpServer {
  const server = new McpServer({ name: "webhook-inspector", version: "0.1.0" });

  server.registerTool(
    "list_webhooks",
    {
      title: "List webhooks",
      description:
        "List recently captured webhooks, newest first. Returns a summary of each (id, time, method, path, size). Use get_webhook to see headers and body.",
      inputSchema: {
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(20)
          .describe("How many webhooks to return"),
      },
    },
    async ({ limit }) => {
      const summaries = store.list(limit).map((w) => ({
        id: w.id,
        receivedAt: w.receivedAt,
        method: w.method,
        path: w.path,
        bodyBytes: Buffer.byteLength(w.body),
      }));
      return json(summaries);
    },
  );

  server.registerTool(
    "get_webhook",
    {
      title: "Get webhook",
      description:
        "Get one captured webhook by id, including all headers and the raw body.",
      inputSchema: {
        id: z.string().describe("Webhook id from list_webhooks"),
      },
    },
    async ({ id }) => {
      const webhook = store.get(id);
      if (!webhook) {
        return {
          ...json({ error: `No webhook with id ${id}` }),
          isError: true,
        };
      }
      return json(webhook);
    },
  );

  return server;
}
