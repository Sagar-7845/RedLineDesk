import pytest

from app.extract import MESSAGES, FileError, extract_text
from app.splitter import split_clauses

from files import docx, locked, pdf

ONE = ["SERVICES AGREEMENT", 'This Agreement is entered into between Acme Ltd. ("Vendor") and Zycus Inc.', '("Customer").',
       "1. Payment. Customer shall pay all invoiced amounts within", "30 days of receipt, or later if both parties",
       "agree in writing.", "2. Notices. Notices must be in writing."]


def problem(name, data):
    with pytest.raises(FileError) as e:
        extract_text(name, data)
    return next(k for k, v in MESSAGES.items() if v == str(e.value))


def test_normal_pdf_joins_broken_lines():
    split = split_clauses(extract_text("a.pdf", pdf([ONE])))
    assert [c.text for c in split.clauses] == [
        "1. Payment. Customer shall pay all invoiced amounts within 30 days of receipt, or later if both parties "
        "agree in writing.", "2. Notices. Notices must be in writing."]
    assert split.title == "SERVICES AGREEMENT" and 'Zycus Inc. ("Customer").' in split.preamble


def test_multi_page_pdf_drops_headers_footers_and_page_numbers():
    head = "Acme Confidential"
    pages = [[head, "SERVICES AGREEMENT", "1. Payment. Customer shall pay within 30 days of", "Acme agreement page 1 of 3", "1"],
             [head, "receipt of the invoice.", "2. Term. The term is", "Acme agreement page 2 of 3", "2"],
             [head, "12 months from the start.", "3. Notices. Notices must be in writing.", "Acme agreement page 3 of 3", "3"]]
    text = extract_text("a.pdf", pdf(pages))
    assert "Confidential" not in text and "page" not in text
    assert [c.text for c in split_clauses(text).clauses] == [
        "1. Payment. Customer shall pay within 30 days of receipt of the invoice.",
        "2. Term. The term is 12 months from the start.", "3. Notices. Notices must be in writing."]


def test_repeated_words_inside_the_page_are_kept():
    pages = [["1. Fees. Pay.", "a", "Same line.", "b", "c"], ["2. Term. Stay.", "d", "Same line.", "e", "f"]]
    assert extract_text("a.pdf", pdf(pages)).count("Same line.") == 2


def test_pdf_without_numbers_splits_by_headings():
    lines = ["SERVICES AGREEMENT", "This Agreement is entered into between Acme Ltd. and Zycus Inc. today.",
             "Payment Terms", "Customer shall pay all invoiced amounts within", "30 days.", "Governing Law", "The law of the place applies."]
    split = split_clauses(extract_text("a.pdf", pdf([lines])))
    assert [c.heading for c in split.clauses] == ["Payment Terms", "Governing Law"]


def test_bad_pdfs():
    good = pdf([ONE])
    assert problem("a.pdf", pdf([[], []], picture=True)) == "scan"
    assert problem("a.pdf", locked(good, "secret")) == "password"
    assert problem("a.pdf", locked(good, "secret", "RC4-128")) == "password"
    assert problem("a.pdf", b"%PDF-1.4 broken") == "damaged"
    assert problem("a.pdf", good[:300]) == "damaged"
    assert problem("a.pdf", b"\x00\x01\x02 not a pdf") == "damaged"
    assert problem("a.pdf", pdf([[]])) == "empty"
    assert problem("a.pdf", pdf([["word " * 20] * 50] * 12)) == "long"


def test_pdf_that_only_blocks_printing_can_be_read():
    assert "1. Payment." in extract_text("a.pdf", locked(pdf([ONE]), ""))


def test_word_and_text():
    data = docx(["SERVICES AGREEMENT", "1. Payment. Pay in 30 days."], [["Fee", "100"]])
    assert extract_text("A.DOCX", data) == "SERVICES AGREEMENT\n\n1. Payment. Pay in 30 days.\n\nFee | 100"
    assert extract_text("a.txt", "\ufeffPay in 30 days \u2013 always.\r\nOK\x00".replace("\x00", "").encode()) == "Pay in 30 days \u2013 always.\nOK"
    assert extract_text("a.txt", "Pay \u2013 now".encode("cp1252")) == "Pay \u2013 now"
    assert extract_text("a.txt", "Pay now".encode("utf-16")) == "Pay now"


def test_bad_word_and_text():
    good = docx(["Pay."])
    assert problem("a.docx", good[:200]) == "damaged"
    assert problem("a.docx", b"\xd0\xcf\x11\xe0 locked") == "password"
    assert problem("a.docx", docx([])) == "empty"
    assert problem("a.txt", b"  \n ") == "empty"
    assert problem("a.txt", b"") == "empty"
    assert problem("a.txt", b"a" * 40_001) == "long"
    assert problem("a.txt", b"a" * (5 * 1024 * 1024 + 1)) == "size"


def test_the_content_must_match_the_name():
    assert problem("a.txt", pdf([ONE])) == "type"
    assert problem("a.pdf", docx(["Pay."])) == "type"
    assert problem("a.exe", b"hello") == "type"
    assert problem("noname", b"hello") == "type"
