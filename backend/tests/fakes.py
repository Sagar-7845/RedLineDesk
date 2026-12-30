"""A fake model for tests. It answers from a table and goes through the same validation as the real client."""
import re

from app.llm import LLMAnswer, LLMError

EMPTY = dict(termination_notice_days=None, renewal_notice_days=None, renewal_penalty_free=None,
             payment_periods_days=[], cap_months=None, data_owner=None, indemnity=None, law_basis=None)


def reading(rule_id, quote, **facts):
    return {**EMPTY, "rule_id": rule_id, "quote": quote, **facts}


def read_clause(clause_id, *readings, terms=()):
    return {"clause_id": clause_id, "readings": list(readings),
            "uncovered_terms": [{"quote": q, "why_it_matters": w} for q, w in terms]}


def critic_clause(clause_id, *readings, changes=(), indemnities=()):
    return {"clause_id": clause_id, "readings": [{k: v for k, v in r.items() if k != "quote"} for r in readings],
            "indemnities": [dict(zip(("promised_by", "triggered_by_acts_of"), i)) for i in indemnities],
            "changes": [{"change": c, "needed_by": rule} for c, rule in changes]}


def draft_clause(clause_id, text):
    return {"clause_id": clause_id, "edits": [], "proposed_text": text}


def trap(kind="blocked_right", quote="", **changes):
    return {"kind": kind, "quote": quote, "looks_like": "It looks fair.", "really_means": "The vendor decides.",
            "harm": "Zycus could lose time.", "example": "For example, a notice could go unanswered.",
            "who_benefits": "vendor", "safer_words": None, "rule_id": None, **changes}


def no_traps(user):
    """A Meaning Reader answer that finds nothing, for whichever clauses it was sent."""
    return [{"clause_id": i, "traps": []} for i in re.findall(r'"clause_id": "([^"]+)"', user)]


class FakeLLM:
    """answers maps an agent name to a list of answers, one per call. An answer is a list of clauses."""

    def __init__(self, used_model=None, **answers):
        self.answers = {k.replace("_", " "): list(v) for k, v in answers.items()}
        self.used_model = used_model or {}
        self.calls = []

    def complete(self, *, agent, model, system, user, schema, max_tokens, validate=None):
        self.calls.append({"agent": agent, "model": model, "system": system, "user": user})
        if agent == "Meaning Reader" and agent not in self.answers:
            answer = no_traps(user)
        else:
            answer = self.answers[agent].pop(0)
        if isinstance(answer, Exception):
            raise answer
        data = schema.model_validate({"clauses": answer} if isinstance(answer, list) else answer, strict=True)
        if validate:
            try:
                validate(data)
            except ValueError as e:
                raise LLMError(str(e)) from None
        return LLMAnswer(data, self.used_model.get(agent, model), 100)

    def count(self, agent):
        return sum(c["agent"] == agent for c in self.calls)
