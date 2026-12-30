import typing

import pytest

from app.llm import LLMError
from app.models import TrapKind
from app.pipeline import TRAP_QUESTION, run_review
from app.playbook import load_playbook

from fakes import FakeLLM, critic_clause, draft_clause, read_clause, reading, trap

RULES = load_playbook()
INTRO = 'SERVICES AGREEMENT\n\nThis Agreement is entered into between Acme Ltd. ("Vendor") and Zycus Inc. ("Customer").\n\n'
END = "1. Term. Either party may terminate upon 60 days' notice, if Vendor agrees."
SAFE = "2. Notices. Notices must be in writing."
END_READ = read_clause("1", reading("termination_notice", "terminate upon 60 days' notice", termination_notice_days=60))


def review(first=(), second=(), text=INTRO + END + "\n\n" + SAFE, read=END_READ, events=None, **more):
    llm = FakeLLM(Reader=[[read, read_clause("2")]], Second_Reader=[[read, read_clause("2")]],
                  Meaning_Reader=[[{"clause_id": "1", "traps": list(first)}, {"clause_id": "2", "traps": list(second)}]], **more)
    return run_review(text, llm, RULES, ("big", "small"), events.append if events is not None else None), llm


@pytest.mark.parametrize("kind", typing.get_args(TrapKind))
def test_every_kind_is_kept(kind):
    clause = review([trap(kind, "if Vendor agrees")])[0].clauses[0]
    assert [t.kind for t in clause.traps] == [kind]


def test_numbers_pass_but_the_trap_needs_a_person():
    events = []
    result, llm = review([trap(quote="if Vendor agrees", rule_id="termination_notice")], events=events)
    clause, safe = result.clauses
    assert clause.findings[0].verdict == "pass" and clause.findings[0].status == "compliant"
    assert (clause.status, clause.severity, clause.question) == ("needs_you", "negotiate", TRAP_QUESTION)
    assert clause.proposed_text is None and clause.original_text == END
    assert (safe.status, safe.traps, safe.question) == ("not_covered", [], None)
    assert next(c["model"] for c in llm.calls if c["agent"] == "Meaning Reader") == "big"
    done = [e.step for e in events if e.status != "running"]
    assert done.index("Check playbook") < done.index("Meaning Reader") < done.index("Drafter")


def test_a_safe_clause_stays_compliant():
    assert review()[0].clauses[0].status == "compliant"


def test_an_invented_quote_is_dropped():
    clause = review([trap(quote="if Vendor's board agrees")])[0].clauses[0]
    assert clause.traps == [] and clause.status == "compliant"


@pytest.mark.parametrize("words,kept", [
    ("and Vendor shall confirm it", "and Vendor shall confirm it"), ("within 5 days", None), ("within 2 days", None),
    ("if Globex agrees", None), ("if Vendor agrees", None), ("  ", None)])
def test_safer_words_may_not_add_a_number_or_name(words, kept):
    clause = review([trap(quote="if Vendor agrees", safer_words=words)])[0].clauses[0]
    assert len(clause.traps) == 1 and clause.traps[0].safer_words == kept


def test_a_trap_is_not_listed_again_as_an_uncovered_term():
    read = {**END_READ, "uncovered_terms": [{"quote": "if Vendor agrees", "why_it_matters": "w"}]}
    assert len(review(read=read)[0].clauses[0].uncovered_terms) == 1
    assert review([trap(quote="if Vendor agrees")], read=read)[0].clauses[0].uncovered_terms == []


def test_severity_follows_the_related_rule_and_a_clause_without_a_rule_can_have_a_trap():
    clause = review(second=[trap(quote="must be in writing", rule_id="data_ownership")])[0].clauses[1]
    assert (clause.status, clause.severity, clause.findings) == ("needs_you", "escalate", [])
    assert review(second=[trap(quote="must be in writing")])[0].clauses[1].severity == "negotiate"


def test_at_most_three_and_no_repeats():
    quotes = ["if Vendor agrees", "If vendor agrees", "Either party", "60 days' notice", "may terminate"]
    clause = review([trap(quote=q) for q in quotes])[0].clauses[0]
    assert [t.quote for t in clause.traps] == ["if Vendor agrees", "Either party", "60 days' notice"]


def test_the_draft_stays_the_same_and_both_questions_are_asked():
    pay = "1. Payment. Customer shall pay within 15 days, as Vendor decides."
    fixed = pay.replace("15", "30")
    read = read_clause("1", reading("payment_terms", "within 15 days", payment_periods_days=[15]))
    more = dict(text=INTRO + pay + "\n\n" + SAFE, read=read)
    models = lambda: dict(Drafter=[[draft_clause("1", fixed)]],  # noqa: E731
                          Critic=[[critic_clause("1", reading("payment_terms", "x", payment_periods_days=[30]))]])
    plain = review(**more, **models())[0].clauses[0]
    trapped = review([trap(quote="as Vendor decides", safer_words="as both parties agree")], **more, **models())[0].clauses[0]
    assert plain.status == "suggested" and trapped.status == "needs_you" and trapped.severity == "escalate"
    assert plain.proposed_text == trapped.proposed_text == fixed
    law = "1. Law. The laws of Vendor's home apply, as Vendor decides."
    read = read_clause("1", reading("governing_law", "laws of Vendor's home", law_basis="zycus_side"))
    clause = review([trap(quote="as Vendor decides")], text=INTRO + law + "\n\n" + SAFE, read=read)[0].clauses[0]
    assert clause.question == f"{RULES['governing_law'].human_question} {TRAP_QUESTION}"


def test_a_failed_finding_is_not_repeated_as_a_trap():
    pay = "1. Payment. Customer shall pay within 15 days, as Vendor decides."
    fixed = pay.replace("15", "30")
    read = read_clause("1", reading("payment_terms", "Customer shall pay within 15 days", payment_periods_days=[15]))
    again = [trap(quote="shall pay within 15 days"), trap(quote="Customer ... within 15 days")]
    result, llm = review(again, text=INTRO + pay + "\n\n" + SAFE, read=read, Drafter=[[draft_clause("1", fixed)]],
                         Critic=[[critic_clause("1", reading("payment_terms", "x", payment_periods_days=[30]))]])
    assert result.clauses[0].traps == [] and result.clauses[0].status == "suggested"
    asked = next(c["user"] for c in llm.calls if c["agent"] == "Meaning Reader")
    assert "Already reported in clause 1: The shortest payment period is 15 days." in asked


def test_a_failed_or_incomplete_answer_fails_the_review():
    for answer, why in ((LLMError("The Meaning Reader step failed."), "step failed"),
                        ([{"clause_id": "1", "traps": []}], "skipped")):
        llm = FakeLLM(Reader=[[END_READ, read_clause("2")]], Second_Reader=[[END_READ, read_clause("2")]], Meaning_Reader=[answer])
        with pytest.raises(LLMError, match=why):
            run_review(INTRO + END + "\n\n" + SAFE, llm, RULES, ("big", "small"))


def test_long_contracts_are_read_in_batches():
    text = INTRO + "\n\n".join(f"{i}. Notices. " + "Words here. " * 400 for i in (1, 2))
    llm = FakeLLM(Reader=[[read_clause("1"), read_clause("2")]], Second_Reader=[[read_clause("1"), read_clause("2")]])
    run_review(text, llm, RULES, ("big", "small"))
    assert llm.count("Meaning Reader") == 2
