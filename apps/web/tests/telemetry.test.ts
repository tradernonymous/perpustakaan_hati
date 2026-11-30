import { afterEach, describe, expect, it, vi } from "vitest";
import { openUsageWatch, recordFirst, notifyUsage } from "@/src/server/telemetry";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("telemetry", () => {
  describe("openUsageWatch", () => {
    it("records a first event and returns first=true", () => {
      const w = openUsageWatch(":memory:");
      const r = w.record("paid_order", "tips-psikologi");
      expect(r.first).toBe(true);
      expect(r.id).toBeGreaterThan(0);
      w.close();
    });

    it("returns first=false for duplicate (kind, label)", () => {
      const w = openUsageWatch(":memory:");
      w.record("paid_order", "tips-psikologi");
      const r2 = w.record("paid_order", "tips-psikologi");
      expect(r2.first).toBe(false);
      w.close();
    });

    it("allows same kind with different labels", () => {
      const w = openUsageWatch(":memory:");
      const r1 = w.record("paid_order", "tips-psikologi");
      const r2 = w.record("paid_order", "edisi-poket");
      expect(r1.first).toBe(true);
      expect(r2.first).toBe(true);
      w.close();
    });

    it("lists events, optionally filtered by kind", () => {
      const w = openUsageWatch(":memory:");
      w.record("paid_order", "tips");
      w.record("signup", "newsletter");
      expect(w.list().length).toBe(2);
      expect(w.list("paid_order").length).toBe(1);
      expect(w.list("signup")[0].label).toBe("newsletter");
      w.close();
    });
  });

  describe("notifyUsage", () => {
    it("returns sent=false when no telegram config", async () => {
      const result = await notifyUsage({ kind: "test", label: "x" }, {});
      expect(result.sent).toBe(false);
    });

    it("sends a telegram message when configured", async () => {
      const mockFetch = vi.fn().mockResolvedValue({ ok: true });
      const result = await notifyUsage(
        { kind: "paid_order", label: "tips", detail: "buyer@test.com" },
        { TELEGRAM_BOT_TOKEN: "123:abc", TELEGRAM_CHAT_ID: "456" },
        mockFetch as unknown as typeof fetch,
      );
      expect(result.sent).toBe(true);
      expect(mockFetch).toHaveBeenCalledOnce();
      const url = mockFetch.mock.calls[0][0] as string;
      expect(url).toContain("api.telegram.org/bot123:abc/sendMessage");
    });

    it("returns error on telegram failure", async () => {
      const mockFetch = vi.fn().mockResolvedValue({ ok: false, status: 401 });
      const result = await notifyUsage(
        { kind: "test", label: "x" },
        { TELEGRAM_BOT_TOKEN: "bad", TELEGRAM_CHAT_ID: "bad" },
        mockFetch as unknown as typeof fetch,
      );
      expect(result.sent).toBe(false);
      expect(result.error).toContain("401");
    });
  });

  describe("recordFirst", () => {
    it("records and notifies on first use", async () => {
      const w = openUsageWatch(":memory:");
      const mockFetch = vi.fn().mockResolvedValue({ ok: true });
      const result = await recordFirst("paid_order", "tips", "a@b.com", { TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "c" }, { watch: w, fetchFn: mockFetch as unknown as typeof fetch });
      expect(result.first).toBe(true);
      expect(mockFetch).toHaveBeenCalledOnce();
      w.close();
    });

    it("does not notify on duplicate", async () => {
      const w = openUsageWatch(":memory:");
      w.record("paid_order", "tips");
      const mockFetch = vi.fn();
      const result = await recordFirst("paid_order", "tips", null, {}, { watch: w, fetchFn: mockFetch as unknown as typeof fetch });
      expect(result.first).toBe(false);
      expect(mockFetch).not.toHaveBeenCalled();
      w.close();
    });

    it("never throws even if everything fails", async () => {
      const brokenWatch = { record() { throw new Error("db down"); } } as unknown as ReturnType<typeof openUsageWatch>;
      const result = await recordFirst("x", "y", null, {}, { watch: brokenWatch });
      expect(result.first).toBe(false);
    });
  });
});
