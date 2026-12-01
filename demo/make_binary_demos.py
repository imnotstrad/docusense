#!/usr/bin/env python3
"""Regenerate the binary demo files (PDF + DOCX) from the plain-text ones.

    python demo/make_binary_demos.py

Uses only the Python standard library, so it works on any machine.
"""

from __future__ import annotations

import textwrap
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

DEMO = Path(__file__).resolve().parent


# --------------------------------------------------------------------------
# PDF (simple text-only PDF 1.4, A4, Helvetica, paginated)
# --------------------------------------------------------------------------
def build_pdf(text: str, title: str) -> bytes:
    width, height, margin = 595, 842, 64
    leading = 15.5
    max_lines = int((height - 2 * margin) / leading)
    lines: list[str] = []
    for para in text.split("\n"):
        if not para.strip():
            lines.append("")
            continue
        lines.extend(textwrap.wrap(para, width=88) or [""])

    pages = [lines[i : i + max_lines] for i in range(0, len(lines), max_lines)] or [[""]]

    objects: list[bytes] = []

    def add(body: bytes) -> int:
        objects.append(body)
        return len(objects)

    font_id = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")

    page_ids: list[int] = []
    content_ids: list[int] = []
    pages_id = len(objects) + 1 + 2 * len(pages)  # reserved below

    for page in pages:
        ops = ["BT", f"/F1 10.5 Tf", f"{leading} TL", f"{margin} {height - margin} Td"]
        for line in page:
            safe = line.encode("cp1252", "replace").decode("cp1252")
            safe = safe.replace("\\", r"\\").replace("(", r"\(").replace(")", r"\)")
            ops.append(f"({safe}) Tj T*")
        ops.append("ET")
        stream = "\n".join(ops).encode("cp1252", "replace")
        content_ids.append(add(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream"))

    for content_id in content_ids:
        page_ids.append(
            add(
                b"<< /Type /Page /Parent %d 0 R /MediaBox [0 0 %d %d] "
                b"/Resources << /Font << /F1 %d 0 R >> >> /Contents %d 0 R >>"
                % (pages_id, width, height, font_id, content_id)
            )
        )

    assert pages_id == len(objects) + 1
    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    add(f"<< /Type /Pages /Count {len(page_ids)} /Kids [{kids}] >>".encode())
    catalog_id = add(f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode())
    info_id = add(
        ("<< /Title (%s) /Producer (DocuSense demo generator) >>" % title.replace("(", r"\(").replace(")", r"\)")).encode(
            "cp1252", "replace"
        )
    )

    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for i, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += b"%d 0 obj\n" % i + body + b"\nendobj\n"

    xref_at = len(out)
    out += b"xref\n0 %d\n" % (len(objects) + 1)
    out += b"0000000000 65535 f \n"
    for off in offsets[1:]:
        out += b"%010d 00000 n \n" % off
    out += b"trailer\n<< /Size %d /Root %d 0 R /Info %d 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (
        len(objects) + 1,
        catalog_id,
        info_id,
        xref_at,
    )
    return bytes(out)


# --------------------------------------------------------------------------
# DOCX (minimal valid WordprocessingML package)
# --------------------------------------------------------------------------
CONTENT_TYPES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>"""

RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"""

DOC_RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>"""


def build_docx(text: str) -> bytes:
    paragraphs = []
    for line in text.split("\n"):
        stripped = line.strip()
        if not stripped:
            paragraphs.append("<w:p/>")
            continue
        heading = bool(stripped) and (
            stripped.isupper() or (len(stripped) < 60 and stripped[:1].isdigit() and stripped[1:3] == ". ")
        )
        run = f'<w:r><w:rPr>{"<w:b/>" if heading else ""}</w:rPr><w:t xml:space="preserve">{escape(stripped)}</w:t></w:r>'
        paragraphs.append(f"<w:p>{run}</w:p>")

    document = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        "<w:body>" + "".join(paragraphs) + "</w:body></w:document>"
    )

    import io

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", CONTENT_TYPES)
        z.writestr("_rels/.rels", RELS)
        z.writestr("word/document.xml", document)
        z.writestr("word/_rels/document.xml.rels", DOC_RELS)
    return buf.getvalue()


def main() -> None:
    pdf_src = DEMO / "01-freelance-services-agreement.txt"
    docx_src = DEMO / "02-residential-rental-agreement.txt"

    pdf_out = DEMO / "08-freelance-services-agreement.pdf"
    docx_out = DEMO / "09-residential-rental-agreement.docx"

    pdf_out.write_bytes(build_pdf(pdf_src.read_text(encoding="utf-8"), "Freelance Services Agreement"))
    docx_out.write_bytes(build_docx(docx_src.read_text(encoding="utf-8")))

    print(f"wrote {pdf_out.name} ({pdf_out.stat().st_size:,} bytes)")
    print(f"wrote {docx_out.name} ({docx_out.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
