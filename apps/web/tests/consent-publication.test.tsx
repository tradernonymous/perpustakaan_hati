import { renderToStaticMarkup } from "react-dom/server";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TESTIMONIALS } from "@/src/content";

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), "ph-pub-"));
  process.env.DATA_DIR = dir;
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// Named entities React emits in rendered text, decoded back to raw characters
// (ampersand decoded last). Built with fromCharCode so this file itself stays
// free of the entities it matches.
const AMP = String.fromCharCode(38);
const ENTITIES: Array<[RegExp, string]> = [
  [new RegExp(AMP + "quot;", "g"), String.fromCharCode(34)],
  [new RegExp(AMP + "(?:apos|#39|#x27);|'", "g"), String.fromCharCode(39)],
  [new RegExp(AMP + "lt;", "g"), String.fromCharCode(60)],
  [new RegExp(AMP + "gt;", "g"), String.fromCharCode(62)],
  [new RegExp(AMP + "amp;", "g"), AMP],
];

/** React escapes quotes and entities in rendered HTML; decode before matching raw quotes. */
const decode = (html: string) => ENTITIES.reduce((out, [pattern, value]) => out.replace(pattern, value), html);

describe("Suara Pembaca publication", () => {
  it("falls back to the seed list when the queue cannot be opened", async () => {
    const Home = (await import("@/app/page")).default;
    // Point DATA_DIR at a plain file: opening a database under it fails, and
    // the homepage must still render the seed excerpts.
    const blocker = path.join(dir, "not-a-dir");
    writeFileSync(blocker, "x");
    process.env.DATA_DIR = blocker;
    try {
      const html = decode(renderToStaticMarkup(<Home />));
      expect(html).toContain('id="suara-pembaca"');
      for (const seed of TESTIMONIALS) expect(html).toContain(seed.quote);
    } finally {
      process.env.DATA_DIR = dir;
    }
  });

  it("publishes the seeded approved rows once the queue opens", async () => {
    const Home = (await import("@/app/page")).default;
    const { getConsentStore } = await import("@/src/server/instance");
    expect(getConsentStore().approved()).toHaveLength(8);
    const html = decode(renderToStaticMarkup(<Home />));
    expect(html).toContain('id="suara-pembaca"');
    expect(html).toContain(TESTIMONIALS[0].quote);
  });

  it("a withdrawn quote disappears from the homepage while the rest stay", async () => {
    const Home = (await import("@/app/page")).default;
    const { getConsentStore } = await import("@/src/server/instance");
    const target = getConsentStore().approved()[0];
    expect(getConsentStore().update(target.id, { status: "withdrawn" })?.status).toBe("withdrawn");

    const html = decode(renderToStaticMarkup(<Home />));
    expect(html).toContain('id="suara-pembaca"');
    expect(html).not.toContain(target.quote);
    for (const row of getConsentStore().approved()) expect(html).toContain(row.quote);
  });

  it("a queue where nothing is approved renders no testimonial section at all", async () => {
    const Home = (await import("@/app/page")).default;
    const { getConsentStore } = await import("@/src/server/instance");
    for (const row of getConsentStore().approved()) {
      getConsentStore().update(row.id, { status: "declined" });
    }
    const html = decode(renderToStaticMarkup(<Home />));
    expect(html).not.toContain('id="suara-pembaca"');
    for (const seed of TESTIMONIALS) expect(html).not.toContain(seed.quote);
  });
});