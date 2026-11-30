import { createHmac, timingSafeEqual } from "node:crypto";
import type { CapturedWebhook } from "./types.js";

export type Provider = "stripe" | "twilio";

export interface SignatureCheck {
  provider: Provider;
  valid: boolean;
  reason: string;
  details?: Record<string, unknown>;
}

// Stripe's own libraries reject events signed more than 5 minutes before they arrive.
const STRIPE_TOLERANCE_SECONDS = 300;

// Constant-time comparison, so an attacker can't guess a signature byte by byte
// from how long the comparison takes.
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function detectProvider(webhook: CapturedWebhook): Provider | undefined {
  if (webhook.headers["stripe-signature"]) return "stripe";
  if (webhook.headers["x-twilio-signature"]) return "twilio";
  return undefined;
}

export function verifyStripe(
  webhook: CapturedWebhook,
  secret: string,
): SignatureCheck {
  const header = webhook.headers["stripe-signature"];
  if (!header) {
    return {
      provider: "stripe",
      valid: false,
      reason: "Missing stripe-signature header.",
    };
  }

  // Header format: t=<unix seconds>,v1=<hex signature>[,v1=<another>]
  let timestamp: number | undefined;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const [key, value] = part.split("=");
    if (key === "t") timestamp = Number(value);
    else if (key === "v1" && value) signatures.push(value);
  }
  if (
    timestamp === undefined ||
    Number.isNaN(timestamp) ||
    signatures.length === 0
  ) {
    return {
      provider: "stripe",
      valid: false,
      reason:
        "Malformed stripe-signature header: expected t=<timestamp>,v1=<signature>.",
    };
  }

  // Stripe signs "<timestamp>.<raw body>" with HMAC-SHA256.
  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${webhook.body}`)
    .digest("hex");
  // Measured at the moment we received it, so inspecting an old webhook later still works.
  const ageAtReceiptSeconds = Math.round(
    Date.parse(webhook.receivedAt) / 1000 - timestamp,
  );
  const details = { timestamp, ageAtReceiptSeconds };

  if (!signatures.some((signature) => safeEqual(signature, expected))) {
    return {
      provider: "stripe",
      valid: false,
      reason:
        "Signature does not match. Either the secret is wrong (each endpoint has its own whsec_ secret, and test and live mode differ), or the body was changed after Stripe signed it (for example parsed and re-serialized).",
      details,
    };
  }
  if (ageAtReceiptSeconds > STRIPE_TOLERANCE_SECONDS) {
    return {
      provider: "stripe",
      valid: false,
      reason: `Signature matches, but it was ${ageAtReceiptSeconds}s old when received. Stripe libraries reject anything older than ${STRIPE_TOLERANCE_SECONDS}s to block replay attacks.`,
      details,
    };
  }
  return {
    provider: "stripe",
    valid: true,
    reason: "Signature matches and the timestamp is fresh.",
    details,
  };
}

// Twilio signs the public URL it called, so behind a tunnel or proxy we rebuild it from forwarded headers.
function publicUrl(webhook: CapturedWebhook): string {
  const host =
    webhook.headers["x-forwarded-host"] ?? webhook.headers.host ?? "localhost";
  const proto = webhook.headers["x-forwarded-proto"] ?? "https";
  return `${proto}://${host}${webhook.path}`;
}

export function verifyTwilio(
  webhook: CapturedWebhook,
  authToken: string,
  url?: string,
): SignatureCheck {
  const signature = webhook.headers["x-twilio-signature"];
  if (!signature) {
    return {
      provider: "twilio",
      valid: false,
      reason: "Missing x-twilio-signature header.",
    };
  }
  if (
    !webhook.headers["content-type"]?.startsWith(
      "application/x-www-form-urlencoded",
    )
  ) {
    return {
      provider: "twilio",
      valid: false,
      reason: "Only form-encoded Twilio webhooks are supported.",
    };
  }

  // Twilio signs: full URL + every POST parameter name and value, sorted by name, with HMAC-SHA1.
  const urlUsed = url ?? publicUrl(webhook);
  const params = [...new URLSearchParams(webhook.body)].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const data = urlUsed + params.map(([name, value]) => name + value).join("");
  const expected = createHmac("sha1", authToken).update(data).digest("base64");

  if (!safeEqual(signature, expected)) {
    return {
      provider: "twilio",
      valid: false,
      reason:
        "Signature does not match. Most often the URL differs from the one Twilio called (http vs https, host, path, query string, or a tunnel/proxy in between); pass the exact URL configured in Twilio. Otherwise the auth token is wrong.",
      details: { urlUsed },
    };
  }
  return {
    provider: "twilio",
    valid: true,
    reason: "Signature matches.",
    details: { urlUsed },
  };
}
