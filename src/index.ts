#!/usr/bin/env node
import { homedir } from "node:os";
import { join } from "node:path";
import { startCaptureServer } from "./capture-server.js";
import { WebhookStore } from "./store.js";

const port = Number(process.env.WEBHOOK_INSPECTOR_PORT ?? 4400);
const dbPath =
  process.env.WEBHOOK_INSPECTOR_DB ??
  join(homedir(), ".webhook-inspector", "webhooks.db");

const store = new WebhookStore(dbPath);

startCaptureServer(port, (webhook) => {
  store.save(webhook);
  console.error(
    `${webhook.method} ${webhook.path} (${webhook.body.length} bytes)`,
  );
});
