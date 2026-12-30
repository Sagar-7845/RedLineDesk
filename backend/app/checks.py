"""Plain Python text checks: is the quote real, and does a rewrite add anything new?"""
import re

from .playbook import PLACEHOLDER
from .splitter import MARKER

QUOTES = str.maketrans({"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"', "`": "'"})
DASHES = re.compile("[\u2010\u2011\u2012\u2013\u2014\u2212]")

ONES = {w: i for i, w in enumerate("one two three four five six seven eight nine".split(), 1)}
TEENS = {w: i for i, w in enumerate(
    "ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(), 10)}
TENS = {w: i * 10 for i, w in enumerate("twenty thirty forty fifty sixty seventy eighty ninety".split(), 2)}

# Words that may open a sentence without being a name.
SENTENCE_STARTERS = set("""a an the any all each every either neither both no none not nothing non if when where
whether while upon on in at by for from to with without within unless until except subject such this that these
those it its they their as after before during following notwithstanding provided however otherwise further
furthermore additionally accordingly thereafter there and or but nor so other only once""".split())


def normalise(text: str) -> str:
    text = DASHES.sub("-", text.translate(QUOTES))
    return re.sub(r"\s+", " ", text).strip().lower()


def quote_is_real(quote: str, clause_text: str) -> bool:
    """A quote shortened with "..." is real only if every part is in the clause, in the same order."""
    parts = [p.strip() for p in re.split(r"\.{3,}|\u2026|\[\s*(?:\.{3,}|\u2026)\s*\]", normalise(quote))]
    parts = [p for p in parts if p]
    clause, position = normalise(clause_text), 0
    for part in parts:
        found = clause.find(part, position)
        if found < 0:
            return False
        position = found + len(part)
    return bool(parts)


def same_words(a: str, b: str) -> bool:
    """Whether one quote holds the other. A shortened quote is compared part by part."""
    parts_a, parts_b = ([p.strip(" .,;") for p in re.split(r"\.{3,}|\u2026", normalise(q)) if p.strip(" .,;")]
                        for q in (a, b))
    return any(x in y or y in x for x in parts_a for y in parts_b)


def tidy(proposed: str, original: str) -> str:
    """Models like fancy dashes and spaces. Keep the vendor's characters, so the redline shows real edits only."""
    proposed = re.sub("[\u00a0\u202f\u2009]", " ", proposed.strip())
    proposed = re.sub("[\u2010\u2011]", "-", proposed)
    if not re.search("[\u2018\u2019]", original):
        proposed = re.sub("[\u2018\u2019]", "'", proposed)
    if not re.search("[\u201c\u201d]", original):
        proposed = re.sub("[\u201c\u201d]", '"', proposed)
    return proposed


def numbers_in(text: str) -> set[float]:
    """Numbers as digits or words, so "thirty (30)" and "30" are the same. A lone "one" is not a number here."""
    found = {float(n.replace(",", "")) for n in re.findall(r"\d+(?:,\d{3})*(?:\.\d+)?", text)}
    words = re.findall(r"[a-z]+", text.lower())
    i = 0
    while i < len(words):
        value, used = _number_at(words, i)
        if used and words[i + used: i + used + 1] == ["hundred"]:
            value, used = value * 100, used + 1
            skip = 1 if words[i + used: i + used + 1] == ["and"] else 0
            rest, more = _number_at(words, i + used + skip)
            if more:
                value, used = value + rest, used + skip + more
        if used and value > 1:
            found.add(float(value))
        i += used or 1
    return found


def _number_at(words: list[str], i: int) -> tuple[int, int]:
    word = words[i] if i < len(words) else ""
    if word in TENS:
        unit = ONES.get(words[i + 1], 0) if i + 1 < len(words) else 0
        return TENS[word] + unit, 2 if unit else 1
    value = ONES.get(word) or TEENS.get(word)
    return (value, 1) if value else (0, 0)


def supported(name: str, value, text: str) -> bool:
    """Whether the clause has words behind a fact. Models sometimes report a figure or a promise that is not there."""
    if name == "renewal_penalty_free":
        return bool(re.search(r"penalt|\bfees?\b|charge|\bcosts?\b|\bfree\b|liabilit", text, re.I))
    units = {"cap_months": {"year": 12}}.get(name, {"week": 7, "month": 30, "year": 365})
    if name != "cap_months" and not name.endswith("_days"):
        return True
    numbers = numbers_in(text)
    return value in numbers or any(
        re.search(unit, text, re.I) and (value == size or value / size in numbers) for unit, size in units.items())


def new_names(proposed: str, allowed_text: str) -> list[str]:
    """Capitalised words that appear nowhere in the contract or the rule, in the order found."""
    known = {w.lower() for w in re.findall(r"[^\W\d_]+", allowed_text)}
    letters = [c for c in proposed if c.isalpha()]
    # In an all-capitals clause every word looks like a name, so capitals prove nothing there.
    shouting = sum(c.isupper() for c in letters) > 0.6 * max(len(letters), 1)
    found = []
    for m in re.finditer(r"[^\W\d_]+", proposed):
        word = m[0]
        if word in ("A", "I") or not word[0].isupper() or word.lower() in known or word in found:
            continue
        if shouting and word.isupper():
            continue
        before = proposed[: m.start()].rstrip(" \t\"'(\u201c\u2018")
        if (not before or before[-1] in ".:;!?\n") and word.lower() in SENTENCE_STARTERS:
            continue
        found.append(word)
    return found


def figures_in(text: str) -> set[float]:
    """Numbers in the wording itself. Clause number 2 must not make "2 days" look like it was there before."""
    return numbers_in(MARKER.sub(" ", text))


def additions(proposed: str, contract: str, rule_texts: list[str], placeholder_allowed: bool) -> list[str]:
    """Numbers, names and places in the rewrite that come from neither the contract nor the rule."""
    if placeholder_allowed:
        proposed = proposed.replace(PLACEHOLDER, " ")
    allowed = "\n".join([contract, *rule_texts])
    problems = [f"the number {n:g}" for n in sorted(figures_in(proposed) - figures_in(allowed))]
    if not placeholder_allowed and PLACEHOLDER in proposed:
        problems.append("a blank for the jurisdiction, which this clause does not need")
        proposed = proposed.replace(PLACEHOLDER, " ")
    return problems + [f'the name or term "{w}"' for w in new_names(proposed, allowed)]
