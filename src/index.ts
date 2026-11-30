#!/usr/bin/env node
import { homedir } from "node:os";
import { join } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { startCaptureServer } from "./capture-server.js";
import { createMcpServer } from "./mcp-server.js";
import { WebhookStore } from "./store.js";

const port = Number(process.env.WEBHOOK_INSPECTOR_PORT ?? 4400);
const dbPath =
  process.env.WEBHOOK_INSPECTOR_DB ??
  join(homedir(), ".webhook-inspector", "webhooks.db");

const store = new WebhookStore(dbPath);

const httpServer = startCaptureServer(port, (webhook) => {
  store.save(webhook);
  console.error(
    `${webhook.method} ${webhook.path} (${webhook.body.length} bytes)`,
  );
});

const mcpServer = createMcpServer(store, {
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
  twilioAuthToken: process.env.TWILIO_AUTH_TOKEN,
});
await mcpServer.connect(new StdioServerTransport());

// The AI client owns our lifetime: when it closes stdin, shut down and free the port.
function shutdown(): void {
  httpServer.close();
  store.close();
  process.exit(0);
}
process.stdin.on("end", shutdown);
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
