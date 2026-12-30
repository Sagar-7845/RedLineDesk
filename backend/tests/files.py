"""Builds small PDF and Word files for the upload tests."""
import io

from docx import Document
from pypdf import PdfReader, PdfWriter


def pdf(pages: list[list[str]], picture=False) -> bytes:
    """A plain PDF with one text line per list item. picture=True adds an image and no text, like a scan."""
    objects = ["<< /Type /Catalog /Pages 2 0 R >>", None, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
               "<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 "
               "/Length 1 >>\nstream\n0\nendstream"]
    kids = []
    for lines in pages:
        text = "\n".join(f"({line.replace(chr(92), chr(92) * 2).replace('(', chr(92) + '(').replace(')', chr(92) + ')')}) Tj T*"
                         for line in lines)
        body = "q 500 0 0 700 50 50 cm /Im0 Do Q" if picture else f"BT /F1 10 Tf 14 TL 50 780 Td\n{text}\nET"
        objects.append(f"<< /Length {len(body)} >>\nstream\n{body}\nendstream")
        resources = "/XObject << /Im0 4 0 R >>" if picture else "/Font << /F1 3 0 R >>"
        objects.append(f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << {resources} >> "
                       f"/Contents {len(objects)} 0 R >>")
        kids.append(f"{len(objects)} 0 R")
    objects[1] = f"<< /Type /Pages /Kids [{' '.join(kids)}] /Count {len(kids)} >>"
    out, offsets = "%PDF-1.4\n", []
    for number, obj in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n{obj}\nendobj\n"
    table = "".join(f"{o:010d} 00000 n \n" for o in offsets)
    out += (f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n{table}trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
            f"startxref\n{len(out)}\n%%EOF\n")
    return out.encode("latin-1")


def locked(data: bytes, password: str, algorithm="AES-256") -> bytes:
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(data)))
    writer.encrypt(user_password=password, owner_password="owner", algorithm=algorithm)
    out = io.BytesIO()
    writer.write(out)
    return out.getvalue()


def docx(paragraphs: list[str], table: list[list[str]] | None = None) -> bytes:
    document = Document()
    for p in paragraphs:
        document.add_paragraph(p)
    if table:
        grid = document.add_table(len(table), len(table[0]))
        for r, row in enumerate(table):
            for c, value in enumerate(row):
                grid.cell(r, c).text = value
    out = io.BytesIO()
    document.save(out)
    return out.getvalue()
