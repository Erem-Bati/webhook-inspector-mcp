import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isLocalUrl, replayWebhook } from "../src/replay.js";
import { makeWebhook } from "./helpers.js";

describe("isLocalUrl", () => {
  it("allows only http(s) URLs on this machine", () => {
    expect(isLocalUrl(new URL("http://localhost:3000/hooks"))).toBe(true);
    expect(isLocalUrl(new URL("https://127.0.0.1/hooks"))).toBe(true);
    expect(isLocalUrl(new URL("http://[::1]:3000/"))).toBe(true);
    expect(isLocalUrl(new URL("https://example.com/hooks"))).toBe(false);
    expect(isLocalUrl(new URL("http://169.254.169.254/latest/meta-data"))).toBe(
      false,
    );
    expect(isLocalUrl(new URL("file:///etc/passwd"))).toBe(false);
  });
});

describe("replayWebhook", () => {
  // A tiny stand-in for the developer's app that records what it receives.
  let app: Server;
  let baseUrl: string;
  let received:
    | {
        method?: string | undefined;
        url?: string | undefined;
        headers: IncomingHttpHeaders;
        body: string;
      }
    | undefined;

  beforeAll(async () => {
    app = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        received = {
          method: req.method,
          url: req.url,
          headers: req.headers,
          body,
        };
        res.writeHead(202);
        res.end("processed");
      });
    });
    await new Promise<void>((resolve) => app.listen(0, resolve));
    baseUrl = `http://localhost:${(app.address() as AddressInfo).port}`;
  });

  afterAll(() => {
    app.close();
  });

  it("sends the original method, headers and raw body, and returns the response", async () => {
    const webhook = makeWebhook({
      headers: {
        host: "old-host:4400",
        "stripe-signature": "t=1,v1=abc",
        "content-type": "application/json",
      },
      body: '{ "amount": 4900 }',
    });

    const result = await replayWebhook(
      webhook,
      new URL(`${baseUrl}/webhooks/stripe`),
    );

    expect(result).toMatchObject({
      status: 202,
      responseBody: "processed",
      truncated: false,
    });
    expect(received?.method).toBe("POST");
    expect(received?.url).toBe("/webhooks/stripe");
    expect(received?.body).toBe('{ "amount": 4900 }');
    expect(received?.headers["stripe-signature"]).toBe("t=1,v1=abc");
    // The old Host header must not be forwarded.
    expect(received?.headers.host).not.toBe("old-host:4400");
  });
});
