"""The LangGraph pipeline. Models read and write; every decision here is plain Python."""
import threading
import time
from collections.abc import Callable
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Literal, TypedDict

from langgraph.graph import END, START, StateGraph

from . import agents
from .agents import DraftJob, Problem
from .checks import additions, figures_in, normalise, quote_is_real, same_words, tidy
from .custom_agents import CustomAgents
from .llm import LLMError
from .models import (Check, ClauseResult, CriticClause, Finding, ReaderClause, ReviewResult,
                     RuleFacts, RuleNotFound, Trap, TrapAnswer, UncoveredTerm)
from .playbook import PLACEHOLDER, WORSE, Rule, check, explain, open_question
from .splitter import SplitContract, split_clauses

MAX_ATTEMPTS = 2
MAX_TRAPS = 3
TRAP_QUESTION = "This wording may work against Zycus. How do you want to handle it?"


# ---- Progress ----

@dataclass(frozen=True)
class StepEvent:
    step: str
    status: Literal["running", "done", "failed", "skipped"]
    batch: int = 1
    batch_count: int = 1
    attempt: int = 1
    model: str | None = None
    tokens: int = 0
    result: str = ""
    started_at: str = ""
    ended_at: str | None = None
    duration_ms: int | None = None


class Reporter:
    """Sends one event when a step starts and one when it ends. The Readers run at once, so it locks."""

    def __init__(self, callback: Callable[[StepEvent], None] | None):
        self._callback = callback or (lambda event: None)
        self._lock = threading.Lock()

    def send(self, event: StepEvent) -> None:
        with self._lock:
            self._callback(event)

    @contextmanager
    def step(self, step: str, batch: int = 1, batch_count: int = 1, model: str | None = None, attempt: int = 1):
        base = dict(step=step, batch=batch, batch_count=batch_count, attempt=attempt)
        started, clock = _now(), time.monotonic()
        info = {"model": model, "tokens": 0, "result": ""}
        self.send(StepEvent(**base, status="running", model=model, started_at=started))

        def finish(status):
            self.send(StepEvent(**base, **info, status=status, started_at=started, ended_at=_now(),
                                duration_ms=round((time.monotonic() - clock) * 1000)))
        try:
            yield info.update
        except Exception as e:
            info["result"] = str(e) if isinstance(e, LLMError) else "Unexpected error"
            finish("failed")
            raise
        finish("done")


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


# ---- State ----

@dataclass
class Match:
    """One rule matched to one clause, before routing."""
    clause_id: str
    rule: Rule
    verdict: str
    facts: dict
    quote: str
    facts_a: dict | None
    facts_b: dict | None


@dataclass
class Recheck:
    by_rule: dict[str, str] = field(default_factory=dict)
    whole_clause: list[str] = field(default_factory=list)
    self_checked: bool = False  # The Drafter's own model did the checking

    def failures(self) -> list[str]:
        return [*self.by_rule.values(), *self.whole_clause]


class State(TypedDict, total=False):
    text: str
    contract: SplitContract
    readings_a: dict[str, ReaderClause]
    readings_b: dict[str, ReaderClause]
    models_a: dict[str, str]
    models_b: dict[str, str]
    matches: list[Match]
    traps: dict[str, list[TrapAnswer]]
    attempt: int
    drafts: dict[str, str]
    to_check: list[str]
    critiques: dict[str, CriticClause]
    drafted_by: dict[str, str]
    checked_by: dict[str, str]
    rechecks: dict[str, Recheck]
    result: ReviewResult


# ---- Decisions ----

def pick_reading(rule: Rule, answer: ReaderClause | CriticClause, text: str) -> tuple[RuleFacts, dict, str] | None:
    """A model may list one rule twice in a clause. The worst reading counts, then the shortest payment period.
    A fact with nothing behind it in the text is treated as missing."""
    options = []
    for reading in answer.readings:
        if reading.rule_id != rule.id:
            continue
        facts = rule.read(reading, text)
        if not getattr(reading, "quote", "").strip() and all(v is None for v in facts.values()):
            continue  # No words and no facts: the model reported nothing.
        options.append((reading, facts, check(rule, facts)))
    if not options:
        return None
    return min(options, key=lambda o: (-WORSE[o[2]], o[1].get("payment_days") or 0))


