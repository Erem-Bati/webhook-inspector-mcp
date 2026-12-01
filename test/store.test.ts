import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebhookStore } from "../src/store.js";
import { makeWebhook } from "./helpers.js";

describe("WebhookStore", () => {
  let store: WebhookStore;

  beforeEach(() => {
    store = new WebhookStore(":memory:");
  });

  afterEach(() => {
    store.close();
  });

  it("saves a webhook and reads it back unchanged", () => {
    const webhook = makeWebhook({
      headers: { "stripe-signature": "t=1,v1=abc" },
      body: '{ "amount": 4900 }',
    });
    store.save(webhook);

    expect(store.get(webhook.id)).toEqual(webhook);
  });

  it("returns undefined for an unknown id", () => {
    expect(store.get("missing")).toBeUndefined();
  });

  it("lists newest first and respects the limit", () => {
    store.save(
      makeWebhook({ id: "old", receivedAt: "2026-01-01T00:00:00.000Z" }),
    );
    store.save(
      makeWebhook({ id: "new", receivedAt: "2026-01-02T00:00:00.000Z" }),
    );
    store.save(
      makeWebhook({ id: "mid", receivedAt: "2026-01-01T12:00:00.000Z" }),
    );

    expect(store.list().map((w) => w.id)).toEqual(["new", "mid", "old"]);
    expect(store.list(1).map((w) => w.id)).toEqual(["new"]);
  });
});
