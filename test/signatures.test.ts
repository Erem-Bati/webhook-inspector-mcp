import { describe, expect, it } from "vitest";
import {
  detectProvider,
  verifyStripe,
  verifyTwilio,
} from "../src/signatures.js";
import { makeWebhook } from "./helpers.js";

// Reference signatures below were generated with the official stripe and twilio npm libraries,
// so these tests check our implementation against theirs, not against itself.

describe("verifyStripe", () => {
  const secret = "whsec_test_secret";
  const body =
    '{"id":"evt_1","type":"payment_intent.succeeded","data":{"object":{"amount":4900,"currency":"eur"}}}';
  const header =
    "t=1700000000,v1=a8b29d6ee621d69d9a45442c02cd8cfa3b59d6614d5c918b8b4d94878accf01c";
  // Received 2 seconds after Stripe signed it.
  const receivedAt = new Date((1700000000 + 2) * 1000).toISOString();
  const stripeWebhook = makeWebhook({
    receivedAt,
    headers: { "stripe-signature": header },
    body,
  });

  it("accepts a valid, fresh signature", () => {
    const result = verifyStripe(stripeWebhook, secret);
    expect(result.valid).toBe(true);
    expect(result.details).toEqual({
      timestamp: 1700000000,
      ageAtReceiptSeconds: 2,
    });
  });

  it("rejects the wrong secret", () => {
    expect(verifyStripe(stripeWebhook, "whsec_other").valid).toBe(false);
  });

  it("rejects a body changed after signing", () => {
    const tampered = { ...stripeWebhook, body: body.replace("4900", "99900") };
    const result = verifyStripe(tampered, secret);
    expect(result.valid).toBe(false);
    expect(result.reason).toContain("body was changed");
  });

  it("rejects a body that was parsed and re-serialized", () => {
    const reserialized = {
      ...stripeWebhook,
      body: JSON.stringify(JSON.parse(body), null, 2),
    };
    expect(verifyStripe(reserialized, secret).valid).toBe(false);
  });

  it("rejects a matching signature that was too old when received", () => {
    const late = {
      ...stripeWebhook,
      receivedAt: new Date((1700000000 + 600) * 1000).toISOString(),
    };
    const result = verifyStripe(late, secret);
    expect(result.valid).toBe(false);
    expect(result.reason).toContain("600s old");
  });

  it("explains a missing or malformed header", () => {
    expect(verifyStripe(makeWebhook({ body }), secret).reason).toContain(
      "Missing",
    );
    const malformed = makeWebhook({
      headers: { "stripe-signature": "nonsense" },
      body,
    });
    expect(verifyStripe(malformed, secret).reason).toContain("Malformed");
  });
});

describe("verifyTwilio", () => {
  const token = "twilio_test_token";
  const twilioWebhook = makeWebhook({
    path: "/twilio",
    headers: {
      host: "example.ngrok.app",
      "content-type": "application/x-www-form-urlencoded",
      "x-twilio-signature": "pRT03rn/g+QkGX4s0q86I95JvD8=",
    },
    body: "MessageSid=SM123&From=%2B905551112233&Body=Merhaba+d%C3%BCnya&SmsStatus=received",
  });

  it("accepts a valid signature, rebuilding the URL from the Host header", () => {
    const result = verifyTwilio(twilioWebhook, token);
    expect(result.valid).toBe(true);
    expect(result.details).toEqual({
      urlUsed: "https://example.ngrok.app/twilio",
    });
  });

  it("fails when the URL differs, and succeeds with the exact URL passed in", () => {
    expect(
      verifyTwilio(twilioWebhook, token, "http://example.ngrok.app/twilio")
        .valid,
    ).toBe(false);
    expect(
      verifyTwilio(twilioWebhook, token, "https://example.ngrok.app/twilio")
        .valid,
    ).toBe(true);
  });

  it("rejects the wrong auth token", () => {
    expect(verifyTwilio(twilioWebhook, "wrong").valid).toBe(false);
  });

  it("only supports form-encoded bodies", () => {
    const json = {
      ...twilioWebhook,
      headers: { ...twilioWebhook.headers, "content-type": "application/json" },
    };
    expect(verifyTwilio(json, token).reason).toContain("form-encoded");
  });
});

describe("detectProvider", () => {
  it("detects the provider from its signature header", () => {
    expect(
      detectProvider(makeWebhook({ headers: { "stripe-signature": "x" } })),
    ).toBe("stripe");
    expect(
      detectProvider(makeWebhook({ headers: { "x-twilio-signature": "x" } })),
    ).toBe("twilio");
    expect(detectProvider(makeWebhook())).toBeUndefined();
  });
});
