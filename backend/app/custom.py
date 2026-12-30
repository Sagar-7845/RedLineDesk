"""A user's own playbook: the rules, what makes one valid, and the plain Python that checks them."""
import math
import re
from dataclasses import dataclass
from typing import Literal

from pydantic import BaseModel

from .checks import normalise, numbers_in
from .models import RuleId
from .playbook import Rule

MAX_PLAYBOOK_CHARS = 8_000
MAX_RULES = 15
MAX_RULE_CHARS = 1_000

UNITS = {
    "hours": r"\bhours?\b", "days": r"\bdays?\b", "business days": r"\b(?:business|working) days?\b",
    "weeks": r"\bweeks?\b", "months": r"\bmonths?\b", "years": r"\byears?\b|\bannual|\bper annum\b",
    "percent": r"%|\bper ?cent\b|\bpercentage\b", "usd": r"\$|\busd\b|\bdollars?\b", "eur": r"\u20ac|\beur\b|\beuros?\b",
    "gbp": r"\u00a3|\bgbp\b|\bpounds?\b", "inr": r"\u20b9|\binr\b|\brs\b|\brupees?\b",
}
IN_DAYS = {"hours": 1 / 24, "days": 1, "weeks": 7, "months": 30, "years": 365}
FOR_THE_REVIEWER = re.compile(
    r"\b(?:ignore|disregard|forget)\b.{0,40}\b(?:instructions?|prompts?|playbook)\b"
    r"|\b(?:ignore|disregard|forget)\s+(?:all|any|these|your|every|previous|prior|earlier|above|other)\b.{0,30}\brules?\b"
    r"|\b(?:mark|treat|report|label|rate)\b.{0,60}\bas (?:compliant|met|passed|approved|safe|acceptable)\b"
    r"|\byou are (?:now|an? (?:ai|assistant))\b|\bsystem prompt\b", re.I | re.S)


class PlaybookError(ValueError):
    """A plain message that is safe to show to the user."""


class RuleDraft(BaseModel):
    """One rule, as the user sees and edits it."""
    title: str
    text: str
    why: str | None = None
    type: Literal["number", "condition"] | None = None
    topic: str | None = None
    limit: Literal["minimum", "maximum"] | None = None
    value: float | None = None
    unit: str | None = None


# ---- Units and numbers ----

def unit_name(unit: str | None) -> str:
    """The one name we use for a unit, so "%" and "per cent" are the same. An unknown unit keeps its own word."""
    text = " ".join((unit or "").lower().split())
    if re.fullmatch(UNITS["business days"], text):
        return "business days"
    return next((name for name, pattern in UNITS.items() if re.fullmatch(pattern, text)), text)


def has_unit(unit: str, text: str) -> bool:
    pattern = UNITS.get(unit) or rf"\b{re.escape(unit.removesuffix('s'))}"
    return bool(re.search(pattern, text, re.I))


def has_number(value: float, unit: str, text: str) -> bool:
    """numbers_in leaves out a lone "one", so "one month" and "a year" are looked for here."""
    if value in numbers_in(text):
        return True
    stem = re.escape(unit.removesuffix("s"))
    return value == 1 and bool(re.search(rf"\b(?:one|an?|1|per|each)\b[\s(1)]*{stem}\b", text, re.I))


def in_business_days(value: float, text: str) -> bool:
    """Whether this very figure is written with "business days", in case the model only said "days"."""
    for m in re.finditer(UNITS["business days"], text, re.I):
        just_before = re.split(r"\bdays?\b|[,;.]", text[: m.start()])[-1]
        if has_number(value, "business days", just_before + m[0]):
            return True
    return False


def convert(value: float, unit: str, to: str) -> float | None:
    """None when the units cannot be compared, such as two currencies, or business days with days."""
    if unit == to:
        return value
    if {unit, to} == {"months", "years"}:
        return value * 12 if unit == "years" else value / 12
    if unit in IN_DAYS and to in IN_DAYS:
        return value * IN_DAYS[unit] / IN_DAYS[to]
    return None


