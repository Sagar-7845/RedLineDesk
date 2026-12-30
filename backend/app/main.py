"""The API, and the built frontend from the same address."""
import hashlib
import json
import logging
import os
import threading
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from sqlalchemy import select, text as sql
from sqlalchemy.exc import IntegrityError

from .config import PLAYBOOK_PATH, ROOT
from .custom import MAX_PLAYBOOK_CHARS, PlaybookError, RuleDraft, clean_company, confirm_draft, confirm_rules
from .custom_agents import read_playbook
from .db import DecisionRow, PlaybookRow, ReviewPlaybookRow, ReviewRow, StepLogRow, aware, connect, now
from .extract import MAX_BYTES, MAX_CHARS, MESSAGES, FileError, clean_text, extract_text
from .llm import LLMError
from .playbook import PLACEHOLDER
from .runner import Runner

PIPELINE_VERSION = "2"  # Change it when the agents change, so old saved results are not reused
SAMPLES = [
    ("northwind", "Northwind Vendor Solutions agreement"),
    ("hidden", "Hidden meanings"),
    ("calder", "Calder Freight Systems agreement"),
    ("harrow", "Harrow Analytics agreement"),
    ("marlow", "Marlow Cloud agreement"),
]
DIST = ROOT / "frontend" / "dist"


class NewReview(BaseModel):
    title: str = ""
    text: str
    fresh: bool = False
    playbook_id: str | None = None


class PlaybookText(BaseModel):
    text: str


class NewPlaybook(BaseModel):
    company: str
    rules: list[RuleDraft]


class NewDecision(BaseModel):
    action: Literal["accept", "edit", "reject", "escalate", "undo"]
    final_text: str | None = None
    answer: str | None = None


def text_hash(text: str, playbook_id: str | None = None) -> str:
    """A saved result belongs to one contract and one playbook."""
    if playbook_id:
        return hashlib.sha256(json.dumps([PIPELINE_VERSION, playbook_id, text]).encode()).hexdigest()
    return hashlib.sha256(f"{PIPELINE_VERSION}\n{text}".encode()).hexdigest()


def decisions_of(db, review_id: str) -> dict[str, DecisionRow]:
    rows = db.scalars(select(DecisionRow).where(DecisionRow.review_id == review_id).order_by(DecisionRow.id))
    latest = {row.clause_id: row for row in rows}
    return {k: v for k, v in latest.items() if v.action != "undo"}


def steps_of(db, review_id: str) -> list[dict]:
    """One entry per step: its latest state, with the time of every batch and attempt added up."""
    steps: dict[str, dict] = {}
    for row in db.scalars(select(StepLogRow).where(StepLogRow.review_id == review_id).order_by(StepLogRow.id)):
        before = steps.get(row.step)
        spent = (before["duration_ms"] or 0 if before else 0) + (row.duration_ms or 0)
        # Between two batches the step is still going.
        status = "running" if row.status == "done" and row.batch < row.batch_count else row.status
        steps[row.step] = {"name": row.step, "status": status, "batch": row.batch, "batch_count": row.batch_count,
                           "duration_ms": spent if row.duration_ms is not None or spent else None}
    return list(steps.values())


