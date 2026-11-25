// A single HTTP request  captured  by  the webhook inspector
export interface CapturedWebhook {
    id: string;
    receivedAt: string; // ISO 8601
    method: string;
    path: string;
    headers: Record<string, string>;
    // Row body exactly as received. Signature checks need the original bytes,
    // so we  never parse and re-seriailze it.
    body: string;
}
