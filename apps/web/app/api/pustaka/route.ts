import { tipsPage } from "@/src/tips";
import { EMAIL } from "@/src/server/validate";
import { getOrders } from "@/src/server/instance";
import { requestLoginLink } from "@/src/server/library";
import { createRateLimiter } from "@/src/server/ratelimit";
import { recordFirst } from "@/src/server/telemetry";

export const runtime = "nodejs";

const byIp = createRateLimiter(5, 60_000);
const byEmail = createRateLimiter(3, 10 * 60_000);
const SAME_ANSWER = { ok: true, message: "Semak peti masuk e-mel kamu untuk pautan log masuk." };

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  if (!byIp.hit(ip)) return Response.json({ error: "Terlalu banyak cubaan. Cuba lagi sebentar." }, { status: 429 });

  const text = await req.text();
  let email = "";
  let returnPage: number | null = null;
  try {
    const b = JSON.parse(text.length > 2048 ? "{}" : text) as { email?: unknown; halaman?: unknown };
    returnPage = tipsPage(b.halaman);
    email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
  } catch {
    /* fall through to the invalid-address answer */
  }
  if (!email || email.length > 254 || !EMAIL.test(email)) return Response.json({ error: "Sila isi alamat e-mel yang sah." }, { status: 400 });

  if (byEmail.hit(email)) {
    const sent = await requestLoginLink(email, { orders: getOrders(), env: process.env, allowReader: true, returnPage }).catch(() => false);
    if (sent) recordFirst("email_send", "login_link", null, process.env).catch(() => {});
  }
  return Response.json(SAME_ANSWER, { status: 200 });
}
