"""Tests for the EPUB renderer."""

from __future__ import annotations

import re
import zipfile
from pathlib import Path

import pytest

from ebook_builder.epub import render_epub
from ebook_builder.manuscript import parse_markdown
from ebook_builder.watermark import Buyer

MANUSCRIPT = """---
title: Uji EPUB
tier: poket
tagline: Satu ujian
---

# Bab Pertama

Ini adalah perenggan pertama dalam bab satu.

> Petikan yang bermakna.

Perenggan kedua mengikutinya.

# Bab Kedua

Lebih kandungan di sini.

::: card
Renungkan apa yang kamu rasa.
:::

::: backmatter
Jika kamu perlukan bantuan, hubungi talian kaunseling.
:::
"""

ROOT = Path(__file__).resolve().parents[3]

# An EPUB with cover + 2 chapters + manifest is comfortably bigger than this.
MIN_EPUB_BYTES = 500


def _build_epub(tmp_path: Path, source: str = MANUSCRIPT, buyer: Buyer | None = None) -> Path:
    ms = parse_markdown(source)
    out = tmp_path / "test.epub"
    render_epub(ms, out, buyer)
    return out


def test_epub_is_valid_zip(tmp_path: Path):
    out = _build_epub(tmp_path)
    assert out.exists()
    assert out.stat().st_size > MIN_EPUB_BYTES
    # Must be a valid ZIP
    assert zipfile.is_zipfile(out)


def test_epub_mimetype_first_entry(tmp_path: Path):
    out = _build_epub(tmp_path)
    with zipfile.ZipFile(out) as zf:
        names = zf.namelist()
        assert names[0] == "mimetype"
        assert zf.read("mimetype") == b"application/epub+zip"
        # mimetype must be stored uncompressed
        info = zf.getinfo("mimetype")
        assert info.compress_type == zipfile.ZIP_STORED


def test_epub_container_xml(tmp_path: Path):
    out = _build_epub(tmp_path)
    with zipfile.ZipFile(out) as zf:
        container = zf.read("META-INF/container.xml").decode()
        assert "OEBPS/content.opf" in container
        assert "rootfile" in container


def test_epub_opf_metadata(tmp_path: Path):
    out = _build_epub(tmp_path)
    with zipfile.ZipFile(out) as zf:
        opf = zf.read("OEBPS/content.opf").decode()
        assert "Uji EPUB" in opf
        assert "urn:uuid:" in opf
        assert '@rahimam' in opf
        assert "Perpustakaan Hati" in opf
        assert 'version="3.0"' in opf


def test_epub_has_cover_and_chapters(tmp_path: Path):
    out = _build_epub(tmp_path)
    with zipfile.ZipFile(out) as zf:
        names = zf.namelist()
        assert "OEBPS/cover.xhtml" in names
        assert "OEBPS/nav.xhtml" in names
        assert "OEBPS/style.css" in names
        # Should have one chapter file per manuscript chapter
        chapter_files = [n for n in names if n.startswith("OEBPS/ch") and n.endswith(".xhtml")]
        assert len(chapter_files) == 2


def test_epub_nav_toc(tmp_path: Path):
    out = _build_epub(tmp_path)
    with zipfile.ZipFile(out) as zf:
        nav = zf.read("OEBPS/nav.xhtml").decode()
        assert 'epub:type="toc"' in nav
        assert "Bab Pertama" in nav
        assert "Bab Kedua" in nav


def test_epub_chapters_numbered_from_one(tmp_path: Path):
    """Chapters must number 1, 2, ... — not 2, 3 — in file names and openers."""
    out = _build_epub(tmp_path)
    with zipfile.ZipFile(out) as zf:
        names = zf.namelist()
        assert "OEBPS/ch1.xhtml" in names
        assert "OEBPS/ch2.xhtml" in names
        ch1 = zf.read("OEBPS/ch1.xhtml").decode()
        # The numeral div shows the chapter number, not a label.
        assert '<div class="numeral">1</div>' in ch1
        assert "Bab Pertama" in ch1


