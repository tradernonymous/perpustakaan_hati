import { isAdminRequest } from "@/src/server/auth";
import { getConsentStore } from "@/src/server/instance";
import type { ConsentStatus } from "@/src/server/consent-store";
import { siteUrl } from "@/src/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUSES: readonly string[] = ["shortlisted", "contacted", "approved", "declined", "withdrawn"];
const AUTH = { "WWW-Authenticate": 'Basic realm="Perpustakaan Hati admin", charset="UTF-8"', "Cache-Control": "no-store" };
const JSON_HEADERS = { "Cache-Control": "no-store", "Content-Type": "application/json; charset=utf-8" };

function guard(req: Request): Response | null {
  // Same credential as /admin: signed session cookie or ADMIN_TOKEN.
  if (!isAdminRequest(req, process.env.ADMIN_TOKEN)) {
    return new Response("Unauthorized", { status: 401, headers: AUTH });
  }
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(siteUrl()).origin) return new Response(null, { status: 403 });
  return null;
}

type Patch = {
  status?: unknown;
  attribution_text?: unknown;
  writer_contact?: unknown;
  notes?: unknown;
};

function apply(id: string, patch: Patch): Response | null {
  const store = getConsentStore();
  if (patch.status !== undefined && (typeof patch.status !== "string" || !STATUSES.includes(patch.status))) {
    return new Response(JSON.stringify({ error: "status tidak sah" }), { status: 400, headers: JSON_HEADERS });
  }
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : undefined);
  const updated = store.update(id, {
    status: patch.status as ConsentStatus | undefined,
    attribution_text: str(patch.attribution_text),
    writer_contact: str(patch.writer_contact),
    notes: str(patch.notes),
  });
  if (!updated) {
    // Missing record, or an approval attempt without an attribution line.
    const exists = store.get(id) !== null;
    return new Response(
      JSON.stringify({ error: exists ? "Kelulusan memerlukan teks atribusi" : "Rekod tidak dijumpai" }),
      { status: exists ? 422 : 404, headers: JSON_HEADERS },
    );
  }
  return null;
}

/** PATCH /api/consent/[id]: JSON transition — contacted, approve (with attribution), decline, withdraw. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = guard(req);
  if (denied) return denied;
  const { id } = await ctx.params;
  let body: Patch;
  try {
    body = (await req.json()) as Patch;
  } catch {
    return new Response("Bad JSON", { status: 400, headers: JSON_HEADERS });
  }
  const failed = apply(id, body);
  if (failed) return failed;
  return Response.json({ record: getConsentStore().get(id) }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * POST /api/consent/[id]: the admin page's form buttons (Sudah dihubungi,
 * Lulus & terbit, Tolak, Tarik balik, Buka semula). Redirects back to the
 * queue so the page never shows JSON.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = guard(req);
  if (denied) return denied;
  const { id } = await ctx.params;
  const form = await req.formData();
  const pick = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
  };
  const status = pick("status");
  const failed = apply(id, {
    status,
    attribution_text: pick("attribution_text"),
    writer_contact: pick("writer_contact"),
    notes: pick("notes"),
  });
  const to = `/admin/consent?${failed ? "gagal=1" : "disimpan=1"}`;
  return new Response(null, { status: 303, headers: { Location: to, "Cache-Control": "no-store" } });
}