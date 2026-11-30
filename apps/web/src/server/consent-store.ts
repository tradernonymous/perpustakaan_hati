import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { TESTIMONIALS } from "../content";

/** Lifecycle of a testimonial in the private consent queue. Only "approved" is ever published. */
export type ConsentStatus = "shortlisted" | "contacted" | "approved" | "declined" | "withdrawn";

export type ConsentRecord = {
  id: string;
  quote: string;
  /** The writer's Threads handle or name — who we ask for permission. */
  writer: string;
  /** How to reach them: Threads handle, DM thread, e-mail… */
  writer_contact: string;
  source_url: string;
  status: ConsentStatus;
  /** Exact approved attribution line; required before status can become "approved". */
  attribution_text: string | null;
  requested_at: string;
  decided_at: string | null;
  notes: string | null;
};

export type NewConsent = {
  quote: string;
  writer: string;
  writer_contact?: string;
  source_url?: string;
  notes?: string;
};

export type ConsentUpdate = {
  status?: ConsentStatus;
  attribution_text?: string;
  writer_contact?: string;
  notes?: string;
};

export type ConsentStore = {
  list(): ConsentRecord[];
  get(id: string): ConsentRecord | null;
  /** Shortlist a new candidate. Idempotent on quote + source_url, a double submit does not duplicate the queue. */
  add(input: NewConsent): { created: boolean; record: ConsentRecord };
  /** Transition a record. Approval requires an attribution; a status change stamps decided_at. */
  update(id: string, patch: ConsentUpdate): ConsentRecord | null;
  /** Everything allowed on the homepage: approved rows only, in queue order. */
  approved(): ConsentRecord[];
  close(): void;
};

type Row = {
  id: string; quote: string; writer: string; writer_contact: string; source_url: string;
  status: string; attribution_text: string | null; requested_at: string; decided_at: string | null; notes: string | null;
};

const STATUSES: readonly string[] = ["shortlisted", "contacted", "approved", "declined", "withdrawn"];
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

const toRecord = (r: Row): ConsentRecord => ({
  id: r.id, quote: r.quote, writer: r.writer, writer_contact: r.writer_contact, source_url: r.source_url,
  status: r.status as ConsentStatus, attribution_text: r.attribution_text,
  requested_at: r.requested_at, decided_at: r.decided_at, notes: r.notes,
});

/**
 * Private consent queue for Suara Pembaca. First open adopts the eight
 * already-published Threads excerpts as approved with their existing
 * attribution, so production behaviour is unchanged by the deploy that
 * introduces this table. Homepage publication reads approved() only —
 * never any other status.
 */
export function openConsentStore(file: string): ConsentStore {
  if (file !== ":memory:") mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.exec(`CREATE TABLE IF NOT EXISTS testimonial_consents (
    id TEXT PRIMARY KEY,
    quote TEXT NOT NULL,
    writer TEXT NOT NULL,
    writer_contact TEXT NOT NULL DEFAULT '',
    source_url TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'shortlisted',
    attribution_text TEXT,
    requested_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    decided_at TEXT,
    notes TEXT
  );
  CREATE INDEX IF NOT EXISTS consent_status ON testimonial_consents (status);`);

  // Adopt the published excerpts exactly once, on an empty queue. A database
  // that already has rows (including one where a seed was later withdrawn) is
  // left untouched, so a rebuilt volume never resurrects a withdrawn quote.
  // BEGIN IMMEDIATE keeps two processes opening the same file from seeding
  // twice.
  const adopt = db.prepare(
    `INSERT INTO testimonial_consents (id, quote, writer, writer_contact, source_url, status, attribution_text, decided_at)
     VALUES (?,?,?,?,?, 'approved', ?, ${NOW})`,
  );
  const seedIfEmpty = db.transaction(() => {
    const seeded = db.prepare("SELECT COUNT(*) AS n FROM testimonial_consents").get() as { n: number };
    if (seeded.n > 0) return;
    for (const item of TESTIMONIALS) {
      // attribution_text is the handle exactly as it renders today, so the
      // homepage looks unchanged on deploy.
      adopt.run(randomUUID(), item.quote, item.who, `Threads ${item.who}`, item.url, item.who);
    }
  });
  seedIfEmpty.immediate();

  const all = db.prepare("SELECT * FROM testimonial_consents ORDER BY requested_at, rowid");
  const approvedRows = db.prepare("SELECT * FROM testimonial_consents WHERE status = 'approved' ORDER BY requested_at, rowid");
  const byId = db.prepare("SELECT * FROM testimonial_consents WHERE id = ?");
  const insert = db.prepare(
    `INSERT INTO testimonial_consents (id, quote, writer, writer_contact, source_url, status, notes)
     VALUES (?,?,?,?,?, 'shortlisted', ?)`,
  );
  const dup = db.prepare(
    "SELECT id FROM testimonial_consents WHERE quote = ? AND (source_url = ? OR source_url = '') LIMIT 1",
  );
  // decide = 1 stamps decided_at; the COALESCEs leave untouched columns alone.
  const patchRow = db.prepare(`UPDATE testimonial_consents SET
    status = COALESCE(?, status),
    attribution_text = COALESCE(?, attribution_text),
    writer_contact = COALESCE(?, writer_contact),
    notes = COALESCE(?, notes),
    decided_at = CASE WHEN ? = 1 THEN ${NOW} ELSE decided_at END
  WHERE id = ?`);

  const get = (id: string) => {
    const r = byId.get(id) as Row | undefined;
    return r ? toRecord(r) : null;
  };

  return {
    list: () => (all.all() as Row[]).map(toRecord),
    get,
    add(input) {
      const existing = dup.get(input.quote.trim(), (input.source_url ?? "").trim()) as { id: string } | undefined;
      if (existing) return { created: false, record: get(existing.id)! };
      const id = randomUUID();
      insert.run(
        id,
        input.quote.trim(),
        input.writer.trim(),
        (input.writer_contact ?? input.writer).trim(),
        (input.source_url ?? "").trim(),
        input.notes?.trim() || null,
      );
      return { created: true, record: get(id)! };
    },
    update(id, patch) {
      const current = get(id);
      if (!current) return null;
      if (patch.status && !STATUSES.includes(patch.status)) return null;
      const status = patch.status ?? current.status;
      // Permission for the exact quote and attribution is recorded before it
      // can ever go live.
      if (status === "approved" && !(patch.attribution_text ?? current.attribution_text)?.trim()) return null;
      const statusChanged = patch.status !== undefined && patch.status !== current.status;
      patchRow.run(
        statusChanged ? status : null,
        patch.attribution_text?.trim() || null,
        patch.writer_contact?.trim() || null,
        patch.notes?.trim() || null,
        statusChanged ? 1 : 0,
        id,
      );
      return get(id);
    },
    approved: () => (approvedRows.all() as Row[]).map(toRecord),
    close: () => db.close(),
  };
}