import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createMcpServer } from "../src/mcp-server.js";
import { WebhookStore } from "../src/store.js";
import { makeWebhook } from "./helpers.js";

// End-to-end through the real MCP protocol, the way an AI client talks to the server.
describe("MCP server", () => {
  let store: WebhookStore;
  let client: Client;

  beforeEach(async () => {
    store = new WebhookStore(":memory:");
    const server = createMcpServer(store, {
      stripeWebhookSecret: "whsec_test_secret",
    });
    const [clientTransport, serverTransport] =
      InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = new Client({ name: "test-client", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
    store.close();
  });

  function textOf(result: Awaited<ReturnType<Client["callTool"]>>): unknown {
    const content = result.content as { type: string; text: string }[];
    return JSON.parse(content[0]!.text);
  }

  it("exposes the four tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "get_webhook",
      "list_webhooks",
      "replay_webhook",
      "verify_signature",
    ]);
  });

  it("list_webhooks returns summaries without bodies", async () => {
    store.save(makeWebhook({ id: "a", body: "hello" }));
    const result = await client.callTool({
      name: "list_webhooks",
      arguments: {},
    });
    expect(textOf(result)).toEqual([
      {
        id: "a",
        receivedAt: "2026-01-01T00:00:00.000Z",
        method: "POST",
        path: "/stripe",
        bodyBytes: 5,
      },
    ]);
  });

  it("get_webhook reports an unknown id as a tool error", async () => {
    const result = await client.callTool({
      name: "get_webhook",
      arguments: { id: "nope" },
    });
    expect(result.isError).toBe(true);
  });

  it("verify_signature says which secret is missing", async () => {
    store.save(
      makeWebhook({ id: "tw", headers: { "x-twilio-signature": "x" } }),
    );
    const result = await client.callTool({
      name: "verify_signature",
      arguments: { id: "tw" },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toEqual({
      error: "TWILIO_AUTH_TOKEN is not set for this MCP server.",
    });
  });

  it("replay_webhook refuses non-local targets", async () => {
    store.save(makeWebhook({ id: "a" }));
    const result = await client.callTool({
      name: "replay_webhook",
      arguments: { id: "a", targetUrl: "https://example.com/hook" },
    });
    expect(result.isError).toBe(true);
  });
});
