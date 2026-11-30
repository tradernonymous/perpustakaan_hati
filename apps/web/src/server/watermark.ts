import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";

// Standard PDF fonts only cover Latin-1, so anything else becomes "?" rather than crashing.
const latin1 = (s: string) => s.replace(/[^\x20-\x7e\xa0-\xff]/g, "?");

/**
 * Canonical buyer label matching the brand spec (docs/brand/ui-kit.md).
 * Format: "Name · email" when both present, otherwise whichever exists,
 * or "Salinan Peribadi" for anonymous delivery masters.
 *
 * This is the single source of truth for how a buyer line reads — used by
 * both this Node stamper and the Python ebook-builder's watermark module.
 */
export function buyerLabel(name?: string | null, email?: string | null): string {
  const n = (name ?? "").trim();
  const e = (email ?? "").trim();
  if (n && e) return `${n} \u00b7 ${e}`;
  if (n) return n;
  if (e) return e;
  return "Salinan Peribadi";
}

const COPY_LINE = "Cop Perpustakaan Hati";

/**
 * Stamps every page with the brand-spec watermark:
 *   - "Cop Perpustakaan Hati" diagonally at -20 deg, 10% opacity, gold-deep, bottom-right
 *   - Buyer line at 7pt, 14% opacity, bottom-centre, pages 2-6 only
 *
 * This matches what the Python typesetter produces via CSS @page margin boxes,
 * so build-time and delivery-time watermarks are visually identical.
 */
export async function watermarkPdf(bytes: Uint8Array, buyer: { name?: string | null; email?: string | null; orderId?: string }): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const label = latin1(buyerLabel(buyer.name, buyer.email));
  const copyLine = latin1(COPY_LINE);
  // Gold-deep approximation in RGB: #b8860b -> (0.72, 0.53, 0.04)
  const goldDeep = rgb(0.72, 0.53, 0.04);
  // Sepia-deep approximation: #5c4a32 -> (0.36, 0.29, 0.20)
  const sepiaDeep = rgb(0.36, 0.29, 0.20);

  const pages = doc.getPages();
  pages.forEach((page, i) => {
    const { width, height } = page.getSize();
    const pageNum = i + 1;

    // "Cop Perpustakaan Hati" — every page, bottom-right, diagonal, 10% opacity
    page.drawText(copyLine, {
      x: width * 0.55,
      y: 28,
      size: 8,
      font: bold,
      color: goldDeep,
      opacity: 0.10,
      rotate: degrees(-20),
    });

    // Buyer line — pages 2-6 only, bottom-centre, 7pt, 14% opacity
    if (pageNum >= 2 && pageNum <= 6 && label !== "Salinan Peribadi") {
      const textWidth = font.widthOfTextAtSize(label, 7);
      page.drawText(label, {
        x: (width - textWidth) / 2,
        y: 14,
        size: 7,
        font,
        color: sepiaDeep,
        opacity: 0.14,
      });
    }
  });

  return doc.save();
}

/**
 * Builds a clearly-marked stand-in PDF for a product whose real file is not
 * ready yet. It is stamped like a real download, so the buyer sees the same
 * thing they would get from the real book.
 */
export async function placeholderPdf(productName: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([595, 842]);
  const { width, height } = page.getSize();

  page.drawRectangle({ x: 0, y: height - 120, width, height: 120, color: rgb(0.06, 0.15, 0.11) });
  page.drawText(latin1(productName), { x: 48, y: height - 70, size: 26, font: bold, color: rgb(0.85, 0.7, 0.3) });
  page.drawText("Perpustakaan Hati", { x: 48, y: height - 96, size: 12, font, color: rgb(0.85, 0.85, 0.8) });

  const lines = [
    "This is a placeholder file.",
    "The final book is still being prepared.",
    "Please check back soon for the real PDF.",
    "",
    "Placeholder ini hanyalah fail sementara.",
    "Buku akhir sedang disiapkan.",
  ];
  lines.forEach((l, i) => {
    page.drawText(latin1(l), { x: 48, y: height - 180 - i * 20, size: 13, font, color: rgb(0.15, 0.15, 0.15) });
  });

  page.drawRectangle({ x: 48, y: 120, width: width - 96, height: 44, borderColor: rgb(0.8, 0.2, 0.2), borderWidth: 2 });
  page.drawText("PLACEHOLDER - NOT THE REAL BOOK", { x: 62, y: 136, size: 13, font: bold, color: rgb(0.8, 0.2, 0.2) });

  page.drawText("Perpustakaan Hati", { x: 48, y: 60, size: 10, font, color: rgb(0.4, 0.4, 0.4) });
  return doc.save();
}
