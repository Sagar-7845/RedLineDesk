import pytest

from app.checks import additions, numbers_in, quote_is_real, supported, tidy
from app.models import ReaderClause
from app.pipeline import pick_reading
from app.playbook import PLACEHOLDER, check, load_playbook

from fakes import read_clause, reading

RULES = load_playbook()


@pytest.mark.parametrize("days,verdict", [(29, "deviation"), (30, "pass"), (31, "pass"), (None, "unclear")])
@pytest.mark.parametrize("rule_id,facts", [
    ("termination_notice", {"termination_notice_days": None}),
    ("payment_terms", {"payment_days": None}),
    ("auto_renewal", {"renewal_notice_days": None, "renewal_penalty_free": True}),
])
def test_day_limits(rule_id, facts, days, verdict):
    facts = {k: days if v is None else v for k, v in facts.items()}
    assert check(RULES[rule_id], facts) == verdict


@pytest.mark.parametrize("days,free,verdict", [
    (45, None, "unclear"), (45, False, "deviation"), (10, None, "deviation"), (None, False, "deviation")])
def test_renewal_needs_both_facts(days, free, verdict):
    assert check(RULES["auto_renewal"], {"renewal_notice_days": days, "renewal_penalty_free": free}) == verdict


@pytest.mark.parametrize("months,verdict", [(3, "deviation"), (12, "pass"), (24, "deviation"), (None, "unclear")])
def test_liability(months, verdict):
    assert check(RULES["liability_cap"], {"cap_months": months}) == verdict


@pytest.mark.parametrize("rule_id,fact,values", [
    ("data_ownership", "data_owner", {"zycus_side": "pass", "vendor": "deviation", "split": "deviation", None: "unclear"}),
    ("indemnification", "indemnity", {"mutual": "pass", "customer_only": "deviation", "vendor_only": "deviation",
                                      "unequal": "deviation", None: "unclear"}),
    ("governing_law", "law_basis", {"neutral": "pass", "zycus_side": "pass", "vendor_home": "deviation",
                                    "other": "unclear", None: "unclear"}),
])
def test_word_facts(rule_id, fact, values):
    for value, verdict in values.items():
        assert check(RULES[rule_id], {fact: value}) == verdict, value


def test_shortest_payment_period_wins():
    rule = RULES["payment_terms"]
    one = ReaderClause(**read_clause("1", reading("payment_terms", "q", payment_periods_days=[45, 10])))
    two = ReaderClause(**read_clause("1", reading("payment_terms", "q", payment_periods_days=[45]),
                                     reading("payment_terms", "q", payment_periods_days=[20]),
                                     reading("payment_terms", "q", payment_periods_days=[10])))
    assert pick_reading(rule, one, "45 days or 10 days")[1:] == ({"payment_days": 10}, "deviation")
    assert pick_reading(rule, two, "45, 20 or 10 days")[1:] == ({"payment_days": 10}, "deviation")


@pytest.mark.parametrize("name,value,text,ok", [
    ("payment_days", 30, "within thirty (30) days", True),
    ("payment_days", 30, "within one month", True),
    ("payment_days", 60, "within two months", True),
    ("payment_days", 30, "within a reasonable time", False),
    ("cap_months", 12.0, "fees paid in the preceding year", True),
    ("cap_months", 12.0, "fees paid in THREE (3) MONTHS", False),
    ("renewal_penalty_free", True, "may decline renewal on 30 days' notice", False),
    ("renewal_penalty_free", True, "may decline renewal without penalty", True),
    ("data_owner", "vendor", "anything", True),
])
def test_a_fact_needs_words_behind_it(name, value, text, ok):
    assert supported(name, value, text) is ok


def test_quotes():
    clause = "Either party may  terminate upon\n7 days\u2019 written notice \u2013 always."
    assert quote_is_real("either party may terminate upon 7 days' written notice", clause)
    assert quote_is_real("notice - always", clause)
    assert not quote_is_real("Either party may terminate upon 30 days' written notice", clause)
    assert not quote_is_real("  ", clause)


def test_numbers_as_words_and_digits():
    assert numbers_in("thirty (30) days") == {30}
    assert numbers_in("thirty-five days, 2.5%, 1,000 and one party") == {35, 2.5, 1000}
    assert numbers_in("one hundred and twenty days") == {120}


CONTRACT = "Customer shall pay Acme within 15 days. This Agreement is governed by the laws of Vendor's home."


def test_new_number_name_or_place_is_caught():
    rule = ["Payment terms should be Net 30 or longer"]
    assert additions("Customer shall pay within thirty (30) days.", CONTRACT, rule, False) == []
    assert additions("Customer shall pay within 60 days.", CONTRACT, rule, False) == ["the number 60"]
    assert "Delaware" in str(additions("Governed by the laws of Delaware.", CONTRACT, rule, False))
    assert "Delaware" in str(additions("Delaware law governs.", CONTRACT, rule, False))


def test_a_clause_number_does_not_allow_a_new_figure():
    contract = "1. Term. It lasts.\n\n2. Payment. Pay within 30 days."
    assert additions("2. Payment. Pay within 30 days.", contract, [], False) == []
    assert additions("2. Payment. Pay within 2 days.", contract, [], False) == ["the number 2"]


def test_a_blank_such_as_x_days_is_caught():
    assert additions("Customer shall pay within X days.", CONTRACT, [], False) == ['the name or term "X"']
    assert additions("A payment is due.", CONTRACT, [], False) == []


def test_only_the_law_clause_may_have_the_blank():
    text = f"This Agreement is governed by the laws of {PLACEHOLDER}."
    assert additions(text, CONTRACT, [], True) == []
    assert additions(text, CONTRACT, [], False)
    assert additions(text.replace("CHOSEN", "PICKED"), CONTRACT, [], True)


def test_tidy_keeps_the_vendors_characters():
    assert tidy("a 30\u2011day\u202fperiod of Vendor\u2019s", "Vendor's") == "a 30-day period of Vendor's"
    assert tidy("Vendor\u2019s", "Customer\u2019s") == "Vendor\u2019s"


@pytest.mark.parametrize("quote,real", [
    ("Vendor's liability ... shall not exceed the fees", True),
    ("Vendor's liability [\u2026] shall not exceed the fees...", True),
    ("shall not exceed the fees ... Vendor's liability", False),
    ("Vendor's liability ... shall not exceed ten dollars", False),
    ("...", False),
])
def test_a_shortened_quote_needs_every_part_in_order(quote, real):
    assert quote_is_real(quote, "Vendor's liability under this Agreement shall not exceed the fees paid.") is real