def create_app(database_url: str | None = None, make_llm=None, dist: Path = DIST) -> FastAPI:
    load_dotenv(ROOT / ".env")
    logging.basicConfig(level=logging.WARNING, format="%(message)s")
    logging.getLogger("redlinedesk").setLevel(logging.INFO)

    sessions = connect(database_url)
    runner = Runner(sessions, make_llm)
    changing = threading.Lock()  # One change at a time, so a decision cannot slip in while a review is being finished

    @asynccontextmanager
    async def lifespan(_):
        runner.fail_stuck()
        yield
        runner.close()

    app = FastAPI(title="RedlineDesk", lifespan=lifespan)
    limiter = Limiter(key_func=get_remote_address)
    app.state.limiter = limiter
    app.add_middleware(GZipMiddleware, minimum_size=1000)

    @app.middleware("http")
    async def refuse_large_bodies(request: Request, call_next):
        length = request.headers.get("content-length", "0")
        if length.isdigit() and int(length) > MAX_BYTES + 100_000:
            return JSONResponse({"detail": MESSAGES["size"]}, 413)
        return await call_next(request)

    @app.exception_handler(RequestValidationError)
    async def invalid(_, error):
        return JSONResponse({"detail": "The server could not read that request. Check it and try again."}, 422)

    @app.exception_handler(RateLimitExceeded)
    async def too_many(_, error):
        return JSONResponse({"detail": "Too many reviews were started in the last minute. Wait a minute, then try again."},
                            429)

    @app.exception_handler(Exception)
    async def broken(_, error):
        return JSONResponse({"detail": "The server had a problem. Wait a moment, then try again."}, 500)

    def find(db, review_id: str) -> ReviewRow:
        review = db.get(ReviewRow, review_id)
        if review is None:
            raise HTTPException(404, "We could not find this review.")
        return review

    @app.get("/api/health")
    def health():
        try:
            with sessions() as db:
                db.execute(sql("SELECT 1"))
        except Exception:
            return JSONResponse({"status": "error", "database": "error", "detail": "The database did not answer."}, 503)
        return {"status": "ok", "database": "ok"}

    @app.get("/api/playbook")
    def playbook():
        rules = json.loads(PLAYBOOK_PATH.read_text(encoding="utf-8"))["rules"]
        return [{k: rule[k] for k in ("id", "rule", "why", "severity", "needs_human_decision")} for rule in rules]

    @app.post("/api/playbooks/extract")
    @limiter.limit("5/minute")
    def extract_playbook(request: Request, body: PlaybookText):
        text = clean_text(body.text).strip()
        if not text:
            raise HTTPException(422, "Type your rules or choose a file first.")
        if len(text) > MAX_PLAYBOOK_CHARS:
            raise HTTPException(422, "These rules are over 8,000 characters. Shorten them and try again.")
        try:
            client, models = runner.llm()
            return confirm_draft(read_playbook(client, models[0], text), text)
        except PlaybookError as e:
            raise HTTPException(422, str(e)) from None
        except LLMError as e:
            raise HTTPException(503, str(e)) from None

    @app.post("/api/playbooks", status_code=201)
    @limiter.limit("10/minute")
    def save_playbook(request: Request, body: NewPlaybook):
        try:
            company = clean_company(clean_text(body.company))
            rules = confirm_rules([RuleDraft(**{k: clean_text(v) if isinstance(v, str) else v
                                                for k, v in rule.model_dump().items()}) for rule in body.rules])
        except PlaybookError as e:
            raise HTTPException(422, str(e)) from None
        with sessions.begin() as db:
            row = PlaybookRow(id=str(uuid.uuid4()), company=company, rules=rules)
            db.add(row)
        return {"id": row.id, "company": company, "rules": rules}

    @app.get("/api/samples")
    def samples():
        folder = ROOT / "backend" / "data" / "samples"
        return [{"id": i, "title": title, "text": (folder / f"{i}.txt").read_text(encoding="utf-8").strip()}
                for i, title in SAMPLES]

    @app.post("/api/extract")
    def extract(file: UploadFile):
        try:
            return {"text": extract_text(file.filename or "", file.file.read(MAX_BYTES + 1))}
        except FileError as e:
            raise HTTPException(e.status, str(e)) from None

    @app.post("/api/reviews", status_code=202)
    @limiter.limit("5/minute")
    def start(request: Request, body: NewReview, idempotency_key: str | None = Header(None, max_length=200)):
        text = clean_text(body.text).strip()
        if not text:
            raise HTTPException(422, "Paste a contract or choose a file first.")
        if len(text) > MAX_CHARS:
            raise HTTPException(422, MESSAGES["long"])
        title = " ".join(clean_text(body.title).split())[:200] or "Untitled contract"
        key, digest = idempotency_key or None, text_hash(text, body.playbook_id)

        def already_started(db):
            known = db.scalar(select(ReviewRow).where(ReviewRow.idempotency_key == key)) if key else None
            if known and known.text_hash != digest:
                raise HTTPException(409, "This request was already used for another contract. Try again.")
            return known

        with sessions() as db:
            if known := already_started(db):
                return {"id": known.id}
            if body.playbook_id and db.get(PlaybookRow, body.playbook_id) is None:
                raise HTTPException(404, "We could not find this playbook.")
            saved = None if body.fresh else db.scalar(
                select(ReviewRow).where(ReviewRow.text_hash == digest, ReviewRow.status == "done")
                .order_by(ReviewRow.created_at.desc()).limit(1))
            # A copy, never the same row: another visitor's decisions must stay theirs.
            review = ReviewRow(id=str(uuid.uuid4()), title=title, source_text=text, text_hash=digest,
                               status="done" if saved else "queued", result=saved.result if saved else None,
                               cached=bool(saved), idempotency_key=key)
            db.add(review)
            try:
                if body.playbook_id:
                    db.flush()
                    db.add(ReviewPlaybookRow(review_id=review.id, playbook_id=body.playbook_id))
                db.commit()
            except IntegrityError:  # A double click: the first request won
                db.rollback()
                if known := already_started(db):
                    return {"id": known.id}
                raise
        if not saved:
            runner.submit(review.id)
        return {"id": review.id}

    @app.get("/api/reviews/{review_id}")
    def get_review(review_id: str):
        runner.fail_stuck()
        with sessions() as db:
            review = find(db, review_id)
            result = review.result or {}
            decided = decisions_of(db, review_id)
            clauses = []
            for clause in result.get("clauses", []):
                d = decided.get(clause["clause_id"])
                clauses.append(clause | {"decision": d and {
                    "action": d.action, "final_text": d.final_text, "answer": d.answer}})
            link = db.get(ReviewPlaybookRow, review_id)
            custom = db.get(PlaybookRow, link.playbook_id) if link else None
            return {
                "id": review.id, "title": review.title, "status": review.status, "error": review.error,
                "cached": review.cached, "steps": steps_of(db, review_id), "clauses": clauses,
                "finished_at": aware(review.finished_at).isoformat() if review.finished_at else None,
                "preamble": result.get("preamble"), "rules_not_found": result.get("rules_not_found", []),
            } | ({"playbook": {"id": custom.id, "company": custom.company}} if custom else {})

    def open_review(db, review_id: str) -> ReviewRow:
        review = find(db, review_id)
        if review.status != "done":
            raise HTTPException(409, "This review is not ready yet.")
        return review

    @app.post("/api/reviews/{review_id}/clauses/{clause_id}/decision")
    def decide(review_id: str, clause_id: str, body: NewDecision):
        with changing, sessions.begin() as db:
            review = open_review(db, review_id)
            if review.finished_at:
                raise HTTPException(409, "This review is finished, so it cannot be changed.")
            clause = next((c for c in review.result["clauses"] if c["clause_id"] == clause_id), None)
            if clause is None:
                raise HTTPException(404, "We could not find this clause.")
            if clause["status"] not in ("suggested", "needs_you"):
                raise HTTPException(409, "This clause does not need a decision.")
            final_text, answer = check_decision(clause, body)
            db.add(DecisionRow(review_id=review_id, clause_id=clause_id, action=body.action,
                               final_text=final_text, answer=answer))
        return {"ok": True}

    @app.post("/api/reviews/{review_id}/finish")
    def finish(review_id: str):
        with changing, sessions.begin() as db:
            review = open_review(db, review_id)
            if not review.finished_at:
                decided = decisions_of(db, review_id)
                if any(c["status"] == "needs_you" and c["clause_id"] not in decided for c in review.result["clauses"]):
                    raise HTTPException(409, "Some clauses still need your decision.")
                review.finished_at = now()
        return {"ok": True}

    @app.api_route("/api/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"], include_in_schema=False)
    def no_such_path(path: str):
        raise HTTPException(404, "There is nothing at this address.")

    if dist.is_dir():
        app.mount("/", StaticFiles(directory=dist, html=True))
    return app


