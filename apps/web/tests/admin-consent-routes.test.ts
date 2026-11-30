import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let dir: string;
const TOKEN = "tok-consent-123456789";
const auth = { authorization: `Bearer ${TOKEN}` };
const origin = { origin: "https://perpustakaanhati.biz" };

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "ph-consent-route-"));
  process.env.DATA_DIR = dir;
  process.env.ADMIN_TOKEN = TOKEN;
  process.env.SITE_URL = "https://perpustakaanhati.biz";
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("GET /api/consent", () => {
  it("rejects without admin auth", async () => {
    const { GET } = await import("@/app/api/consent/route");
    const res = GET(new Request("http://x/api/consent"));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain("Basic");
  });

  it("lists every record with the token", async () => {
    const { GET } = await import("@/app/api/consent/route");
    const res = GET(new Request("http://x/api/consent", { headers: auth }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { records: Array<{ status: string }> };
    expect(body.records).toHaveLength(8);
    expect(body.records.every((r) => r.status === "approved")).toBe(true);
  });
});

describe("POST /api/consent", () => {
  it("rejects without admin auth", async () => {
    const { POST } = await import("@/app/api/consent/route");
    const res = await POST(new Request("http://x/api/consent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ quote: "x", writer: "@y" }),
    }));
    expect(res.status).toBe(401);
  });

  it("rejects a cross-site write even with the token", async () => {
    const { POST } = await import("@/app/api/consent/route");
    const res = await POST(new Request("http://x/api/consent", {
      method: "POST",
      headers: { ...auth, ...origin, origin: "https://evil.example", "content-type": "application/json" },
      body: JSON.stringify({ quote: "x", writer: "@y" }),
    }));
    expect(res.status).toBe(403);
  });

  it("shortlists a new candidate", async () => {
    const { POST } = await import("@/app/api/consent/route");
    const res = await POST(new Request("http://x/api/consent", {
      method: "POST",
      headers: { ...auth, ...origin, "content-type": "application/json" },
      body: JSON.stringify({
        quote: "buku ni ubah cara saya lihat rumah tangga",
        writer: "@pembaca_baru",
        source_url: "https://www.threads.com/@pembaca_baru/post/z",
      }),
    }));
    expect(res.status).toBe(201);
    const body = (await res.json()) as { record: { id: string; status: string } };
    expect(body.record.status).toBe("shortlisted");
  });

  it("answers a browser form post with a redirect, not JSON", async () => {
    const { POST } = await import("@/app/api/consent/route");
    const form = new URLSearchParams({ quote: "petikan borang", writer: "@borang" });
    const res = await POST(new Request("http://x/api/consent", {
      method: "POST",
      headers: { ...auth, ...origin, "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    }));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/admin/consent?disimpan=1");
  });

  it("requires quote and writer", async () => {
    const { POST } = await import("@/app/api/consent/route");
    const res = await POST(new Request("http://x/api/consent", {
      method: "POST",
      headers: { ...auth, ...origin, "content-type": "application/json" },
      body: JSON.stringify({ quote: "sahaja" }),
    }));
    expect(res.status).toBe(400);
  });
});

describe("PATCH /api/consent/[id]", () => {
  const newCandidate = async () => {
    const { POST } = await import("@/app/api/consent/route");
    const res = await POST(new Request("http://x/api/consent", {
      method: "POST",
      headers: { ...auth, ...origin, "content-type": "application/json" },
      body: JSON.stringify({ quote: `calon-${Math.random()}`, writer: "@calon" }),
    }));
    return ((await res.json()) as { record: { id: string } }).record.id;
  };

  it("rejects without admin auth", async () => {
    const { PATCH } = await import("@/app/api/consent/[id]/route");
    const res = await PATCH(new Request("http://x/api/consent/id", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "approved" }),
    }), ctx("any"));
    expect(res.status).toBe(401);
  });

  it("approves with attribution and stamps decided_at", async () => {
    const { PATCH } = await import("@/app/api/consent/[id]/route");
    const id = await newCandidate();
    const res = await PATCH(new Request(`http://x/api/consent/${id}`, {
      method: "PATCH",
      headers: { ...auth, ...origin, "content-type": "application/json" },
      body: JSON.stringify({ status: "approved", attribution_text: "@calon di Threads" }),
    }), ctx(id));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { record: { status: string; attribution_text: string; decided_at: string | null } };
    expect(body.record.status).toBe("approved");
    expect(body.record.attribution_text).toBe("@calon di Threads");
    expect(body.record.decided_at).toBeTruthy();
  });

  it("refuses approval without attribution", async () => {
    const { PATCH } = await import("@/app/api/consent/[id]/route");
    const id = await newCandidate();
    const res = await PATCH(new Request(`http://x/api/consent/${id}`, {
      method: "PATCH",
      headers: { ...auth, ...origin, "content-type": "application/json" },
      body: JSON.stringify({ status: "approved" }),
    }), ctx(id));
    expect(res.status).toBe(422);
  });

  it("404s an unknown record", async () => {
    const { PATCH } = await import("@/app/api/consent/[id]/route");
    const res = await PATCH(new Request("http://x/api/consent/missing", {
      method: "PATCH",
      headers: { ...auth, ...origin, "content-type": "application/json" },
      body: JSON.stringify({ status: "declined" }),
    }), ctx("missing"));
    expect(res.status).toBe(404);
  });

  it("rejects an invalid status", async () => {
    const { PATCH } = await import("@/app/api/consent/[id]/route");
    const res = await PATCH(new Request("http://x/api/consent/any", {
      method: "PATCH",
      headers: { ...auth, ...origin, "content-type": "application/json" },
      body: JSON.stringify({ status: "published-forever" }),
    }), ctx("any"));
    expect(res.status).toBe(400);
  });

  it("withdrawal removes an approved quote from the publication list", async () => {
    const { PATCH } = await import("@/app/api/consent/[id]/route");
    const { getConsentStore } = await import("@/src/server/instance");
    const target = getConsentStore().approved()[0];
    const res = await PATCH(new Request(`http://x/api/consent/${target.id}`, {
      method: "PATCH",
      headers: { ...auth, ...origin, "content-type": "application/json" },
      body: JSON.stringify({ status: "withdrawn" }),
    }), ctx(target.id));
    expect(res.status).toBe(200);
    expect(getConsentStore().approved().some((r) => r.id === target.id)).toBe(false);
    expect(getConsentStore().get(target.id)?.status).toBe("withdrawn");
  });
});

describe("POST /api/consent/[id] (form buttons)", () => {
  it("redirects back to the queue and records the decision", async () => {
    const { POST: create } = await import("@/app/api/consent/route");
    const created = await create(new Request("http://x/api/consent", {
      method: "POST",
      headers: { ...auth, ...origin, "content-type": "application/json" },
      body: JSON.stringify({ quote: "borang peralihan", writer: "@borang2" }),
    }));
    const id = ((await created.json()) as { record: { id: string } }).record.id;

    const { POST, PATCH } = await import("@/app/api/consent/[id]/route");
    const form = new URLSearchParams({ status: "approved", attribution_text: "@borang2 di Threads" });
    const res = await POST(new Request(`http://x/api/consent/${id}`, {
      method: "POST",
      headers: { ...auth, ...origin, "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    }), ctx(id));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/admin/consent?disimpan=1");

    const check = await PATCH(new Request(`http://x/api/consent/${id}`, {
      method: "PATCH",
      headers: { ...auth, ...origin, "content-type": "application/json" },
      body: JSON.stringify({}),
    }), ctx(id));
    const body = (await check.json()) as { record: { status: string } };
    expect(body.record.status).toBe("approved");
  });

  it("answers a failed transition with the failure redirect", async () => {
    const { POST: create } = await import("@/app/api/consent/route");
    const created = await create(new Request("http://x/api/consent", {
      method: "POST",
      headers: { ...auth, ...origin, "content-type": "application/json" },
      body: JSON.stringify({ quote: "gagal peralihan", writer: "@borang3" }),
    }));
    const id = ((await created.json()) as { record: { id: string } }).record.id;

    const { POST } = await import("@/app/api/consent/[id]/route");
    const form = new URLSearchParams({ status: "approved" }); // no attribution
    const res = await POST(new Request(`http://x/api/consent/${id}`, {
      method: "POST",
      headers: { ...auth, ...origin, "content-type": "application/x-www-form-urlencoded" },
      body: form.toString(),
    }), ctx(id));
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/admin/consent?gagal=1");
  });
});