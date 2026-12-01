import type { CapturedWebhook } from "../src/types.js";

export function makeWebhook(
  overrides: Partial<CapturedWebhook> = {},
): CapturedWebhook {
  return {
    id: "wh_1",
    receivedAt: "2026-01-01T00:00:00.000Z",
    method: "POST",
    path: "/stripe",
    headers: {},
    body: "",
    ...overrides,
  };
}
