import { ownsProduct } from "@/src/server/library";
import { getOrders } from "@/src/server/instance";
import { pocketDownload } from "@/src/server/poket-books";
import { activeReader } from "@/src/server/reader-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const email = await activeReader();
  if (!email || !ownsProduct(email, "poket", getOrders())) {
    return new Response(null, { status: 303, headers: { location: "/pustaka", "cache-control": "no-store" } });
  }
  return pocketDownload("edisi-poket");
}
