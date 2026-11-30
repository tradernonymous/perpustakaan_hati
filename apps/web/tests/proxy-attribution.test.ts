import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "@/proxy";
import { ATTRIBUTION_COOKIE } from "@/src/server/attribution";

describe("proxy attribution", () => {
  it("sets a first-touch cookie from UTM parameters", () => {
    const res = proxy(new NextRequest("http://localhost:3000/?utm_source=threads&utm_medium=social"));
    const cookie = res.headers.get("set-cookie");
    expect(cookie).toContain(`${ATTRIBUTION_COOKIE}=`);
    expect(cookie).toContain("SameSite=Lax");
    expect(decodeURIComponent(cookie!.split("=")[1].split(";")[0])).toContain("threads");
  });

  it("sets a cookie from a social referrer", () => {
    const req = new NextRequest("http://localhost:3000/", { headers: { referer: "https://www.instagram.com/hello" } });
    const cookie = proxy(req).headers.get("set-cookie");
    expect(cookie).toContain("instagram");
  });

  it("does not overwrite an existing attribution cookie", () => {
    const existing = encodeURIComponent(JSON.stringify({ source: "facebook", medium: null, campaign: null }));
    const req = new NextRequest("http://localhost:3000/?utm_source=threads", {
      headers: { cookie: `${ATTRIBUTION_COOKIE}=${existing}` },
    });
    expect(proxy(req).headers.get("set-cookie")).toBeNull();
  });

  it("ignores same-site navigation", () => {
    const req = new NextRequest("http://localhost:3000/pustaka", { headers: { referer: "http://localhost:3000/" } });
    expect(proxy(req).headers.get("set-cookie")).toBeNull();
  });

  it("leaves the CSP header intact while setting attribution", () => {
    const res = proxy(new NextRequest("http://localhost:3000/?utm_source=threads"));
    expect(res.headers.get("Content-Security-Policy")).toContain("'nonce-");
  });
});
