"""Build small user-requested exports in memory."""
from __future__ import annotations

import csv
import io
import json
import numbers
import re
from pathlib import Path


def safe_filename(name: str, extension: str) -> str:
    stem = Path(name).stem
    stem = re.sub(r"[^A-Za-z0-9_-]+", "_", stem).strip("._-")[:64] or "aziz-ai-export"
    return f"{stem}.{extension}"


def _text(content: str | list[dict]) -> str:
    if isinstance(content, str):
        return content[:500_000]
    return json.dumps(content[:10_000], ensure_ascii=False, indent=2, default=str)[:500_000]


def _safe_cell(value: object) -> str:
    if isinstance(value, numbers.Number) and not isinstance(value, bool):
        return value
    text = str(value)[:32_000]
    return "'" + text if text.startswith(("=", "+", "-", "@", "\t", "\r")) else text


def generate_file(fmt: str, title: str, content: str | list[dict]) -> tuple[bytes, str, str]:
    text = _text(content)
    title = title.strip()[:160] or "AZIZ AI"
    mime = {
        "pdf": "application/pdf", "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "csv": "text/csv; charset=utf-8", "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "txt": "text/plain; charset=utf-8", "md": "text/markdown; charset=utf-8",
    }[fmt]
    if fmt in {"txt", "md"}:
        data = (f"# {title}\n\n" if fmt == "md" else f"{title}\n\n") + text
        return data.encode("utf-8"), mime, safe_filename(title, fmt)
    output = io.BytesIO()
    if fmt == "csv":
        rows = content if isinstance(content, list) else [[line] for line in text.splitlines()]
        if rows and isinstance(rows[0], dict):
            buffer = io.StringIO()
            writer = csv.DictWriter(buffer, fieldnames=list(rows[0].keys()), extrasaction="ignore")
            writer.writeheader(); writer.writerows([{key: _safe_cell(value) for key, value in row.items()} for row in rows])
            return buffer.getvalue().encode("utf-8-sig"), mime, safe_filename(title, fmt)
        buffer = io.StringIO()
        writer = csv.writer(buffer); writer.writerows([[_safe_cell(value) for value in row] if isinstance(row, (list, tuple)) else [_safe_cell(row)] for row in rows])
        return buffer.getvalue().encode("utf-8-sig"), mime, safe_filename(title, fmt)
    if fmt == "xlsx":
        from openpyxl import Workbook
        workbook = Workbook(); sheet = workbook.active; sheet.title = "AZIZ AI"; sheet.append([title])
        if isinstance(content, list) and content and isinstance(content[0], dict):
            sheet.append(list(content[0].keys()))
            for row in content[:10_000]: sheet.append([_safe_cell(value) for value in row.values()])
        else:
            for line in text.splitlines()[:10_000]: sheet.append([_safe_cell(line)])
        workbook.save(output)
    elif fmt == "docx":
        from docx import Document
        document = Document(); document.add_heading(title, 0)
        for line in text.splitlines()[:20_000]:
            if line.startswith("### "): document.add_heading(line[4:], level=2)
            elif line.startswith("## "): document.add_heading(line[3:], level=1)
            elif line.strip(): document.add_paragraph(line[:10_000])
        document.save(output)
    elif fmt == "pdf":
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.lib.units import mm
        from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer
        from xml.sax.saxutils import escape
        doc = SimpleDocTemplate(output, pagesize=A4, rightMargin=20*mm, leftMargin=20*mm, topMargin=18*mm, bottomMargin=18*mm)
        styles = getSampleStyleSheet()
        story = [Paragraph(escape(title), styles["Title"]), Spacer(1, 8)]
        for line in text.splitlines()[:20_000]:
            if line.strip(): story.append(Paragraph(escape(line[:4000]), styles["BodyText"]))
            else: story.append(Spacer(1, 5))
        doc.build(story)
    return output.getvalue(), mime, safe_filename(title, fmt)
