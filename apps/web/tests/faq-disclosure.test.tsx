import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Faq } from "@/components/Faq";
import { FAQS } from "@/src/content";

const html = renderToStaticMarkup(<Faq />);

describe("faq disclosure", () => {
  it("renders every question as a labelled, collapsed disclosure", () => {
    for (const f of FAQS) expect(html).toContain(f.q);
    expect(html.match(/aria-expanded="false"/g)?.length).toBe(FAQS.length);
    expect(html.match(/aria-controls="/g)?.length).toBe(FAQS.length);
    // Each heading id is referenced by its own panel, never a shared one.
    const heads = [...html.matchAll(/id="([^"]+-head-\d)"/g)].map((m) => m[1]);
    expect(new Set(heads).size).toBe(FAQS.length);
  });

  it("keeps the FAQPage structured data", () => {
    expect(html).toContain('"@type":"FAQPage"');
  });

  it("has no <details> left, so the height tween owns the panel", () => {
    expect(html).not.toContain("<details");
  });
});
