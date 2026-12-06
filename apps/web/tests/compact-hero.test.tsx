import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Hero } from "@/components/Hero";

describe("compact hero", () => {
  const html = renderToStaticMarkup(<Hero />);
  const intro = html.split("</section>")[0];
  it("leads with the approved promise and working actions", () => {
    expect(intro).toMatch(/<h1[^>]*>[\s\S]*Ruang untuk pulih\./);
    expect(intro).not.toContain("Bacaan kecil.");
    expect(intro).toMatch(/href="\/beli\/poket"[^>]*>(?:<span[^>]*>|\s)*Beli Edisi Poket · RM 9/);
    expect(intro).toMatch(/href="#percuma"[^>]*>Baca percuma/);
  });
  it("keeps the free read reachable outside the compact introduction", () => {
    expect(intro).not.toContain("<form");
    expect(html).toContain('id="percuma"');
    expect(html).toContain('href="/beli/poket"');
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
  });
  it("uses HeroOrbit3D full-bleed behind the content, loaded client-side", () => {
    // ssr: false means the 3D canvas is absent from SSR; the canvas layer is an empty shell until hydration
    expect(intro).toContain("canvasLayer");
    expect(intro).not.toContain("BrandMark");
    expect(intro).not.toMatch(/<video|ph-hero-plinth|ph-hero-fx|ph-art/);
  });
});