def match_rules(contract: SplitContract, a: dict, b: dict, rules: dict[str, Rule]) -> list[Match]:
    matches = []
    for clause in contract.clauses:
        for rule in rules.values():
            pick_a = pick_reading(rule, a[clause.clause_id], clause.text)
            pick_b = pick_reading(rule, b[clause.clause_id], clause.text)
            found = [p for p in (pick_a, pick_b) if p]
            if not found:
                continue
            reading, facts, verdict = max(found, key=lambda p: WORSE[p[2]])  # The first Reader wins a tie.
            matches.append(Match(clause.clause_id, rule, verdict, facts, reading.quote,
                                 pick_a and pick_a[1], pick_b and pick_b[1]))
    return matches


def indemnity_problems(critique: CriticClause) -> list[str]:
    """Calling a clause mutual is not enough: both promises must be there, each for that party's own acts."""
    promises = {(i.promised_by, i.triggered_by_acts_of) for i in critique.indemnities}
    problems = [f"The rewrite makes the {by} indemnify for acts of {'both parties' if acts == 'both' else 'the ' + acts}. "
                "Each party should answer for its own acts." for by, acts in sorted(promises) if by != acts]
    if {by for by, _ in promises} != {"customer", "vendor"}:
        problems.append("The rewrite does not clearly have an indemnity from both parties.")
    return problems


def recheck_clause(contract_text: str, proposed: str, matches: list[Match], critique: CriticClause,
                   rules: dict[str, Rule]) -> Recheck:
    out = Recheck()
    being_fixed = {m.rule.id for m in matches if m.verdict != "pass"}
    matched = {m.rule.id: m for m in matches}
    for rule in rules.values():
        pick = pick_reading(rule, critique, proposed)
        known = matched.get(rule.id)
        if rule.id == "governing_law" and known and PLACEHOLDER in proposed:
            # The place is left blank on purpose, so only the vendor's home law still fails.
            if pick and pick[2] == "deviation":
                out.by_rule[rule.id] = explain(rule, pick[1])
            continue
        if known and not pick:
            message = f"The rewrite no longer has a term for this rule: {rule.text}"
        elif pick and pick[2] != "pass" and (known or pick[2] == "deviation"):
            message = f"The rewrite does not meet this rule: {rule.text} {explain(rule, pick[1])}"
        else:
            continue
        if known and known.verdict != "pass":
            out.by_rule[rule.id] = message
        else:
            out.whole_clause.append(message)  # The rewrite broke something that was fine before.
    rule_texts = [m.rule.text for m in matches if m.verdict != "pass"]
    new = additions(proposed, contract_text, rule_texts, "governing_law" in matched)
    if new:
        out.whole_clause.append(f"The rewrite adds {', '.join(new)}, found in neither the contract nor the rule.")
    if "indemnification" in being_fixed:
        out.whole_clause += indemnity_problems(critique)
    out.whole_clause += [f"The rewrite also changes something the rule did not need: {c.change}"
                         for c in critique.changes if c.needed_by not in being_fixed]
    return out


def four_checks(match: Match, clause_text: str, same_model: bool, recheck: Recheck | None) -> list[Check]:
    real = quote_is_real(match.quote, clause_text)
    if same_model:
        agree, detail = False, "Both readings came from the same model, so they are not independent."
    elif match.facts_a is None or match.facts_b is None:
        agree, detail = False, "Only one Reader found this rule in the clause."
    else:
        agree = match.facts_a == match.facts_b
        detail = "Both Readers found the same facts." if agree else "The two Readers found different facts."

    if match.rule.needs_human_decision:
        clear, why = False, "The playbook leaves this rule to a person."
    elif match.verdict == "unclear":
        clear, why = False, "The clause does not give a fact this rule needs."
    else:
        clear, why = True, "The clause gives every fact this rule needs."

    failures = []
    if recheck and match.verdict != "pass":
        own = recheck.by_rule.get(match.rule.id)
        failures = ([own] if own else []) + recheck.whole_clause
        if recheck.self_checked:
            failures.append("The rewrite was checked by the same model that wrote it, so the check is not independent.")
    if match.verdict == "pass":
        holds = "No rewrite is needed for this rule."
    elif failures:
        holds = " ".join(failures)
    elif match.rule.id == "governing_law":
        holds = "The place is left blank for the reviewer. Nothing else changed."
    else:
        holds = "The new wording passes the rule and changes nothing else."
    return [
        Check(name="Quote is real", passed=real,
              detail="The quote is in the clause." if real else "The quoted words are not in the clause."),
        Check(name="Readers agree", passed=agree, detail=detail),
        Check(name="Rule is clear", passed=clear, detail=why),
        Check(name="Rewrite holds", passed=not failures, detail=holds),
    ]


