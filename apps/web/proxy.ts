import { NextResponse, type NextRequest } from "next/server";
import { attributionCookie, attributionFrom, readAttribution } from "./src/server/attribution";
import { buildCsp } from "./src/server/security";

export function proxy(request: NextRequest) {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const nonce = btoa(String.fromCharCode(...bytes));

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });
  response.headers.set("Content-Security-Policy", buildCsp(nonce));

  // Acquisition attribution: store the first touch once, so signup can record
  // where a reader came from independently of how they log in.
  if (!readAttribution(request.headers.get("cookie"))) {
    const fresh = attributionFrom(request.nextUrl, request.headers.get("referer"));
    const cookie = attributionCookie(fresh);
    if (cookie) response.headers.append("set-cookie", cookie);
  }
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|brand/|illustrations/|favicon.ico|robots.txt|sitemap.xml).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
