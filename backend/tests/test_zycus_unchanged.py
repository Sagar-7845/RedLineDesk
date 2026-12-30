"""The Zycus playbook must behave exactly as it did before custom playbooks: same prompts, schemas and result."""
import hashlib
import json

from app.config import ROOT
from app.llm import strict_schema
from app.pipeline import run_review
from app.playbook import load_playbook

from fakes import FakeLLM, critic_clause, draft_clause, read_clause, reading, trap

BEFORE = "406118d935498a5c25aabbeb9f473b6fde5bdbf476bee9593fdda331a67c6b17"


def test_prompts_schemas_and_result_are_the_same_as_before():
    text = (ROOT / "backend/data/samples/northwind.txt").read_text(encoding="utf-8")
    read = [read_clause("1", reading("termination_notice", "upon 7 days' written notice", termination_notice_days=7)),
            read_clause("2", reading("payment_terms", "within 15 days of receipt", payment_periods_days=[15])),
            read_clause("3", reading("liability_cap", "THE THREE (3) MONTHS PRECEDING", cap_months=3.0)),
            read_clause("4"), read_clause("5", reading("data_ownership", "shall be owned by Vendor", data_owner="vendor")),
            read_clause("6", reading("governing_law", "the laws of the jurisdiction", law_basis="vendor_home")),
            read_clause("7", terms=[("using reasonable care", "It sets the standard.")]), read_clause("8")]
    drafts = [draft_clause(i, f"{i}. Changed wording {i}.") for i in ("1", "2", "3", "5", "6")]
    critics = [critic_clause(i, changes=[("Something else.", None)]) for i in ("1", "2", "3", "5", "6")]
    traps = [{"clause_id": str(i), "traps": []} for i in range(1, 9)]
    traps[6]["traps"] = [trap("weak_promise", "using reasonable care", rule_id="data_ownership")]
    llm = FakeLLM(Reader=[read], Second_Reader=[read], Meaning_Reader=[traps], Drafter=[drafts] * 2, Critic=[critics] * 2)
    schemas = {}
    ask = llm.complete

    def complete(**kw):
        schemas[kw["agent"]] = strict_schema(kw["schema"])
        return ask(**kw)
    llm.complete = complete
    result = run_review(text, llm, load_playbook(), ("big", "small"))
    calls = sorted(json.dumps(c, sort_keys=True) for c in llm.calls)
    everything = json.dumps([calls, schemas, result.model_dump()], sort_keys=True)
    assert len(calls) == 7
    assert hashlib.sha256(everything.encode()).hexdigest() == BEFORE
