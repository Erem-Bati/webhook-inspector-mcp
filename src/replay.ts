import type { CapturedWebhook } from "./types.js";

// Headers that describe the original connection, not the webhook; fetch sets its own.
const SKIP_HEADERS = new Set([
  "host",
  "content-length",
  "connection",
  "transfer-encoding",
  "keep-alive",
]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_CHARS = 2000;

export interface ReplayResult {
  status: number;
  durationMs: number;
  responseBody: string;
  truncated: boolean;
}

// Replay only to this machine: an AI agent must not be able to send requests anywhere it likes (SSRF).
export function isLocalUrl(url: URL): boolean {
  return (
    (url.protocol === "http:" || url.protocol === "https:") &&
    LOCAL_HOSTS.has(url.hostname)
  );
}

export async function replayWebhook(
  webhook: CapturedWebhook,
  targetUrl: URL,
): Promise<ReplayResult> {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(webhook.headers)) {
    if (!SKIP_HEADERS.has(name)) headers[name] = value;
  }

  const started = performance.now();
  const response = await fetch(targetUrl, {
    method: webhook.method,
    headers,
    body:
      webhook.method === "GET" || webhook.method === "HEAD"
        ? undefined
        : webhook.body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  return {
    status: response.status,
    durationMs: Math.round(performance.now() - started),
    responseBody: text.slice(0, MAX_RESPONSE_CHARS),
    truncated: text.length > MAX_RESPONSE_CHARS,
  };
}
