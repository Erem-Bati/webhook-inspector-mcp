#!/usr/bin/env node
import { startCaptureServer } from "./capture-server.js";
import type { CapturedWebhook } from "./types.js";

const port = Number(process.env.WEBHOOK_INSPECTOR_PORT ?? 4400);

// Temporary in-memory storage; replaced by SQLite in the next step.
const webhooks: CapturedWebhook[] = [];

startCaptureServer(port, (webhook) => {
  webhooks.push(webhook);
  console.error(
	`${webhook.method} ${webhook.path} (${webhook.body.length} bytes)`,
  );
});
