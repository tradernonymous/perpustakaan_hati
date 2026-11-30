"""Render a manuscript as an EPUB 3 book.

Reuses the existing ``Manuscript`` parser so there is one source of truth
for block structure. The output is a standards-compliant EPUB 3 archive
that any reader (Apple Books, Kobo, Calibre, Thorium) can open.

EPUB is fundamentally a zipped website: XHTML content documents, an OPF
package manifest, a navigation document, and optional embedded assets.
We keep it simple — no raster covers (the SVG emblem renders in most
modern readers), no JavaScript, minimal CSS scoped per-tier.

Watermarking in EPUB works differently from PDF: there are no ``@page``
margin boxes. Instead we inject a subtle footer element at the end of
each chapter's XHTML, visible but non-intrusive.
"""

from __future__ import annotations

import json
import uuid
import zipfile
from datetime import UTC, datetime
from pathlib import Path

from .manuscript import Block, BlockKind, Manuscript
from .watermark import Buyer, watermark_label

BRAND_ASSETS = Path(__file__).resolve().parents[3] / "docs" / "brand" / "assets"
FONT_DIR = Path(__file__).resolve().parents[1].parent / "brand-tools" / "fonts"
_TIER_CONFIG_PATH = Path(__file__).resolve().parents[3] / "docs" / "brand" / "tier-config.json"


def _tier_config() -> dict:
    return json.loads(_TIER_CONFIG_PATH.read_text(encoding="utf-8"))


EDITION_NAMES = {k: v["displayName"] for k, v in _tier_config()["tiers"].items()}
TIER_CSS_VARS = {k: v["epubCssVars"] for k, v in _tier_config()["tiers"].items()}