def finding_status(match: Match, checks: list[Check]) -> str:
    if match.rule.needs_human_decision or match.verdict == "unclear" or not all(c.passed for c in checks):
        return "needs_you"
    return "compliant" if match.verdict == "pass" else "suggested"


def question_for(match: Match, checks: list[Check]) -> str:
    if match.rule.needs_human_decision:
        return match.rule.human_question
    if match.verdict == "unclear":
        return open_question(match.rule, match.facts)
    failed = {c.name: c for c in checks if not c.passed}
    if "Quote is real" in failed:
        return f"We could not find the quoted words in this clause. What does it say on this rule: {match.rule.text}"
    if "Readers agree" in failed:
        return f"{failed['Readers agree'].detail} What does this clause say on this rule: {match.rule.text}"
    return f"{failed['Rewrite holds'].detail} Is the draft wording acceptable?"


def merge_terms(clause_text: str, covered: list[str], *answers: ReaderClause) -> list[UncoveredTerm]:
    """Terms from both Readers, once each. Drops a term that is not in the clause, or that a finding or trap already quotes."""
    kept: list[UncoveredTerm] = []
    for term in (t for a in answers for t in a.uncovered_terms):
        quote = normalise(term.quote)
        if not quote_is_real(term.quote, clause_text) or any(quote in normalise(c) for c in covered):
            continue
        if any(quote in normalise(k.quote) or normalise(k.quote) in quote for k in kept):
            continue
        kept.append(UncoveredTerm(quote=term.quote, why_it_matters=term.why_it_matters))
    return kept


def keep_traps(clause_text: str, contract_text: str, traps: list[TrapAnswer], rules: dict[str, Rule],
               failed_quotes: list[str]) -> list[Trap]:
    """Drops a trap whose quote is not in the clause or repeats a failed playbook finding, and safer words that bring in a new number or name."""
    kept: list[Trap] = []
    for trap in traps:
        if not quote_is_real(trap.quote, clause_text) or normalise(trap.quote) in {normalise(k.quote) for k in kept}:
            continue
        if any(same_words(trap.quote, quote) for quote in failed_quotes):
            continue
        safer = tidy(trap.safer_words or "", clause_text) or None
        rule_texts = [rules[trap.rule_id].text] if trap.rule_id else []
        # Safer words replace the quote, so they need one continuous quote and must differ from it.
        whole = normalise(trap.quote) in normalise(clause_text)
        if safer and (not whole or normalise(safer) == normalise(trap.quote)
                      or additions(safer, contract_text, rule_texts, False)
                      or figures_in(safer) - figures_in(clause_text)):
            safer = None
        plain = {k: tidy(v, clause_text) for k, v in trap.model_dump().items() if isinstance(v, str)}
        kept.append(Trap(**trap.model_dump() | plain | {"safer_words": safer}))
    return kept[:MAX_TRAPS]


