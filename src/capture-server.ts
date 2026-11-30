import { createServer, type IncomingMessage, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import type { CapturedWebhook } from "./types.js";

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB

class BodyTooLargeError extends Error {}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      // Keep reading past the limit (so we can still reply), but stop storing.
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on("end", () => {
      if (size > MAX_BODY_BYTES) reject(new BodyTooLargeError());
      else resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", reject);
  });
}

// Node gives repeated headers as arrays; flatten them so every value is a string.
function flattenHeaders(req: IncomingMessage): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    headers[name] = Array.isArray(value) ? value.join(", ") : value;
  }
  return headers;
}

export function startCaptureServer(
  port: number,
  onWebhook: (webhook: CapturedWebhook) => void,
): Server {
  const server = createServer(async (req, res) => {
    try {
      const webhook: CapturedWebhook = {
        id: randomUUID(),
        receivedAt: new Date().toISOString(),
        method: req.method ?? "GET",
        path: req.url ?? "/",
        headers: flattenHeaders(req),
        body: await readBody(req),
      };
      onWebhook(webhook);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ received: true, id: webhook.id }));
    } catch (error) {
      const status = error instanceof BodyTooLargeError ? 413 : 400;
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ received: false }));
    }
  });

  server.on("error", (error: NodeJS.ErrnoException) => {
    // Another instance (e.g. a second AI client) already owns the port. Keep running:
    // the MCP tools still work, because they read from the shared database.
    if (error.code === "EADDRINUSE") {
      console.error(`Port ${port} is in use; not capturing in this process.`);
      return;
    }
    throw error;
  });

  server.listen(port, () => {
    // stderr, not stdout: in MCP stdio mode, stdout is reserved for protocol messages.
    console.error(`Capturing webhooks on http://localhost:${port}`);
  });
  return server;
}
