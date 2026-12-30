"""Turns an uploaded PDF, Word or text file into plain text. Never crashes: every bad file has a clear message."""
import io
import re
import zipfile
from collections import Counter

from docx import Document
from docx.table import Table
from pypdf import PdfReader

from .splitter import MARKER, _is_heading, starts_with_heading

MAX_BYTES = 5 * 1024 * 1024
MAX_CHARS = 40_000
MAX_PAGES = 300
MAX_UNZIPPED = 50 * 1024 * 1024

# The same words as frontend/src/lib/file.ts.
MESSAGES = {
    "type": "Upload a .pdf, .docx or .txt file. Save yours in one of these formats first, or paste the text.",
    "size": "This file is over 5 MB. Upload a smaller one, or paste the text.",
    "scan": "This PDF is a scan, so it has no text we can read. Upload a text PDF or paste the text.",
    "password": "This file is password-protected. Remove the password and try again.",
    "damaged": "We could not open this file. It may be damaged. Try saving it again.",
    "empty": "This file has no text in it. Choose another file or paste the text.",
    "long": "This contract is over 40,000 characters. Upload a shorter one or paste the part you need.",
}
PAGE_NUMBER = re.compile(r"^[-\u2013\s]*(?:page\s*)?\d{1,4}(?:\s*(?:of|/)\s*\d{1,4})?[-\u2013\s]*$", re.I)
LIST_ITEM = re.compile(r"^(?:\([a-z0-9]{1,4}\)|[a-z][.)]|\d+(?:\.\d+)+\.?|[\u2022\u25cf\-])\s+\S", re.I)
OLE_HEADER = b"\xd0\xcf\x11\xe0"  # A password-protected Word file is wrapped in this format


class FileError(Exception):
    def __init__(self, code: str):
        super().__init__(MESSAGES[code])
        self.status = 413 if code == "size" else 422


def clean_text(text: str) -> str:
    """Drops characters a database or a model cannot take."""
    text = text.replace("\r\n", "\n").replace("\r", "\n").encode("utf-8", "ignore").decode("utf-8")
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", "", text)


def extract_text(filename: str, data: bytes) -> str:
    if len(data) > MAX_BYTES:
        raise FileError("size")
    if not data.strip():
        raise FileError("empty")
    extension = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    if extension not in ("pdf", "docx", "txt"):
        raise FileError("type")
    kind = _kind(data)
    if extension != kind:
        if extension == "docx" and data.startswith(OLE_HEADER):
            raise FileError("password")
        # Another known format under the wrong name is a wrong type. Anything else is a broken file.
        raise FileError("type" if extension == "txt" or kind in ("pdf", "docx") else "damaged")
    text = clean_text({"pdf": _pdf, "docx": _docx, "txt": _txt}[kind](data)).strip()
    if not text:
        raise FileError("empty")
    if len(text) > MAX_CHARS:
        raise FileError("long")
    return text


def _kind(data: bytes) -> str | None:
    if b"%PDF-" in data[:1024]:
        return "pdf"
    if data.startswith(b"PK"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as z:
                return "docx" if "word/document.xml" in z.namelist() else None
        except Exception:
            return None
    if data.startswith((b"\xff\xfe", b"\xfe\xff")):
        return "txt"
    return None if b"\x00" in data else "txt"


def _txt(data: bytes) -> str:
    encodings = ("utf-16",) if data.startswith((b"\xff\xfe", b"\xfe\xff")) else ("utf-8-sig", "cp1252")
    for encoding in encodings:
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise FileError("damaged")


def _docx(data: bytes) -> str:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            if sum(i.file_size for i in z.infolist()) > MAX_UNZIPPED:
                raise FileError("long")
        parts = []
        for block in Document(io.BytesIO(data)).iter_inner_content():
            if isinstance(block, Table):
                parts += [" | ".join(dict.fromkeys(c.text.strip() for c in row.cells)) for row in block.rows]
            else:
                parts.append(block.text)
        return "\n\n".join(p.strip() for p in parts if p.strip())
    except FileError:
        raise
    except Exception:
        raise FileError("damaged") from None


def _pdf(data: bytes) -> str:
    try:
        reader = PdfReader(io.BytesIO(data))
        if reader.is_encrypted and not reader.decrypt(""):
            raise FileError("password")
        if len(reader.pages) > MAX_PAGES:
            raise FileError("long")
        pages, size = [], 0
        for page in reader.pages:
            pages.append([line.strip() for line in (page.extract_text() or "").splitlines()])
            size += sum(map(len, pages[-1]))
            if size > MAX_CHARS * 3:
                raise FileError("long")
        if not pages:
            raise FileError("damaged")
        if not size:
            has_picture = any("/XObject" in (p.get("/Resources") or {}) for p in reader.pages)
            raise FileError("scan" if has_picture else "empty")
    except FileError:
        raise
    except Exception:
        raise FileError("damaged") from None
    return join_lines(remove_page_furniture(pages))


def remove_page_furniture(pages: list[list[str]]) -> list[str]:
    """Drops page numbers and lines that repeat at the top or bottom of most pages."""
    pages = [[line for line in page] for page in pages]

    def edges(page: list[str]) -> list[int]:
        filled = [i for i, line in enumerate(page) if line]
        return sorted({*filled[:2], *filled[-2:]})

    def shape(line: str) -> str:
        # "Acme, page 1 of 9" and "Acme, page 2 of 9" are the same footer. A numbered clause is never folded.
        return line if MARKER.match(line) else re.sub(r"\d+", "#", line).lower()

    seen = Counter(s for page in pages for s in {shape(page[i]) for i in edges(page)})
    needed = max(2, -(-len(pages) * 6 // 10))
    lines: list[str] = []
    for page in pages:
        drop = {i for i in edges(page) if PAGE_NUMBER.match(page[i]) or seen[shape(page[i])] >= needed}
        lines += [line for i, line in enumerate(page) if i not in drop]
    return lines


def join_lines(lines: list[str]) -> str:
    """Joins lines broken by the page layout, and keeps a break before each clause, heading and list item."""
    blocks: list[str] = []
    fresh = True  # The next line starts a new block
    widest = max((len(line) for line in lines), default=0)
    for line in lines:
        if not line:
            # A blank line inside a sentence is only a page break.
            fresh = fresh or not blocks or blocks[-1][-1] in ".:;!?" or _is_heading(blocks[-1])
            continue
        after_end = not blocks or fresh or blocks[-1][-1] in ".:;!?"
        starts = fresh or MARKER.match(line) or LIST_ITEM.match(line) or (
            after_end and (_is_heading(line) or starts_with_heading(line)))
        if starts:
            blocks.append(line)
        else:
            blocks[-1] += ("" if blocks[-1].endswith("-") else " ") + line
        # A heading, or a short line that ends a sentence, closes the block.
        fresh = (_is_heading(line) and bool(starts)) or (line[-1] in ".:;!?" and len(line) < 0.7 * widest)
    return "\n\n".join(blocks)