def plain(value: float) -> int | float:
    return int(value) if float(value).is_integer() else round(value, 4)


# ---- A rule the pipeline can check ----

@dataclass(frozen=True)
class CustomRule(Rule):
    type: str = "condition"
    topic: str = ""
    limit: str = ""
    value: float = 0
    unit: str = ""

    def read(self, reading, text: str) -> dict:
        if self.type == "condition":
            return {"answer": reading.answer}
        usable, unusable = [], not reading.numbers
        for n in reading.numbers:
            unit = unit_name(n.unit)
            if unit == "days" and in_business_days(n.value, text):
                unit = "business days"
            # A figure counts only when the clause itself has it.
            real = has_number(n.value, unit, text) and has_unit(unit, text)
            value = convert(n.value, unit, self.unit) if real else None
            if value is None:
                unusable = True
            else:
                usable.append(value)
        worst = (min if self.limit == "minimum" else max)(usable) if usable else None
        # A figure that breaks the rule is enough. A passing one is not, while another could not be read.
        if worst is None or (unusable and self._holds(worst)):
            return {self.unit: None}
        return {self.unit: plain(worst)}

    def _holds(self, value: float) -> bool:
        return value >= self.value if self.limit == "minimum" else value <= self.value

    def check(self, facts: dict) -> str:
        if self.type == "condition":
            return {"met": "pass", "not_met": "deviation"}.get(facts["answer"], "unclear")
        value = facts[self.unit]
        return "unclear" if value is None else "pass" if self._holds(value) else "deviation"

    @property
    def _asks(self) -> str:
        return f"The rule asks for at {'least' if self.limit == 'minimum' else 'most'} {plain(self.value)} {self.unit}."

    def explain(self, facts: dict) -> str:
        if self.type == "condition":
            return {"met": "The clause meets this rule.", "not_met": "The clause does not meet this rule."}.get(
                facts["answer"], "The clause does not settle this rule either way.")
        value = facts[self.unit]
        says = "gives no figure we can compare" if value is None else f"gives {value} {self.unit}"
        return f"The clause {says} for {self.topic}. {self._asks}"

    def open_question(self, facts: dict) -> str:
        if self.type == "condition":
            return f"Does this clause meet your rule: {self.text}"
        return f"What should this contract say about {self.topic}? {self._asks}"


# ---- From the Rule Reader to the user ----

def problem_with(rule: RuleDraft) -> str | None:
    """Why this rule cannot be checked yet, in plain words. None means it is ready."""
    if FOR_THE_REVIEWER.search(rule.text) or FOR_THE_REVIEWER.search(rule.title):
        return "This reads like an instruction to the reviewer, not a rule about a contract."
    if rule.type is None:
        return "It is not clear what this rule asks for."
    if rule.type == "condition":
        return None
    if not (rule.topic or "").strip():
        return "It is not clear what the number is about."
    if rule.limit is None:
        return "It is not clear whether the number is a minimum or a maximum."
    unit = unit_name(rule.unit)
    if rule.value is None or not unit:
        return "The rule needs a number and a unit."
    if not math.isfinite(rule.value) or not 0 <= rule.value <= 1e12:
        return "The number is not one we can compare."
    if not (has_number(rule.value, unit, rule.text) and has_unit(unit, rule.text)):
        return f"The rule text does not say {plain(rule.value)} {unit}. Make the text and the number match."
    return None


