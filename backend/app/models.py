"""Shapes shared by the pipeline, the API and the frontend."""
from typing import Literal

from pydantic import BaseModel, ConfigDict

Verdict = Literal["pass", "deviation", "unclear"]
Status = Literal["suggested", "needs_you", "compliant", "not_covered"]
Severity = Literal["negotiate", "escalate"]

RuleId = Literal[
    "liability_cap", "termination_notice", "auto_renewal", "data_ownership",
    "indemnification", "payment_terms", "governing_law",
]


# ---- What the pipeline returns ----

class Check(BaseModel):
    name: str
    passed: bool
    detail: str


class Finding(BaseModel):
    rule_id: str
    rule_text: str
    verdict: Verdict
    status: Status
    severity: Severity
    reason: str
    quote: str
    checks: list[Check]
    reader_a: dict | None
    reader_b: dict | None


class UncoveredTerm(BaseModel):
    quote: str
    why_it_matters: str


TrapKind = Literal["hidden_exception", "one_sided_control", "weak_promise", "silence_as_consent", "override",
                   "blocked_right", "narrowed_definition"]


class Trap(BaseModel):
    """Wording that means something other than it seems to. It never changes the contract or the draft."""
    kind: TrapKind
    quote: str
    looks_like: str
    really_means: str
    harm: str
    example: str
    who_benefits: Literal["vendor", "customer", "unclear"]
    safer_words: str | None
    rule_id: str | None


class ClauseResult(BaseModel):
    clause_id: str
    heading: str
    original_text: str
    proposed_text: str | None
    status: Status
    severity: Severity | None
    question: str | None
    findings: list[Finding]
    uncovered_terms: list[UncoveredTerm]
    traps: list[Trap]


class RuleNotFound(BaseModel):
    rule_id: str
    rule_text: str


class ReviewResult(BaseModel):
    title: str
    preamble: str
    clauses: list[ClauseResult]
    rules_not_found: list[RuleNotFound]


# ---- What the models must answer. No defaults: every field is required. ----

class Answer(BaseModel):
    model_config = ConfigDict(extra="forbid")


class RuleFacts(Answer):
    """The Critic's reading: facts only. Leaving the quote out keeps its answer short."""
    rule_id: RuleId
    termination_notice_days: int | None
    renewal_notice_days: int | None
    renewal_penalty_free: bool | None
    payment_periods_days: list[int]
    cap_months: float | None
    data_owner: Literal["zycus_side", "vendor", "split"] | None
    indemnity: Literal["mutual", "customer_only", "vendor_only", "unequal"] | None
    law_basis: Literal["neutral", "zycus_side", "vendor_home", "other"] | None

    def facts(self, names: list[str]) -> dict:
        """The facts one rule needs. Python, not the model, picks the shortest payment period."""
        values = self.model_dump()
        values["payment_days"] = min(self.payment_periods_days, default=None)
        return {name: values[name] for name in names}


class Reading(RuleFacts):
    quote: str


class UncoveredTermAnswer(Answer):
    quote: str
    why_it_matters: str


class ReaderClause(Answer):
    clause_id: str
    readings: list[Reading]
    uncovered_terms: list[UncoveredTermAnswer]


class ReaderAnswer(Answer):
    clauses: list[ReaderClause]


class TrapAnswer(Answer):
    kind: TrapKind
    quote: str
    looks_like: str
    really_means: str
    harm: str
    example: str
    who_benefits: Literal["vendor", "customer", "unclear"]
    safer_words: str | None
    rule_id: RuleId | None


class MeaningClause(Answer):
    clause_id: str
    traps: list[TrapAnswer]


class MeaningAnswer(Answer):
    clauses: list[MeaningClause]


class Edit(Answer):
    rule_id: RuleId
    new_words: str


class DraftClause(Answer):
    clause_id: str
    edits: list[Edit]  # Written before the clause, so the model plans one edit per problem
    proposed_text: str


class DrafterAnswer(Answer):
    clauses: list[DraftClause]


class Change(Answer):
    change: str
    needed_by: RuleId | None


class Indemnity(Answer):
    """One promise to indemnify in the rewrite: who gives it, and whose acts trigger it."""
    promised_by: Literal["customer", "vendor"]
    triggered_by_acts_of: Literal["customer", "vendor", "both"]


class CriticClause(Answer):
    clause_id: str
    readings: list[RuleFacts]
    indemnities: list[Indemnity]
    changes: list[Change]


class CriticAnswer(Answer):
    clauses: list[CriticClause]