def check_decision(clause: dict, body: NewDecision) -> tuple[str | None, str | None]:
    """The server's own rules. The screen checks them too, but a request can come from anywhere."""
    answer = clean_text(body.answer or "").strip() or None
    if answer and len(answer) > 4000:
        raise HTTPException(422, "This answer is too long. Keep it under 4,000 characters.")
    if body.action == "undo":
        return None, None
    if body.action == "escalate" and not answer:
        raise HTTPException(422, "Add a note that says what the next person should look at.")
    if body.action in ("reject", "escalate"):
        return clause["original_text"], answer
    if clause["status"] == "needs_you" and not answer:
        raise HTTPException(422, "Answer the question before you accept or edit this clause.")
    final = clean_text(body.final_text or "").strip()
    if not final and body.action == "accept":
        final = clause["proposed_text"] or clause["original_text"]
    if not final:
        raise HTTPException(422, "The final wording is empty. Write it, or reject the change.")
    if len(final) > MAX_CHARS:
        raise HTTPException(422, "The final wording is too long.")
    if PLACEHOLDER.lower() in " ".join(final.split()).lower():
        raise HTTPException(422, "Choose the jurisdiction first. The wording still has a blank for it.")
    return final, answer


if os.environ.get("REDLINEDESK_TESTS") != "1":
    app = create_app()