def _escape(text: str) -> str:
    return (
        str(text or "")
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def _uid() -> str:
    return str(uuid.uuid4())


def _epub_css(tier: str) -> str:
    variables = TIER_CSS_VARS.get(tier, TIER_CSS_VARS["poket"])
    return f"""
@namespace epub "http://www.idpf.org/2007/ops";
:root {{ {variables} }}
body {{
  background: var(--epub-bg);
  color: var(--epub-fg);
  font-family: 'Source Serif 4', Georgia, serif;
  font-size: 1em;
  line-height: 1.7;
  margin: 1em;
  word-wrap: break-word;
}}
h1, h2, h3 {{ font-family: 'Fraunces', Georgia, serif; color: var(--epub-accent); }}
h1 {{ font-size: 1.8em; margin-top: 2em; text-align: center; }}
h2 {{ font-size: 1.4em; margin-top: 1.5em; page-break-after: avoid; }}
h3 {{ font-size: 1.15em; margin-top: 1.2em; }}
p {{ margin: 0.6em 0; text-indent: 1.2em; }}
p:first-child {{ text-indent: 0; }}
blockquote {{
  border-left: 3px solid var(--epub-accent);
  margin: 1.5em 1em;
  padding: 0.5em 1em;
  font-style: italic;
  color: var(--epub-accent);
}}
.cover-page {{ text-align: center; padding: 3em 1em; }}
.cover-page h1 {{ font-size: 2.2em; margin-bottom: 0.3em; }}
.cover-page .byline {{ font-size: 1.1em; color: var(--epub-accent); margin-top: 1em; }}
.chapter-opener {{ text-align: center; padding: 4em 1em 2em; page-break-before: always; }}
.chapter-opener .numeral {{
  font-size: 2.5em;
  color: var(--epub-accent);
  font-family: 'Fraunces', serif;
}}
.worksheet {{
  background: rgba(0,0,0,0.03);
  border: 1px solid var(--epub-accent);
  border-radius: 4px;
  padding: 1em;
  margin: 1.5em 0;
}}
.worksheet h3 {{ margin-top: 0; }}.reflection-card {{
  text-align: center;
  border: 2px solid var(--epub-accent);
  border-radius: 8px;
  padding: 2em 1.5em;
  margin: 2em 0;
  font-style: italic;
  font-size: 1.1em;
}}
.script-row {{ display: flex; gap: 1em; margin: 1em 0; }}
.script-row .col-head {{ font-weight: bold; min-width: 6em; color: var(--epub-accent); }}
.back-matter {{
  font-size: 0.9em;
  color: var(--epub-fg);
  opacity: 0.8;
  margin-top: 3em;
  border-top: 1px solid var(--epub-accent);
  padding-top: 1em;
}}
.watermark-footer {{
  font-size: 0.7em;
  text-align: center;
  color: var(--epub-accent);
  opacity: 0.3;
  margin-top: 3em;
  padding-top: 0.5em;
  border-top: 1px solid rgba(128,128,128,0.2);
}}
table {{ border-collapse: collapse; width: 100%; margin: 1em 0; }}
td, th {{ border: 1px solid var(--epub-accent); padding: 0.4em 0.6em; text-align: left; }}
a {{ color: var(--epub-accent); }}
pre, code {{
  font-family: monospace;
  font-size: 0.9em;
  background: rgba(0,0,0,0.04);
  padding: 0.15em 0.3em;
  border-radius: 2px;
}}
pre {{ padding: 0.8em; overflow-x: auto; }}
img {{ max-width: 100%; height: auto; }}
"""


def _chapter_xhtml(chapter_num: int, title: str, blocks: list[Block], tier: str, watermark: str) -> str:
    """One XHTML content document per chapter."""
    opener = (
        f'<div class="chapter-opener"><div class="numeral">{_escape(str(chapter_num))}</div>'
        f"<h2>{_escape(title)}</h2></div>"
    )
    body_parts = [opener]
    for block in blocks:
        if block.kind is BlockKind.BODY:
            body_parts.append(block.text)
        elif block.kind is BlockKind.PULL_QUOTE:
            body_parts.append(f"<blockquote><p>{_escape(block.text)}</p></blockquote>")
        elif block.kind is BlockKind.WORKSHEET:
            body_parts.append(f'<div class="worksheet"><h3>{_escape(block.title)}</h3>{block.text}</div>')
        elif block.kind is BlockKind.REFLECTION_CARD:
            body_parts.append(f'<div class="reflection-card"><p>{_escape(block.text)}</p></div>')
        elif block.kind is BlockKind.SCRIPT_ROW:
            head = f'<div class="col-head">{_escape(block.title)}</div>'
            body_parts.append(f'<div class="script-row">{head}<div>{block.text}</div></div>')
        elif block.kind is BlockKind.BACK_MATTER:
            body_parts.append(f'<div class="back-matter">{block.text}</div>')
        elif block.kind is BlockKind.PAGE_BREAK:
            pass  # EPUB flows continuously; page breaks are handled by the reader
    if watermark:
        body_parts.append(f'<div class="watermark-footer">{_escape(watermark)}</div>')
    body_html = "\n".join(body_parts)
    return f"""<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ms">
<head><meta charset="utf-8"/><title>{_escape(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body epub:type="chapter">
{body_html}
</body>
</html>"""


def _cover_xhtml(manuscript: Manuscript) -> str:
    title = _escape(manuscript.title or "Perpustakaan Hati")
    subtitle = _escape(manuscript.subtitle)
    edition = _escape(EDITION_NAMES.get(manuscript.tier, "Edisi Poket"))
    return f"""<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ms">
<head><meta charset="utf-8"/><title>Kulit Buku</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body epub:type="cover">
<div class="cover-page">
<h1>{title}</h1>
<p class="subtitle">{subtitle}</p>
<p class="edition">{edition}</p>
<p class="byline">@rahimam</p>
<p style="margin-top:2em;font-size:0.8em;opacity:0.6">Perpustakaan Hati</p>
</div>
</body>
</html>"""


def _toc_xhtml(chapters: list[tuple[int, str, str, list[Block]]]) -> str:
    """EPUB 3 Navigation Document (required)."""
    items = "\n".join(
        f'      <li><a href="{href}">{_escape(title)}</a></li>'
        for _, title, href, _ in chapters
    )
    return f"""<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ms">
<head><meta charset="utf-8"/><title>Kandungan</title></head>
<body>
<nav epub:type="toc" id="toc">
  <h1>Kandungan</h1>
  <ol>
    <li><a href="cover.xhtml">Kulit Buku</a></li>
{items}
  </ol>
</nav>
</body>
</html>"""


def _opf(uid: str, title: str, tier: str, files: list[str]) -> str:
    """OPF Package Document — the manifest and spine.

    Manifest ids: ``cover``, ``ch1..chN``, ``nav``. The spine walks the same
    order (cover, chapters, navigation document) so linear reading works.
    """
    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    edition = EDITION_NAMES.get(tier, "Edisi Poket")
    manifest_items = [
        '    <item id="style" href="style.css" media-type="text/css"/>',
        '    <item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>',
    ]
    spine_items = ['    <itemref idref="cover"/>']
    for i, f in enumerate(files, start=1):
        item_id = f"ch{i}"
        manifest_items.append(f'    <item id="{item_id}" href="{f}" media-type="application/xhtml+xml"/>')
        spine_items.append(f'    <itemref idref="{item_id}"/>')
    manifest_items.append('    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>')
    spine_items.append('    <itemref idref="nav"/>')

    return f"""<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid" xml:lang="ms">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="uid">urn:uuid:{uid}</dc:identifier>
    <dc:title>{_escape(title)}</dc:title>
    <dc:language>ms</dc:language>
    <dc:creator>@rahimam</dc:creator>
    <dc:publisher>Perpustakaan Hati</dc:publisher>
    <dc:date>{now}</dc:date>
    <dc:description>{_escape(edition)} — Perpustakaan Hati</dc:description>
    <meta property="dcterms:modified">{now}</meta>
  </metadata>
  <manifest>
{chr(10).join(manifest_items)}
  </manifest>
  <spine>
{chr(10).join(spine_items)}
  </spine>
</package>"""


def render_epub(
    manuscript: Manuscript,
    output: Path,
    buyer: Buyer | None = None,
) -> Path:
    """Write the manuscript to an EPUB 3 file at ``output``.

    No external dependencies beyond the standard library.
    """
    buyer = buyer or Buyer()
    wm_label = "" if buyer.is_anonymous else watermark_label(buyer)
    tier = manuscript.tier if manuscript.tier in TIER_CSS_VARS else "poket"
    uid = _uid()
    title = manuscript.title or "Perpustakaan Hati"

    # Split blocks into chapters in a single pass: a CHAPTER_OPENER starts a
    # new chapter; blocks before the first opener become a "Pengenalan" chapter.
    splits: list[tuple[str, list[Block]]] = []
    current_title = "Pengenalan"
    current_blocks: list[Block] = []

    for block in manuscript.blocks:
        if block.kind is BlockKind.CHAPTER_OPENER:
            if current_blocks:
                splits.append((current_title, current_blocks))
                current_blocks = []
            current_title = block.title
        else:
            current_blocks.append(block)

    if current_blocks:
        splits.append((current_title, current_blocks))

    # Number from 1 and give each chapter a stable filename.
    chapters: list[tuple[int, str, str, list[Block]]] = [
        (i + 1, title, f"ch{i + 1}.xhtml", blocks)
        for i, (title, blocks) in enumerate(splits)
    ]

    # Build file list
    files = [href for _, _, href, _ in chapters]

    output = Path(output)
    output.parent.mkdir(parents=True, exist_ok=True)

    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as zf:
        # EPUB requires mimetype as first entry, uncompressed
        zf.writestr("mimetype", "application/epub+zip", compress_type=zipfile.ZIP_STORED)

        # META-INF/container.xml
        zf.writestr(
            "META-INF/container.xml",
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">\n'
            '  <rootfiles>\n'
            '    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>\n'
            '  </rootfiles>\n'
            '</container>',
        )

        prefix = "OEBPS/"

        # Stylesheet
        zf.writestr(prefix + "style.css", _epub_css(tier))

        # Cover
        zf.writestr(prefix + "cover.xhtml", _cover_xhtml(manuscript))

        # Chapters
        for num, ch_title, fname, ch_blocks in chapters:
            xhtml = _chapter_xhtml(num, ch_title, ch_blocks, tier, wm_label)
            zf.writestr(prefix + fname, xhtml)

        # Navigation document
        zf.writestr(prefix + "nav.xhtml", _toc_xhtml(chapters))

        # OPF package
        zf.writestr(prefix + "content.opf", _opf(uid, title, tier, files))

    return output
