"""Splits a contract into clauses. Plain Python: every clause is an exact slice of the text."""
import re
from dataclasses import dataclass

MARKER = re.compile(
    r"^[ \t]*(?:(?P<word>section|clause|article)[ \t]+(?P<wn>\d{1,3})(?:[.:)]|(?=\s))"
    r"|(?P<n>\d{1,3})(?P<sep>[.)])(?=[ \t]+\S))",
    re.IGNORECASE | re.MULTILINE,
)
OPENING = re.compile(r"\b(entered into|by and between|is made|is between|between .+ and )\b", re.I | re.S)
TITLE_WORDS = re.compile(r"\b(agreement|contract|terms|addendum|order|statement of work)\b", re.I)
# A heading on the same line as its clause: "Fees and Payment. Customer shall pay..."
RUN_IN = re.compile(r"^[ \t]*([^.:\n]{3,60})[.:][ \t]+(?=[\"'\u201c(]?[A-Z])\S", re.M)
SMALL_WORDS = {"and", "or", "of", "the", "to", "for", "in", "on", "a", "an", "by", "with"}
LONGEST_PREAMBLE = 2500  # more text than this before "1." means the numbers are not the clauses


@dataclass(frozen=True)
class Clause:
    clause_id: str
    heading: str
    text: str
    start: int
    end: int


@dataclass(frozen=True)
class SplitContract:
    title: str
    preamble: str
    clauses: list[Clause]


def split_clauses(text: str) -> SplitContract:
    starts = _numbered(text)
    if starts and len(text[: starts[0][0]].strip()) <= LONGEST_PREAMBLE:
        first = starts[0][0]
    else:
        starts, first = _headings(text) or _paragraphs(text)
    preamble = text[:first].strip()
    clauses = []
    for i, (start, clause_id, heading) in enumerate(starts):
        limit = starts[i + 1][0] if i + 1 < len(starts) else len(text)
        body = text[start:limit].rstrip()
        clauses.append(Clause(clause_id, heading or _heading_of(body), body, start, start + len(body)))
    title = (preamble or text.strip()).split("\n", 1)[0].strip()[:120]
    return SplitContract(title, preamble, clauses)


def _numbered(text: str):
    """Follow one numbering style upward from 1, so lists and wrapped lines inside a clause do not split it."""
    marks = []
    for m in MARKER.finditer(text):
        style = (m["word"] or m["sep"]).lower()
        start = m.start() + len(m[0]) - len(m[0].lstrip())
        marks.append((start, int(m["wn"] or m["n"]), style))

    chains = []
    for i, (_, number, style) in enumerate(marks):
        if number != 1:
            continue
        chain = [marks[i]]
        for mark in marks[i + 1:]:
            # A small gap is allowed, because a deleted clause leaves one.
            if mark[2] == style and chain[-1][1] < mark[1] <= chain[-1][1] + 3:
                chain.append(mark)
        if len(chain) > 1:
            chains.append(chain)
    if not chains:
        return []

    best = chains[0]
    for later in chains[1:]:
        if len(later) >= len(best) and _is_contents_list(text, best):
            best = later
    return [(start, str(number), None) for start, number, _ in best]


def _is_contents_list(text: str, chain) -> bool:
    return all("\n" not in text[a[0]:b[0]].strip() and b[0] - a[0] < 90 for a, b in zip(chain, chain[1:]))


def _blocks(text: str):
    """(start, block) for each run of text between blank lines."""
    return [(m.start(), m[0]) for m in re.finditer(r"\S(?:.|\n(?![ \t]*\n))*", text)]


def starts_with_heading(line: str) -> bool:
    m = RUN_IN.match(line)
    return bool(m and _is_heading(m[1]))


def _is_heading(line: str) -> bool:
    line = line.strip()
    words = re.findall(r"[^\W\d_]+", line)
    if not words or len(line) > 80 or len(words) > 10 or line[-1] in ".,;":
        return False
    return line.isupper() or all(w[0].isupper() or w.lower() in SMALL_WORDS for w in words)


def _headings(text: str):
    run_in = {m.start(1): m[1].strip() for m in RUN_IN.finditer(text) if _is_heading(m[1])}
    found = dict(run_in)
    for start, block in _blocks(text):
        line = block.split("\n", 1)[0]
        if _is_heading(line):
            found[start] = line.strip().rstrip(":")
    found = sorted(found.items())
    if found and not text[: found[0][0]].strip() and found[0][0] not in run_in:
        # The first heading is the title, unless it already opens a real clause.
        body = text[found[0][0] + len(found[0][1]): found[1][0] if len(found) > 1 else len(text)]
        if not body.strip() or OPENING.search(body) or TITLE_WORDS.search(found[0][1]):
            found = found[1:]
    if len(found) < 2:
        return None
    return [(s, str(i), h) for i, (s, h) in enumerate(found, 1)], found[0][0]


def _paragraphs(text: str):
    blocks = _blocks(text)
    skip = 0
    if len(blocks) > 1 and _is_heading(blocks[0][1]):
        skip = 1
    if len(blocks) > skip + 1 and OPENING.search(blocks[skip][1][:400]):
        skip += 1
    kept = blocks[skip:]
    return [(s, str(i), f"Paragraph {i}") for i, (s, _) in enumerate(kept, 1)], kept[0][0] if kept else 0


def _heading_of(body: str) -> str:
    rest = MARKER.sub("", body, count=1).strip(" \t\n.:-")
    line = rest.split("\n", 1)[0]
    heading = re.split(r"[.:](?:\s|$)", line, maxsplit=1)[0].strip()
    return heading if len(heading) <= 80 else heading[:77].rsplit(" ", 1)[0] + "..."
