import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import type { CapturedWebhook } from "./types.js";

type Row = Record<string, unknown>;

function toWebhook(row: Row): CapturedWebhook {
  return {
    id: String(row.id),
    receivedAt: String(row.received_at),
    method: String(row.method),
    path: String(row.path),
    headers: JSON.parse(String(row.headers)) as Record<string, string>,
    body: String(row.body),
  };
}

export class WebhookStore {
  private readonly db: DatabaseSync;
  private readonly insertStmt: StatementSync;
  private readonly listStmt: StatementSync;
  private readonly getStmt: StatementSync;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") mkdirSync(dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
	  CREATE TABLE IF NOT EXISTS webhooks (
		id          TEXT PRIMARY KEY,
		received_at TEXT NOT NULL,
		method      TEXT NOT NULL,
		path        TEXT NOT NULL,
		headers     TEXT NOT NULL, -- JSON object
		body        TEXT NOT NULL  -- raw body, never re-serialized
	  );
	  CREATE INDEX IF NOT EXISTS idx_webhooks_received_at ON webhooks (received_at);
	`);
    this.insertStmt = this.db.prepare(
      "INSERT INTO webhooks (id, received_at, method, path, headers, body) VALUES (?, ?, ?, ?, ?, ?)",
    );
    this.listStmt = this.db.prepare(
      "SELECT * FROM webhooks ORDER BY received_at DESC LIMIT ?",
    );
    this.getStmt = this.db.prepare("SELECT * FROM webhooks WHERE id = ?");
  }

  save(webhook: CapturedWebhook): void {
    this.insertStmt.run(
      webhook.id,
      webhook.receivedAt,
      webhook.method,
      webhook.path,
      JSON.stringify(webhook.headers),
      webhook.body,
    );
  }

  // Newest first.
  list(limit = 20): CapturedWebhook[] {
    return this.listStmt.all(limit).map((row) => toWebhook(row as Row));
  }

  get(id: string): CapturedWebhook | undefined {
    const row = this.getStmt.get(id);
    return row ? toWebhook(row as Row) : undefined;
  }

  close(): void {
    this.db.close();
  }
}
