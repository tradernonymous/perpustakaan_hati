import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { SubscribeValue } from "./validate";

export type SubscriberRow = { id: number; email: string | null; phone: string | null; source: string | null; created_at: string };

export type Store = {
  add(v: SubscribeValue & { source?: string | null }): { created: boolean };
  count(): number;
  list(): SubscriberRow[];
  close(): void;
};

export function openStore(file: string): Store {
  mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.exec(`CREATE TABLE IF NOT EXISTS subscribers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE,
    phone TEXT UNIQUE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`);
  // Databases made before acquisition attribution existed gain the column in place.
  const columns = db.pragma("table_info(subscribers)") as { name: string }[];
  if (!columns.some((c) => c.name === "source")) db.exec("ALTER TABLE subscribers ADD COLUMN source TEXT");

  const insert = db.prepare("INSERT INTO subscribers (email, phone, source) VALUES (?, ?, ?)");
  const all = db.prepare("SELECT id, email, phone, source, created_at FROM subscribers ORDER BY id DESC");
  const total = db.prepare("SELECT COUNT(*) AS n FROM subscribers");

  return {
    add({ email, phone, source }) {
      try {
        insert.run(email, phone, source ?? null);
        return { created: true };
      } catch (e) {
        if ((e as { code?: string }).code === "SQLITE_CONSTRAINT_UNIQUE") return { created: false };
        throw e;
      }
    },
    list: () => all.all() as SubscriberRow[],
    count: () => (total.get() as { n: number }).n,
    close: () => db.close(),
  };
}
