import threading
import time
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from app import db as database
from app.db import DecisionRow, ReviewRow, connect, now
from app.main import create_app
from app.models import CriticAnswer, DrafterAnswer, MeaningAnswer, ReaderAnswer
from app.llm import LLMAnswer, LLMError
from app.playbook import PLACEHOLDER

from fakes import critic_clause, draft_clause, no_traps, read_clause, reading
from files import pdf

TEXT = """SERVICES AGREEMENT

This Agreement is entered into between Acme Ltd. ("Vendor") and Zycus Inc. ("Customer").

1. Payment. Customer shall pay within 15 days.

2. Law. This Agreement is governed by the laws of Vendor's home.

3. Notices. Notices must be in writing."""
PAY_30 = "1. Payment. Customer shall pay within 30 days."
LAW = f"2. Law. This Agreement is governed by the laws of {PLACEHOLDER}."


class Model:
    """Answers by schema, so it works for any number of reviews."""

    def __init__(self):
        self.calls, self.error, self.gate = 0, None, None

    def complete(self, *, agent, model, user, schema, validate=None, **_):
        self.calls += 1
        if self.gate:
            self.gate.wait(10)
        if self.error:
            raise self.error
        read = [read_clause("1", reading("payment_terms", "within 15 days", payment_periods_days=[15])),
                read_clause("2", reading("governing_law", "laws of Vendor's home", law_basis="vendor_home")),
                read_clause("3")]
        clauses = {ReaderAnswer: read, MeaningAnswer: no_traps(user), DrafterAnswer: [draft_clause("1", PAY_30), draft_clause("2", LAW)],
                   CriticAnswer: [critic_clause("1", reading("payment_terms", "x", payment_periods_days=[30])),
                                  critic_clause("2")]}[schema]
        return LLMAnswer(schema.model_validate({"clauses": clauses}), model, 10)


@pytest.fixture
def site(tmp_path):
    url = f"sqlite:///{(tmp_path / 't.db').as_posix()}"
    model = Model()
    app = create_app(url, lambda: (model, ("big", "small")), tmp_path / "no-dist")
    app.state.limiter.enabled = False
    with TestClient(app, raise_server_exceptions=False) as client:
        client.model, client.sessions, client.limiter = model, connect(url), app.state.limiter
        yield client


def start(site, text=TEXT, key=None, **body):
    r = site.post("/api/reviews", json={"title": "Acme", "text": text, **body}, headers={"Idempotency-Key": key} if key else {})
    assert r.status_code == 202, r.text
    return r.json()["id"]


def finished(site, review_id):
    for _ in range(400):
        review = site.get(f"/api/reviews/{review_id}").json()
        if review["status"] in ("done", "failed"):
            return review
        time.sleep(0.01)
    raise AssertionError("the review never ended")


def decide(site, review_id, clause_id, action, final_text=None, answer=None):
    return site.post(f"/api/reviews/{review_id}/clauses/{clause_id}/decision",
                     json={"action": action, "final_text": final_text, "answer": answer})


def decision(site, review_id, clause_id):
    clauses = site.get(f"/api/reviews/{review_id}").json()["clauses"]
    return next(c for c in clauses if c["clause_id"] == clause_id)["decision"]


def test_health_and_samples(site):
    assert site.get("/api/health").json() == {"status": "ok", "database": "ok"}
    samples = site.get("/api/samples").json()
    assert samples[0]["id"] == "northwind" and all(set(s) == {"id", "title", "text"} and s["text"] for s in samples)


def test_playbook_lists_the_rules_for_people(site):
    rules = site.get("/api/playbook").json()
    assert len(rules) == 7
    assert all(set(r) == {"id", "rule", "why", "severity", "needs_human_decision"} for r in rules)
    assert {r["id"] for r in rules if r["needs_human_decision"]} == {"liability_cap", "governing_law"}


def test_a_review_from_start_to_finish(site):
    rid = start(site)
    review = finished(site, rid)
    assert set(review) == {"id", "title", "status", "error", "cached", "steps", "clauses", "finished_at", "preamble",
                           "rules_not_found"}
    assert (review["status"], review["cached"], review["finished_at"]) == ("done", False, None)
    assert [c["status"] for c in review["clauses"]] == ["suggested", "needs_you", "not_covered"]
    assert all(s["status"] == "done" and set(s) == {"name", "status", "duration_ms", "batch", "batch_count"}
               for s in review["steps"])
    assert {s["name"] for s in review["steps"]} >= {"split_clauses", "reader", "second_reader", "check_playbook",
                                                   "meaning_reader", "drafter", "critic", "recheck", "route"}
    assert decide(site, rid, "2", "accept", LAW.replace(PLACEHOLDER, "France"), "France").status_code == 200
    assert decision(site, rid, "2") == {"action": "accept", "final_text": LAW.replace(PLACEHOLDER, "France"), "answer": "France"}
    assert site.post(f"/api/reviews/{rid}/finish").status_code == 200
    assert site.get(f"/api/reviews/{rid}").json()["finished_at"]
    r = decide(site, rid, "2", "undo")
    assert r.status_code == 409 and isinstance(r.json()["detail"], str)


def test_finish_waits_for_every_question(site):
    rid = start(site)
    finished(site, rid)
    assert site.post(f"/api/reviews/{rid}/finish").status_code == 409
    decide(site, rid, "2", "reject")
    decide(site, rid, "2", "undo")
    assert decision(site, rid, "2") is None
    assert site.post(f"/api/reviews/{rid}/finish").status_code == 409
    decide(site, rid, "2", "reject")
    assert site.post(f"/api/reviews/{rid}/finish").status_code == 200
    with site.sessions() as db:
        assert [d.action for d in db.scalars(select(DecisionRow).order_by(DecisionRow.id))] == ["reject", "undo", "reject"]