def test_epub_opf_spine_references_declared_manifest_ids(tmp_path: Path):
    """Every itemref must point at a manifest item id — readers reject dangling refs."""
    out = _build_epub(tmp_path)
    with zipfile.ZipFile(out) as zf:
        opf = zf.read("OEBPS/content.opf").decode()

    manifest_ids = set(re.findall(r'<item id="([^"]+)"', opf))
    spine_refs = re.findall(r'<itemref idref="([^"]+)"', opf)
    assert spine_refs, "spine must not be empty"
    assert set(spine_refs) <= manifest_ids, f"dangling spine refs: {set(spine_refs) - manifest_ids}"
    # Reading order: cover, chapters, nav — with the nav document reachable.
    assert spine_refs[0] == "cover"
    assert "nav" in spine_refs


def test_epub_duplicate_chapter_titles_kept_separate(tmp_path: Path):
    """Two chapters with the same title must each keep their own blocks."""
    source = MANUSCRIPT + "\n# Bab Pertama\n\nPerenggan unik untuk bab ketiga.\n"
    out = _build_epub(tmp_path, source=source)
    with zipfile.ZipFile(out) as zf:
        names = [n for n in zf.namelist() if n.startswith("OEBPS/ch") and n.endswith(".xhtml")]
        assert len(names) == 3
        ch3 = zf.read("OEBPS/ch3.xhtml").decode()
        assert "Perenggan unik untuk bab ketiga." in ch3


def test_epub_watermark_present(tmp_path: Path):
    buyer = Buyer(name="Aisyah", email="aisyah@test.com")
    out = _build_epub(tmp_path, buyer=buyer)
    with zipfile.ZipFile(out) as zf:
        # Check that watermark appears in chapter content
        chapter_files = [n for n in zf.namelist() if n.startswith("OEBPS/ch")]
        found = False
        for cf in chapter_files:
            content = zf.read(cf).decode()
            if "Aisyah" in content and "aisyah@test.com" in content:
                found = True
        assert found, "Buyer watermark not found in any chapter"


def test_epub_no_watermark_for_anonymous(tmp_path: Path):
    out = _build_epub(tmp_path, buyer=Buyer())
    with zipfile.ZipFile(out) as zf:
        chapter_files = [n for n in zf.namelist() if n.startswith("OEBPS/ch")]
        for cf in chapter_files:
            content = zf.read(cf).decode()
            assert "watermark-footer" not in content


def test_epub_reflection_card(tmp_path: Path):
    out = _build_epub(tmp_path)
    with zipfile.ZipFile(out) as zf:
        chapter_files = [n for n in zf.namelist() if n.startswith("OEBPS/ch")]
        found_card = False
        for cf in chapter_files:
            content = zf.read(cf).decode()
            if "reflection-card" in content and "Renungkan" in content:
                found_card = True
        assert found_card


def test_epub_back_matter(tmp_path: Path):
    out = _build_epub(tmp_path)
    with zipfile.ZipFile(out) as zf:
        chapter_files = [n for n in zf.namelist() if n.startswith("OEBPS/ch")]
        found = False
        for cf in chapter_files:
            content = zf.read(cf).decode()
            if "back-matter" in content and "kaunseling" in content:
                found = True
        assert found


def test_epub_tier_css_vars(tmp_path: Path):
    source = MANUSCRIPT.replace("tier: poket", "tier: teman-hidup")
    out = _build_epub(tmp_path, source=source)
    with zipfile.ZipFile(out) as zf:
        css = zf.read("OEBPS/style.css").decode()
        assert "--epub-bg: #1a1a1a" in css
        assert "--epub-accent: #c9a84c" in css


def test_epub_real_free_tier(tmp_path: Path):
    """End-to-end: build the tracked free-tier manuscript as EPUB."""
    ms_path = ROOT / "content" / "ebooks" / "tier-1-free" / "manuscript" / "edisi-poket.md"
    if not ms_path.exists():
        pytest.skip("Free-tier manuscript not available")
    ms = parse_markdown(ms_path.read_text(encoding="utf-8"))
    out = tmp_path / "edisi-poket.epub"
    render_epub(ms, out)
    assert out.exists()
    assert out.stat().st_size > MIN_EPUB_BYTES
    with zipfile.ZipFile(out) as zf:
        assert "mimetype" in zf.namelist()
        assert "OEBPS/content.opf" in zf.namelist()