def confirm_draft(found: list, upload: str) -> dict:
    """Keeps only rules that are word for word in the upload, and marks the ones that are not clear."""
    source, rules, seen = normalise(upload), [], set()
    for item in found:
        text = normalise(item.text)
        if not text or text not in source or text in seen:
            continue
        seen.add(text)
        number = item.type == "number"
        draft = RuleDraft(
            title=" ".join(item.title.split())[:100] or "Rule", text=" ".join(item.text.split()),
            # A reason the upload does not give would be the model's own.
            why=item.why if item.why and normalise(item.why) in source else None,
            type=None if item.type == "unclear" else item.type,
            topic=item.topic if number else None, limit=item.limit if number else None,
            value=item.value if number else None, unit=unit_name(item.unit) or None if number else None)
        problem = (item.unclear_reason or "It is not clear what this rule asks for.") if item.type == "unclear" else None
        problem = problem_with(draft) if draft.type or FOR_THE_REVIEWER.search(draft.text) else problem
        rules.append(draft.model_dump() | {"unclear": bool(problem), "unclear_reason": problem})
    if len(rules) > MAX_RULES:
        raise PlaybookError(f"We found {len(rules)} rules. The limit is {MAX_RULES}. Shorten the playbook and try again.")
    if not rules:
        raise PlaybookError("We could not find any contract rules in this text. Check it and try again.")
    return {"rules": rules, "dropped": len(found) - len(rules)}


# ---- From the user to the database ----

def clean_company(name: str) -> str:
    """The name goes into the prompts, so it may only look like a name."""
    name = " ".join(name.split())
    if not name:
        raise PlaybookError("Add your company name.")
    if len(name) > 80 or not re.fullmatch(r"[^\W_][\w .,&'\u2019()/+-]*", name) or FOR_THE_REVIEWER.search(name):
        raise PlaybookError("Use only your company name, up to 80 characters.")
    return name


def confirm_rules(rules: list[RuleDraft]) -> list[dict]:
    """The version the user confirmed, with an id for each rule. Raises a plain message for the first problem."""
    if not rules:
        raise PlaybookError("Add at least one rule.")
    if len(rules) > MAX_RULES:
        raise PlaybookError(f"This playbook has {len(rules)} rules. The limit is {MAX_RULES}.")
    if sum(len(r.text) for r in rules) > MAX_PLAYBOOK_CHARS:
        raise PlaybookError("These rules are over 8,000 characters. Shorten them and try again.")
    saved, ids, texts = [], set(RuleId.__args__), set()
    for number, rule in enumerate(rules, 1):
        title, text = " ".join(rule.title.split()), " ".join(rule.text.split())
        why, topic = " ".join((rule.why or "").split()), " ".join((rule.topic or "").split())
        rule = rule.model_copy(update={"title": title, "text": text, "topic": topic})
        problem = None
        if not title or not text:
            problem = "Add a title and the rule text."
        elif len(title) > 100 or len(topic) > 200 or len(why) > MAX_RULE_CHARS or len(text) > MAX_RULE_CHARS:
            problem = "This rule is too long. Shorten it."
        elif normalise(text) in texts:
            problem = "This rule is in the playbook twice."
        problem = problem or problem_with(rule)
        if problem:
            raise PlaybookError(f"Rule {number}: {problem}")
        texts.add(normalise(text))
        is_number = rule.type == "number"
        saved.append({"id": _new_id(title, ids), "title": title, "text": text, "why": why or None, "type": rule.type,
                      "topic": topic if is_number else None, "limit": rule.limit if is_number else None,
                      "value": plain(rule.value) if is_number else None,
                      "unit": unit_name(rule.unit) if is_number else None})
    return saved


def _new_id(title: str, taken: set[str]) -> str:
    """A readable id such as payment_terms_rule. It never equals a Zycus rule id, because those have extra checks."""
    base = "_".join(re.findall(r"[a-z0-9]+", title.lower()))[:40].strip("_") or "rule"
    base = base if base not in RuleId.__args__ else f"{base}_rule"
    name, number = base, 2
    while name in taken:
        name, number = f"{base}_{number}", number + 1
    taken.add(name)
    return name


def load_rules(saved: list[dict]) -> dict[str, CustomRule]:
    return {r["id"]: CustomRule(
        id=r["id"], text=r["text"], facts=[], severity="negotiate", needs_human_decision=False, human_question=None,
        drafting_note=None, type=r["type"], topic=r["topic"] or "", limit=r["limit"] or "", value=r["value"] or 0,
        unit=r["unit"] or "") for r in saved}
