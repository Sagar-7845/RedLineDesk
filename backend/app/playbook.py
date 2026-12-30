"""The playbook rules, and the plain Python that compares extracted facts with them."""
import json
from dataclasses import dataclass
from pathlib import Path

from .config import PLAYBOOK_PATH

PLACEHOLDER = "[JURISDICTION TO BE CHOSEN BY REVIEWER]"
WORSE = {"pass": 0, "unclear": 1, "deviation": 2}


@dataclass(frozen=True)
class Rule:
    id: str
    text: str
    facts: list[str]
    severity: str
    needs_human_decision: bool
    human_question: str | None
    drafting_note: str | None

    # How this rule is read, compared and explained. A custom rule has its own versions of these.
    def read(self, reading, text: str) -> dict:
        from .checks import supported  # checks imports this module
        return {name: value if value is not None and supported(name, value, text) else None
                for name, value in reading.facts(self.facts).items()}

    def check(self, facts: dict) -> str:
        results = [FACT_TESTS[name](facts[name]) for name in self.facts]
        if False in results:
            return "deviation"
        return "unclear" if None in results else "pass"

    def explain(self, facts: dict) -> str:
        """What the clause says. The rule itself is shown beside it."""
        return " ".join(MISSING[n][0] if facts[n] is None else SAYS[n](facts[n]) for n in self.facts)

    def open_question(self, facts: dict) -> str:
        """The question to ask when a needed fact is missing or cannot be judged."""
        return " ".join(MISSING[n][1] for n in self.facts if FACT_TESTS[n](facts[n]) is None)


def _at_least_30(value):
    return None if value is None else value >= 30


# One test per fact. True passes, False fails, None means the contract does not say.
FACT_TESTS = {
    "termination_notice_days": _at_least_30,
    "renewal_notice_days": _at_least_30,
    "payment_days": _at_least_30,
    "renewal_penalty_free": lambda v: v,
    "cap_months": lambda v: None if v is None else v == 12,
    "data_owner": lambda v: None if v is None else v == "zycus_side",
    "indemnity": lambda v: None if v is None else v == "mutual",
    "law_basis": lambda v: {"neutral": True, "zycus_side": True, "vendor_home": False}.get(v),
}

SAYS = {
    "termination_notice_days": lambda v: f"The clause gives {v} days' notice to terminate for convenience.",
    "renewal_notice_days": lambda v: f"The clause asks for {v} days' notice to stop the renewal.",
    "payment_days": lambda v: f"The shortest payment period is {v} days.",
    "renewal_penalty_free": lambda v: "Renewal can be declined without a penalty." if v
    else "Declining the renewal carries a penalty.",
    "cap_months": lambda v: f"The liability cap is {v:g} months of fees.",
    "data_owner": lambda v: {"zycus_side": "Zycus or its customer owns all the data.",
                             "vendor": "The vendor owns the data.",
                             "split": "Ownership of the data is split with the vendor."}[v],
    "indemnity": lambda v: {"mutual": "Both parties indemnify each other on the same terms.",
                            "customer_only": "Only the customer gives an indemnity.",
                            "vendor_only": "Only the vendor gives an indemnity.",
                            "unequal": "Both parties give an indemnity, but on unequal terms."}[v],
    "law_basis": lambda v: {"neutral": "The governing law is neutral.",
                            "zycus_side": "The governing law is on Zycus's side.",
                            "vendor_home": "The governing law is the vendor's home law.",
                            "other": "The contract names a place, but not whose side it is on."}[v],
}

MISSING = {
    "termination_notice_days": ("The clause gives no number of days for termination notice.",
                                "How many days' notice should be required to terminate for convenience?"),
    "renewal_notice_days": ("The clause gives no number of days for renewal notice.",
                            "How many days' notice should be required to stop the renewal?"),
    "payment_days": ("The clause gives no number of days for payment.",
                     "How many days should Zycus have to pay?"),
    "renewal_penalty_free": ("The clause does not say whether renewal can be declined without a penalty.",
                             "Can Zycus decline the renewal without a penalty?"),
    "cap_months": ("The clause does not state a cap in months of fees.",
                   "What liability cap should this contract have?"),
    "data_owner": ("The clause does not say who owns the data.", "Who should own the data?"),
    "indemnity": ("The clause does not say who indemnifies whom.", "Who should indemnify whom?"),
    "law_basis": ("The clause does not say which law applies.", "Which law should this contract use?"),
}


def load_playbook(path: Path = PLAYBOOK_PATH) -> dict[str, Rule]:
    raw = json.loads(path.read_text(encoding="utf-8"))
    rules = {}
    for r in raw["rules"]:
        unknown = [f for f in r["facts"] if f not in FACT_TESTS]
        if unknown:
            raise ValueError(f"Rule {r['id']} uses facts with no check in code: {unknown}")
        rules[r["id"]] = Rule(r["id"], r["rule"], r["facts"], r["severity"],
                              r["needs_human_decision"], r["human_question"], r["drafting_note"])
    return rules


def check(rule: Rule, facts: dict) -> str:
    return rule.check(facts)


def explain(rule: Rule, facts: dict) -> str:
    return rule.explain(facts)


def open_question(rule: Rule, facts: dict) -> str:
    return rule.open_question(facts)
