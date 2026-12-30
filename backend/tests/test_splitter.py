import pytest

from app.config import ROOT
from app.splitter import split_clauses

INTRO = 'SERVICES AGREEMENT\n\nThis Agreement is entered into between Acme Ltd. ("Vendor") and Zycus Inc. ("Customer").\n\n'


def ids(text):
    return [c.clause_id for c in split_clauses(text).clauses]


@pytest.mark.parametrize("one,two", [("1. ", "2. "), ("1) ", "2) "), ("Section 1 ", "Section 2 "), ("SECTION 1: ", "SECTION 2: ")])
def test_numbering_styles(one, two):
    result = split_clauses(f"{INTRO}{one}Term. It lasts a year.\n\n{two}Fees. Pay on time.")
    assert [c.clause_id for c in result.clauses] == ["1", "2"]
    assert [c.heading for c in result.clauses] == ["Term", "Fees"]
    assert result.title == "SERVICES AGREEMENT"
    assert result.preamble.endswith('("Customer").')


def test_numbers_inside_sentences_do_not_split():
    text = (INTRO + "1. Fees. Interest accrues at\n2.5% per month for\n12 months, or 3. months.\n\n"
            "2. Term. Notice is\n30. That is all.\n\n3. General. Done.")
    assert ids(text) == ["1", "2", "3"]


def test_list_inside_a_clause_and_a_deleted_clause():
    text = INTRO + "1. Duties. Vendor shall:\n1) work\n2) report\n3) stop\n\n2. Fees. Pay.\n\n4. Law. Yes."
    assert ids(text) == ["1", "2", "4"]


def test_contents_page_is_not_the_contract():
    text = "SERVICES AGREEMENT\n\n1. Term\n2. Fees\n\n1. Term. It lasts for one full year from the start.\n\n2. Fees. Pay on time."
    assert "one full year" in split_clauses(text).clauses[0].text


@pytest.mark.parametrize("name", ["northwind", "clean", "tricky", "hidden"])
def test_samples_keep_exact_text(name):
    text = (ROOT / f"backend/data/samples/{name}.txt").read_text(encoding="utf-8")
    clauses = split_clauses(text).clauses
    assert len(clauses) == {"northwind": 8, "clean": 4, "tricky": 5, "hidden": 6}[name]
    assert all(text[c.start:c.end] == c.text for c in clauses)
    covered = split_clauses(text).preamble + "".join(c.text for c in clauses)
    assert "".join(covered.split()) == "".join(text.split())


def test_headings_when_there_are_no_numbers():
    result = split_clauses(INTRO + "Payment Terms\nPay in 45 days.\n\nGOVERNING LAW\n\nThe law of the place applies.")
    assert [c.heading for c in result.clauses] == ["Payment Terms", "GOVERNING LAW"]
    assert "Pay in 45 days." in result.clauses[0].text
    assert "entered into" in result.preamble


def test_headings_on_the_same_line_as_the_clause():
    result = split_clauses(INTRO + "Term. Either party may leave.\nFees and Payment. Customer pays Acme Ltd. in 45 days.\n"
                                   "Acme Ltd. shall send invoices.")
    assert [c.heading for c in result.clauses] == ["Term", "Fees and Payment"]
    assert result.clauses[1].text.endswith("shall send invoices.") and "entered into" in result.preamble


def test_first_heading_can_be_a_real_clause():
    result = split_clauses("Payment\n\nPay in 5 days.\n\nLiability\n\nNo cap applies.")
    assert [c.heading for c in result.clauses] == ["Payment", "Liability"]


def test_paragraphs_when_there_are_no_headings():
    result = split_clauses(INTRO + "Customer pays in 45 days.\n\nEither party may end this on 60 days' notice.")
    assert [c.text for c in result.clauses] == ["Customer pays in 45 days.", "Either party may end this on 60 days' notice."]


def test_one_paragraph_and_empty():
    assert ids("Customer pays in 45 days.") == ["1"]
    assert ids("  \n ") == []
