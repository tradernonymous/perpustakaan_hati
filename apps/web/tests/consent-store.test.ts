import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openConsentStore, type ConsentStore } from "@/src/server/consent-store";
import { TESTIMONIALS } from "@/src/content";

let dir: string;
let store: ConsentStore;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "ph-consent-"));
  store = openConsentStore(path.join(dir, "testimonial-consents.db"));
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("seeding", () => {
  it("adopts the eight published excerpts as approved on first open", () => {
    const rows = store.list();
    expect(rows).toHaveLength(8);
    for (const row of rows) {
      expect(row.status).toBe("approved");
      expect(row.attribution_text).toBeTruthy();
      expect(row.decided_at).toBeTruthy();
      expect(row.requested_at).toBeTruthy();
    }
    expect(new Set(rows.map((r) => r.source_url)).size).toBe(8);
    for (const seed of TESTIMONIALS) {
      expect(rows.some((r) => r.quote === seed.quote && r.writer === seed.who)).toBe(true);
    }
  });

  it("is idempotent: reopening does not duplicate or resurrect", () => {
    store.close();
    store = openConsentStore(path.join(dir, "testimonial-consents.db"));
    expect(store.list()).toHaveLength(8);
  });

  it("seeds only into an empty queue — a rebuilt re-open leaves statuses alone", () => {
    const target = store.list()[0];
    store.update(target.id, { status: "withdrawn" });
    store.close();
    store = openConsentStore(path.join(dir, "testimonial-consents.db"));
    expect(store.get(target.id)?.status).toBe("withdrawn");
    expect(store.list()).toHaveLength(8);
  });
});

describe("publication gate", () => {
  it("approved() returns only approved rows", () => {
    expect(store.approved()).toHaveLength(8);
    const target = store.list()[2];
    store.update(target.id, { status: "withdrawn" });
    const approved = store.approved();
    expect(approved).toHaveLength(7);
    expect(approved.some((r) => r.id === target.id)).toBe(false);
    expect(approved.every((r) => r.status === "approved")).toBe(true);
  });

  it("a withdrawn quote leaves the publication list immediately", () => {
    const target = store.list()[0];
    const gone = store.update(target.id, { status: "withdrawn" });
    expect(gone?.status).toBe("withdrawn");
    expect(gone?.decided_at).toBeTruthy();
    expect(store.approved().some((r) => r.quote === target.quote)).toBe(false);
  });

  it("declined and shortlisted rows are never in the publication list", () => {
    const { record } = store.add({ quote: "bukan asli", writer: "@newbie", source_url: "https://t.co/x" });
    expect(record.status).toBe("shortlisted");
    store.update(record.id, { status: "declined" });
    expect(store.approved().some((r) => r.id === record.id)).toBe(false);
  });
});

describe("approve flow", () => {
  it("records attribution and decided_at", () => {
    const { record } = store.add({ quote: "buku ni bantu saya", writer: "@reader1", writer_contact: "@reader1" });
    expect(record.decided_at).toBeNull();
    const approved = store.update(record.id, {
      status: "approved",
      attribution_text: "@reader1 di Threads",
      notes: "setuju melalui DM",
    });
    expect(approved?.status).toBe("approved");
    expect(approved?.attribution_text).toBe("@reader1 di Threads");
    expect(approved?.decided_at).toBeTruthy();
    expect(approved?.notes).toBe("setuju melalui DM");
  });

  it("refuses approval without an attribution line", () => {
    const { record } = store.add({ quote: "tiada atribusi", writer: "@x" });
    expect(store.update(record.id, { status: "approved" })).toBeNull();
    expect(store.get(record.id)?.status).toBe("shortlisted");
    expect(store.approved().some((r) => r.id === record.id)).toBe(false);
  });

  it("approves using an attribution recorded earlier", () => {
    const { record } = store.add({ quote: "tarikh dulu", writer: "@y" });
    store.update(record.id, { attribution_text: "@y di Threads" });
    const approved = store.update(record.id, { status: "approved" });
    expect(approved?.status).toBe("approved");
    expect(approved?.decided_at).toBeTruthy();
  });
});

describe("add / list", () => {
  it("shortlists a new candidate as shortlisted", () => {
    const { created, record } = store.add({
      quote: "terima kasih perkongsian",
      writer: "@baru",
      source_url: "https://www.threads.com/@baru/post/abc",
      notes: "ditemui di ulasan",
    });
    expect(created).toBe(true);
    expect(record.status).toBe("shortlisted");
    expect(record.writer_contact).toBe("@baru");
    expect(store.list()).toHaveLength(9);
  });

  it("does not duplicate the same quote twice", () => {
    store.add({ quote: "sama", writer: "@a", source_url: "https://t.co/1" });
    const again = store.add({ quote: "sama", writer: "@a", source_url: "https://t.co/1" });
    expect(again.created).toBe(false);
    expect(store.list()).toHaveLength(9);
  });

  it("update returns null for an unknown id", () => {
    expect(store.update("nope", { status: "declined" })).toBeNull();
    expect(store.get("nope")).toBeNull();
  });

  it("open in-memory works for tests", () => {
    const mem = openConsentStore(":memory:");
    expect(mem.list()).toHaveLength(8);
    mem.close();
  });
});