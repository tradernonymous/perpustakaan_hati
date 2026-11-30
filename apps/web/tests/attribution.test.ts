import { describe, expect, it } from "vitest";
import { readAttribution, attributionFrom, attributionCookie, ATTRIBUTION_COOKIE } from "@/src/server/attribution";

describe("attribution", () => {
  describe("readAttribution", () => {
    it("returns null when no cookie header", () => {
      expect(readAttribution(null)).toBeNull();
      expect(readAttribution(undefined)).toBeNull();
      expect(readAttribution("")).toBeNull();
    });

    it("returns null when attribution cookie is absent", () => {
      expect(readAttribution("session=abc; other=def")).toBeNull();
    });

    it("parses a valid attribution cookie", () => {
      const value = encodeURIComponent(JSON.stringify({ source: "threads", medium: "social", campaign: "launch" }));
      const result = readAttribution(`${ATTRIBUTION_COOKIE}=${value}`);
      expect(result).toEqual({ source: "threads", medium: "social", campaign: "launch" });
    });

    it("cleans dirty values", () => {
      const value = encodeURIComponent(JSON.stringify({ source: "  THREADS!@# ", medium: null, campaign: "" }));
      const result = readAttribution(`${ATTRIBUTION_COOKIE}=${value}`);
      expect(result).toEqual({ source: "threads", medium: null, campaign: null });
    });

    it("returns null for malformed JSON", () => {
      const value = encodeURIComponent("not json");
      expect(readAttribution(`${ATTRIBUTION_COOKIE}=${value}`)).toBeNull();
    });
  });

  describe("attributionFrom", () => {
    it("captures utm parameters", () => {
      const url = new URL("https://perpustakaanhati.biz/?utm_source=instagram&utm_medium=social&utm_campaign=launch");
      const result = attributionFrom(url, null);
      expect(result).toEqual({ source: "instagram", medium: "social", campaign: "launch" });
    });

    it("keeps one-character channels like X", () => {
      const url = new URL("https://perpustakaanhati.biz/?utm_source=x");
      expect(attributionFrom(url, null)).toEqual({ source: "x", medium: null, campaign: null });
    });

    it("maps known referrer hosts to channels", () => {
      const url = new URL("https://perpustakaanhati.biz/");
      const result = attributionFrom(url, "https://www.threads.net/post/123");
      expect(result?.source).toBe("threads");
      expect(result?.medium).toBe("referral");
    });

    it("maps wa.me to whatsapp", () => {
      const url = new URL("https://perpustakaanhati.biz/");
      const result = attributionFrom(url, "https://wa.me/60123456789");
      expect(result?.source).toBe("whatsapp");
    });

    it("maps twitter.com to x", () => {
      const url = new URL("https://perpustakaanhati.biz/");
      const result = attributionFrom(url, "https://twitter.com/user/status/123");
      expect(result?.source).toBe("x");
    });

    it("returns null for same-site referrer", () => {
      const url = new URL("https://perpustakaanhati.biz/pustaka");
      const result = attributionFrom(url, "https://perpustakaanhati.biz/");
      expect(result).toBeNull();
    });

    it("returns null when no utm and no referrer", () => {
      const url = new URL("https://perpustakaanhati.biz/");
      expect(attributionFrom(url, null)).toBeNull();
    });

    it("labels unknown referrers as referral", () => {
      const url = new URL("https://perpustakaanhati.biz/");
      const result = attributionFrom(url, "https://someblog.com/article");
      expect(result?.source).toBe("referral");
    });
  });

  describe("attributionCookie", () => {
    it("returns null for null attribution", () => {
      expect(attributionCookie(null)).toBeNull();
    });

    it("produces a Set-Cookie value with correct attributes", () => {
      const cookie = attributionCookie({ source: "threads", medium: "social", campaign: null });
      expect(cookie).toContain(`${ATTRIBUTION_COOKIE}=`);
      expect(cookie).toContain("Path=/");
      expect(cookie).toContain("SameSite=Lax");
      expect(cookie).toContain("HttpOnly");
      expect(cookie).toContain("Max-Age=");
      const parsed = JSON.parse(decodeURIComponent(cookie!.split("=")[1].split(";")[0]));
      expect(parsed.source).toBe("threads");
    });
  });
});
