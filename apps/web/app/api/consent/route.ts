import { isAdminRequest } from "@/src/server/auth";
import { getConsentStore } from "@/src/server/instance";
import { siteUrl } from "@/src/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AUTH = { "WWW-Authenticate": 'Basic realm="Perpustakaan Hati admin", charset="UTF-8"', "Cache-Control": "no-store" };

/**
 * The consent queue API behind /admin/consent. Every method needs the admin
 * credential and (for writes) a same-site origin, so no other site can drive
 * a transition. Approval only records the consent; publication follows the
 * status automatically.
 */
function guard(req: Request): Response | null {
  // isAdminRequest = signed Facebook session OR ADMIN_TOKEN (Basic/Bearer),
  // the same credential that opens /admin — form posts carry the cookie, not
  // an Authorization header.
  if (!isAdminRequest(req, process.env.ADMIN_TOKEN)) {
    return new Response("Unauthorized", { status: 401, headers: AUTH });
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    const origin = req.headers.get("origin");
    if (origin && origin !== new URL(siteUrl()).origin) return new Response(null, { status: 403 });
  }
  return null;
}

/** GET /api/consent: every consent record, in queue order. */
export function GET(req: Request) {
  const denied = guard(req);
  if (denied) return denied;
  return Response.json(
    { records: getConsentStore().list() },
    { headers: { "Cache-Control": "no-store" } },
  );
}

type Body = {
  quote?: unknown;
  writer?: unknown;
  writer_contact?: unknown;
  source_url?: unknown;
  notes?: unknown;
};

/** POST /api/consent: shortlist a new candidate (status "shortlisted"). Accepts JSON or a form post. */
export async function POST(req: Request) {
  const denied = guard(req);
  if (denied) return denied;
  let body: Body;
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("form")) {
    const form = await req.formData();
    body = Object.fromEntries([...form.entries()].map(([k, v]) => [k, typeof v === "string" ? v : ""])) as Body;
  } else {
    try {
      body = (await req.json()) as Body;
    } catch {
      return new Response("Bad JSON", { status: 400, headers: { "Cache-Control": "no-store" } });
    }
  }
  const quote = typeof body.quote === "string" ? body.quote.trim() : "";
  const writer = typeof body.writer === "string" ? body.writer.trim() : "";
  if (!quote || !writer) {
    if (contentType.includes("form")) {
      return new Response(null, { status: 303, headers: { Location: "/admin/consent?gagal=1", "Cache-Control": "no-store" } });
    }
    return new Response("quote dan writer diperlukan", { status: 400, headers: { "Cache-Control": "no-store" } });
  }
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : undefined);
  const { created, record } = getConsentStore().add({
    quote,
    writer,
    writer_contact: str(body.writer_contact),
    source_url: str(body.source_url),
    notes: str(body.notes),
  });
  // A browser form lands back on the queue; an API client gets the record.
  if (contentType.includes("form")) {
    return new Response(null, {
      status: 303,
      headers: { Location: "/admin/consent?disimpan=1", "Cache-Control": "no-store" },
    });
  }
  return Response.json({ created, record }, {
    status: created ? 201 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}