@pytest.mark.parametrize("clause,action,final,answer,code", [
    ("2", "accept", "Governed by French law.", None, 422),
    ("2", "edit", "Governed by French law.", "  ", 422),
    ("2", "accept", LAW, "France", 422),
    ("2", "edit", LAW.lower(), "France", 422),
    ("2", "accept", None, "France", 422),
    ("2", "escalate", None, None, 422),
    ("2", "escalate", None, "Ask legal", 200),
    ("2", "edit", "Governed by French law.", "France", 200),
    ("1", "accept", None, None, 200),
    ("1", "edit", "  ", None, 422),
    ("1", "sign", None, None, 422),
    ("3", "accept", None, None, 409),
    ("9", "accept", None, None, 404),
])
def test_decision_rules(site, clause, action, final, answer, code):
    rid = start(site)
    finished(site, rid)
    r = decide(site, rid, clause, action, final, answer)
    assert r.status_code == code, r.text
    if code != 200:
        assert isinstance(r.json()["detail"], str)
    elif action == "escalate":
        assert decision(site, rid, "2")["final_text"].endswith("laws of Vendor's home.")
        assert site.post(f"/api/reviews/{rid}/finish").status_code == 200
    elif clause == "1":
        assert decision(site, rid, "1")["final_text"] == PAY_30


def test_saved_result_is_a_copy_without_decisions(site):
    first = start(site)
    finished(site, first)
    decide(site, first, "1", "reject")
    calls = site.model.calls
    second = start(site)
    copy = finished(site, second)
    assert second != first and copy["cached"] and site.model.calls == calls
    assert all(c["decision"] is None for c in copy["clauses"])
    decide(site, second, "1", "accept")
    assert decision(site, first, "1")["action"] == "reject"
    fresh = finished(site, start(site, fresh=True))
    assert not fresh["cached"] and site.model.calls > calls


def test_double_click_starts_one_review(site):
    assert start(site, key="k1") == start(site, key="k1") != start(site, key="k2")
    r = site.post("/api/reviews", json={"title": "x", "text": "Other text."}, headers={"Idempotency-Key": "k1"})
    assert r.status_code == 409


def test_five_reviews_a_minute(site):
    site.limiter.enabled = True
    codes = [site.post("/api/reviews", json={"title": "", "text": TEXT}).status_code for _ in range(6)]
    assert codes == [202] * 5 + [429]
    assert site.get("/api/samples").status_code == 200


def test_failed_review_shows_a_plain_message(site):
    site.model.error = LLMError("The Reader step failed on both models (timeout).")
    review = finished(site, start(site))
    assert (review["status"], review["error"], review["clauses"]) == ("failed", str(site.model.error), [])
    site.model.error = ValueError("secret contract words")
    review = finished(site, start(site))
    assert review["status"] == "failed" and "secret" not in review["error"]
    assert decide(site, review["id"], "1", "accept").status_code == 409


def test_stuck_reviews_fail_but_waiting_ones_do_not(site):
    site.model.gate = threading.Event()
    running, waiting = start(site), start(site, fresh=True)
    old = now() - timedelta(minutes=6)
    for _ in range(200):
        if site.get(f"/api/reviews/{running}").json()["steps"]:
            break
        time.sleep(0.01)
    with site.sessions.begin() as db:
        db.add(ReviewRow(id="lost", title="t", source_text="t", text_hash="h", status="running", updated_at=old))
        db.add(ReviewRow(id="recent", title="t", source_text="t", text_hash="h", status="running"))
        db.execute(update(ReviewRow).where(ReviewRow.id == waiting).values(updated_at=old))
    assert site.get("/api/reviews/lost").json()["status"] == "failed"
    assert site.get("/api/reviews/recent").json()["status"] == "running"
    assert site.get(f"/api/reviews/{waiting}").json()["status"] == "queued"
    site.model.gate.set()
    assert finished(site, waiting)["status"] == finished(site, running)["status"] == "done"


def test_bad_requests_get_plain_messages(site):
    assert site.get("/api/reviews/nope").json() == {"detail": "We could not find this review."}
    for body in ({"text": " "}, {"text": "a" * 40_001}, {"title": "x"}):
        r = site.post("/api/reviews", json=body)
        assert r.status_code == 422 and isinstance(r.json()["detail"], str)
    assert site.get("/api/nothing").status_code == 404
    odd = site.post("/api/reviews", content=b'{"text": "Bad \\u0000 characters \\ud800 here."}',
                    headers={"Content-Type": "application/json"})
    assert odd.status_code == 202, odd.text


def test_upload(site):
    r = site.post("/api/extract", files={"file": ("a.pdf", pdf([["1. Payment. Pay in 30 days."]]))})
    assert r.json() == {"text": "1. Payment. Pay in 30 days."}
    r = site.post("/api/extract", files={"file": ("a.pdf", b"%PDF-1.4 broken")})
    assert r.status_code == 422 and "damaged" in r.json()["detail"]
    r = site.post("/api/extract", files={"file": ("a.txt", b"a" * 6_000_000)})
    assert r.status_code == 413 and "5 MB" in r.json()["detail"]


@pytest.mark.parametrize("url", ["postgres://u:p@h/d", "postgresql://u:p@h/d"])
def test_postgres_addresses(monkeypatch, url):
    monkeypatch.setenv("DATABASE_URL", url)
    assert database.database_url() == "postgresql+psycopg://u:p@h/d"
