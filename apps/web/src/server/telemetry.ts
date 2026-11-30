import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Env } from "../env";

/**
 * First-billable-use telemetry: a one-row-per-capability record of the first
 * time something that costs us money (or will, once paid infra scales) was
 * used in production, plus an alert channel to say so. The daily paid-usage
 * watch lives in research-admin; this is the per-feature first-event signal.
 *
 * Recording is idempotent — UNIQUE(kind, label) — so webhook retries and
 * replayed events never double-count. `notify` never throws: telemetry must
 * not be able to break the request that triggered it.
 */

export type UsageEvent = { id: number; kind: string; label: string; detail: string | null; occurred_at: string };

export type UsageWatch = {
  /** Returns first=true only the first time this (kind, label) pair is seen. */
  record(kind: string, label: string, detail?: string | null): { first: boolean; id: number };
  list(kind?: string): UsageEvent[];
  close(): void;
};

export function openUsageWatch(file: string): UsageWatch {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.exec(`CREATE TABLE IF NOT EXISTS usage_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    label TEXT NOT NULL,
    detail TEXT,
    occurred_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    UNIQUE(kind, label)
  )`);

  const insert = db.prepare("INSERT INTO usage_events (kind, label, detail) VALUES (?,?,?)");
  const all = db.prepare("SELECT id, kind, label, detail, occurred_at FROM usage_events ORDER BY id DESC");
  const byKind = db.prepare("SELECT id, kind, label, detail, occurred_at FROM usage_events WHERE kind = ? ORDER BY id DESC");

  return {
    record(kind, label, detail) {
      try {
        const { lastInsertRowid } = insert.run(kind, label, detail ?? null);
        return { first: true, id: Number(lastInsertRowid) };
      } catch (e) {
        if ((e as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE") {
          const row = db.prepare("SELECT id FROM usage_events WHERE kind = ? AND label = ?").get(kind, label) as { id: number } | undefined;
          return { first: false, id: row?.id ?? 0 };
        }
        throw e;
      }
    },
    list: (kind) => (kind ? byKind.all(kind) : all.all()) as UsageEvent[],
    close: () => db.close(),
  };
}

let watch: UsageWatch | null = null;

/** One shared usage handle per server process, on the same volume as the rest of the data. */
export function getUsageWatch(): UsageWatch {
  watch ??= openUsageWatch(path.join(process.env.DATA_DIR ?? "./data", "usage.db"));
  return watch;
}

export type NotifyResult = { sent: boolean; error?: string };

/** Telegram alert for a first-billable event. Needs TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID; off otherwise. */
export async function notifyUsage(event: { kind: string; label: string; detail?: string | null }, env: Env, fetchFn?: typeof fetch): Promise<NotifyResult> {
  const token = env.TELEGRAM_BOT_TOKEN;
  const chatId = env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) return { sent: false };
  const text = `🔔 First use — ${event.kind}: ${event.label}${event.detail ? `\n${event.detail}` : ""}`;
  try {
    const res = await (fetchFn ?? fetch)(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
    return res.ok ? { sent: true } : { sent: false, error: `telegram ${res.status}` };
  } catch (e) {
    return { sent: false, error: e instanceof Error ? e.message : "notify failed" };
  }
}

/**
 * Record a capability's first use and alert when it really is the first.
 * Never throws — callers fire it from request paths that must not fail.
 */
export async function recordFirst(
  kind: string,
  label: string,
  detail: string | null | undefined,
  env: Env,
  deps: { watch?: UsageWatch; fetchFn?: typeof fetch } = {},
): Promise<{ first: boolean }> {
  try {
    const w = deps.watch ?? getUsageWatch();
    const r = w.record(kind, label, detail);
    if (r.first) await notifyUsage({ kind, label, detail }, env, deps.fetchFn);
    return { first: r.first };
  } catch {
    return { first: false };
  }
}