def route_clause(clause, matches, same_model, recheck, proposed, terms, traps, rules, company) -> ClauseResult:
    findings, questions = [], []
    for m in matches:
        checks = four_checks(m, clause.text, same_model, recheck)
        status = finding_status(m, checks)
        if status == "needs_you":
            questions.append(question_for(m, checks))
        findings.append(Finding(rule_id=m.rule.id, rule_text=m.rule.text, verdict=m.verdict, status=status,
                                severity=m.rule.severity, reason=explain(m.rule, m.facts), quote=m.quote,
                                checks=checks, reader_a=m.facts_a, reader_b=m.facts_b))
    statuses = {f.status for f in findings}
    status = next((s for s in ("needs_you", "suggested", "compliant") if s in statuses), "not_covered")
    levels = {f.severity for f in findings if f.status != "compliant"}
    if traps:
        status = "needs_you"
        levels |= {rules[t.rule_id].severity if t.rule_id else "negotiate" for t in traps}
        questions.append(TRAP_QUESTION.replace("Zycus", company.removesuffix(".")))
    severity = next((s for s in ("escalate", "negotiate") if s in levels), None)
    return ClauseResult(clause_id=clause.clause_id, heading=clause.heading, original_text=clause.text,
                        proposed_text=proposed, status=status, severity=severity,
                        question=" ".join(dict.fromkeys(questions)) or None,
                        findings=findings, uncovered_terms=terms, traps=traps)


# ---- Graph ----

