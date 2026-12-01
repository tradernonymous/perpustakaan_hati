import { describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/edisi-poket/pdf/route";

const { activeReader, ownsProduct, getOrders } = vi.hoisted(() => ({
  activeReader: vi.fn(),
  ownsProduct: vi.fn(),
  getOrders: vi.fn(),
}));
vi.mock("@/src/server/reader-session", () => ({ activeReader }));
vi.mock("@/src/server/library", () => ({ ownsProduct }));
vi.mock("@/src/server/instance", () => ({ getOrders }));

describe("GET /api/edisi-poket/pdf", () => {
  it("redirects a guest to Pustaka", async () => {
    activeReader.mockResolvedValue(null);
    const response = await GET();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/pustaka");
  });

  it("redirects a reader who has not bought Poket", async () => {
    activeReader.mockResolvedValue("reader@example.com");
    ownsProduct.mockReturnValue(false);
    const response = await GET();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/pustaka");
    expect(ownsProduct).toHaveBeenCalledWith("reader@example.com", "poket", getOrders());
  });

  it("serves a valid PDF attachment with noindex header", async () => {
    activeReader.mockResolvedValue("reader@example.com");
    ownsProduct.mockReturnValue(true);
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toContain("edisi-poket.pdf");
    expect(res.headers.get("x-robots-tag")).toBe("noindex");
    const buf = new Uint8Array(await res.arrayBuffer());
    const header = new TextDecoder().decode(buf.slice(0, 5));
    expect(header).toBe("%PDF-");
  });
});
