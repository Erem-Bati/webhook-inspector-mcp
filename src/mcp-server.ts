import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { isLocalUrl, replayWebhook } from "./replay.js";
import { detectProvider, verifyStripe, verifyTwilio } from "./signatures.js";
import type { WebhookStore } from "./store.js";

export interface Secrets {
  stripeWebhookSecret?: string | undefined;
  twilioAuthToken?: string | undefined;
}

// Tool results are text the model reads; pretty-printed JSON is easy for it to parse.
function json(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

export function createMcpServer(
  store: WebhookStore,
  secrets: Secrets,
): McpServer {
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

  server.registerTool(
    "verify_signature",
    {
      title: "Verify signature",
      description:
        "Check whether a captured webhook's signature is valid (Stripe or Twilio, detected from headers) and explain why if it isn't. Secrets come from the server's environment (STRIPE_WEBHOOK_SECRET, TWILIO_AUTH_TOKEN), never from arguments.",
      inputSchema: {
        id: z.string().describe("Webhook id from list_webhooks"),
        url: z
          .string()
          .url()
          .optional()
          .describe(
            "Twilio only: the exact public URL configured in Twilio, if it differs from the one rebuilt from headers",
          ),
      },
    },
    async ({ id, url }) => {
      const webhook = store.get(id);
      if (!webhook) {
        return {
          ...json({ error: `No webhook with id ${id}` }),
          isError: true,
        };
      }

      const provider = detectProvider(webhook);
      if (provider === "stripe") {
        if (!secrets.stripeWebhookSecret) {
          return {
            ...json({
              error: "STRIPE_WEBHOOK_SECRET is not set for this MCP server.",
            }),
            isError: true,
          };
        }
        return json(verifyStripe(webhook, secrets.stripeWebhookSecret));
      }
      if (provider === "twilio") {
        if (!secrets.twilioAuthToken) {
          return {
            ...json({
              error: "TWILIO_AUTH_TOKEN is not set for this MCP server.",
            }),
            isError: true,
          };
        }
        return json(verifyTwilio(webhook, secrets.twilioAuthToken, url));
      }
      return {
        ...json({
          error:
            "No stripe-signature or x-twilio-signature header; can't tell which provider sent this.",
        }),
        isError: true,
      };
    },
  );

  server.registerTool(
    "replay_webhook",
    {
      title: "Replay webhook",
      description:
        "Send a captured webhook again, with its original method, headers and raw body, to a local URL (for example your app's webhook endpoint after a fix). Returns the response status and body. Only localhost targets are allowed. Original signature headers are kept, so apps that enforce a timestamp tolerance (Stripe: 5 minutes) may reject old webhooks.",
      inputSchema: {
        id: z.string().describe("Webhook id from list_webhooks"),
        targetUrl: z
          .string()
          .url()
          .describe(
            "Local URL to send it to, e.g. http://localhost:3000/webhooks/stripe",
          ),
      },
    },
    async ({ id, targetUrl }) => {
      const webhook = store.get(id);
      if (!webhook) {
        return {
          ...json({ error: `No webhook with id ${id}` }),
          isError: true,
        };
      }

      const url = new URL(targetUrl);
      if (!isLocalUrl(url)) {
        return {
          ...json({
            error:
              "Only localhost targets are allowed (http://localhost, 127.0.0.1 or [::1]).",
          }),
          isError: true,
        };
      }

      try {
        return json(await replayWebhook(webhook, url));
      } catch (error) {
        // fetch hides the real reason (e.g. ECONNREFUSED) in error.cause.
        const cause =
          error instanceof Error && error.cause instanceof Error
            ? error.cause.message
            : String(error);
        return {
          ...json({
            error: `Request to ${url.href} failed: ${cause}. Is your app running on that port?`,
          }),
          isError: true,
        };
      }
    },
  );

  return server;
}