def build_graph(llm, rules: dict[str, Rule], models: tuple[str, str], reporter: Reporter, company: str | None = None):
    primary, second = models
    team = CustomAgents(company) if company else agents
    company = company or "Zycus"

    def split(state: State):
        with reporter.step("Split clauses") as done:
            contract = split_clauses(state["text"])
            if not contract.clauses:
                raise LLMError("This contract has no text to review.")
            done(result=f"{len(contract.clauses)} clauses")
        return {"contract": contract}

    def reader(step, model, readings_key, models_key):
        def node(state: State):
            contract = state["contract"]
            readings, used = team.read(llm, reporter, step=step, model=model, preamble=contract.preamble,
                                         clauses=contract.clauses, rules=rules)
            return {readings_key: readings, models_key: used}
        return node

    def check_playbook(state: State):
        with reporter.step("Check playbook") as done:
            matches = match_rules(state["contract"], state["readings_a"], state["readings_b"], rules)
            open_ = sum(m.verdict != "pass" for m in matches)
            done(result=f"{open_} of {len(matches)} rule matches need work")
        return {"matches": matches, "attempt": 0, "drafts": {}, "critiques": {}, "rechecks": {},
                "drafted_by": {}, "checked_by": {}}

    def meaning_reader(state: State):
        contract = state["contract"]
        reported: dict[str, list[str]] = {}
        for m in state["matches"]:
            if m.verdict != "pass":
                reported.setdefault(m.clause_id, []).append(explain(m.rule, m.facts))
        traps = team.find_traps(llm, reporter, model=primary, preamble=contract.preamble,
                                  clauses=contract.clauses, rules=rules, reported=reported)
        if all(m.verdict == "pass" for m in state["matches"]):
            for name in ("Drafter", "Critic", "Recheck"):
                reporter.send(StepEvent(name, "skipped", started_at=_now(), result="Nothing to rewrite"))
        return {"traps": traps}

    def jobs(state: State, only=None) -> list[DraftJob]:
        out = []
        for clause in state["contract"].clauses:
            problems = [Problem(m.rule, explain(m.rule, m.facts)) for m in state["matches"]
                        if m.clause_id == clause.clause_id and m.verdict != "pass"]
            if problems and (only is None or clause.clause_id in only):
                out.append(DraftJob(clause, problems))
        return out

    def drafter(state: State):
        attempt = state["attempt"] + 1
        failed = {cid: r.failures() for cid, r in state["rechecks"].items() if r.failures()}
        work = jobs(state, failed if attempt > 1 else None)
        for job in work:
            if attempt > 1:
                job.previous = state["drafts"][job.clause.clause_id]
                job.previous_failures = failed[job.clause.clause_id]
        texts, wrote = team.draft(llm, reporter, model=primary, attempt=attempt,
                                    preamble=state["contract"].preamble, jobs=work)
        tidied = {j.clause.clause_id: tidy(texts[j.clause.clause_id], j.clause.text) for j in work}
        return {"drafts": state["drafts"] | tidied, "to_check": list(tidied), "attempt": attempt,
                "drafted_by": state["drafted_by"] | wrote}

    def critic(state: State):
        found, checked = team.criticise(llm, reporter, model=second, attempt=state["attempt"],
                                          preamble=state["contract"].preamble, jobs=jobs(state, state["to_check"]),
                                          drafts=state["drafts"], rules=rules)
        return {"critiques": state["critiques"] | found, "checked_by": state["checked_by"] | checked}

    def recheck(state: State):
        with reporter.step("Recheck", attempt=state["attempt"]) as done:
            new = {cid: recheck_clause(state["text"], state["drafts"][cid],
                                       [m for m in state["matches"] if m.clause_id == cid],
                                       state["critiques"][cid], rules)
                   for cid in state["to_check"]}
            for cid, r in new.items():
                r.self_checked = state["drafted_by"][cid] == state["checked_by"][cid]
            bad = sum(bool(r.failures()) for r in new.values())
            done(result=f"{len(new) - bad} of {len(new)} rewrites hold")
        return {"rechecks": state["rechecks"] | new}

    def route(state: State):
        with reporter.step("Route") as done:
            contract, matches = state["contract"], state["matches"]
            clauses = []
            for c in contract.clauses:
                cid = c.clause_id
                a, b = state["readings_a"][cid], state["readings_b"][cid]
                found = [m for m in matches if m.clause_id == cid]
                traps = keep_traps(c.text, state["text"], state["traps"][cid], rules,
                                   [m.quote for m in found if m.verdict != "pass"])
                shown = [m.quote for m in found] + [t.quote for t in traps]
                clauses.append(route_clause(
                    c, found,
                    state["models_a"][cid] == state["models_b"][cid],
                    state["rechecks"].get(cid), state["drafts"].get(cid), merge_terms(c.text, shown, a, b),
                    traps, rules, company))
            seen = {m.rule.id for m in matches}
            result = ReviewResult(
                title=contract.title, preamble=contract.preamble, clauses=clauses,
                rules_not_found=[RuleNotFound(rule_id=r.id, rule_text=r.text)
                                 for r in rules.values() if r.id not in seen])
            count = [c.status for c in clauses].count
            done(result=f"{count('suggested')} suggested, {count('needs_you')} need you")
        return {"result": result}

    def after_check(state: State):
        return "drafter" if any(m.verdict != "pass" for m in state["matches"]) else "route"

    def after_recheck(state: State):
        failed = any(r.failures() for r in state["rechecks"].values())
        return "drafter" if failed and state["attempt"] < MAX_ATTEMPTS else "route"

    graph = StateGraph(State)
    graph.add_node("split", split)
    graph.add_node("reader", reader("Reader", primary, "readings_a", "models_a"))
    graph.add_node("second_reader", reader("Second Reader", second, "readings_b", "models_b"))
    for name, node in (("check_playbook", check_playbook), ("meaning_reader", meaning_reader), ("drafter", drafter), ("critic", critic),
                       ("recheck", recheck), ("route", route)):
        graph.add_node(name, node)
    graph.add_edge(START, "split")
    graph.add_edge("split", "reader")
    graph.add_edge("split", "second_reader")
    graph.add_edge(["reader", "second_reader"], "check_playbook")
    graph.add_edge("check_playbook", "meaning_reader")
    graph.add_conditional_edges("meaning_reader", after_check, ["drafter", "route"])
    graph.add_edge("drafter", "critic")
    graph.add_edge("critic", "recheck")
    graph.add_conditional_edges("recheck", after_recheck, ["drafter", "route"])
    graph.add_edge("route", END)
    return graph.compile()


def run_review(text: str, llm, rules: dict[str, Rule], models: tuple[str, str],
               on_step: Callable[[StepEvent], None] | None = None, company: str | None = None) -> ReviewResult:
    """Runs one review. Raises LLMError with a plain message if any step fails, so nothing partial looks finished.
    company is set only for a custom playbook. Without it, the review uses the Zycus agents."""
    return build_graph(llm, rules, models, Reporter(on_step), company).invoke({"text": text})["result"]
