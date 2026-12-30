"""Runs reviews in one background thread, and writes each step to the database as it happens."""
import json
import logging
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

from sqlalchemy import select, update

from .config import load_settings
from .custom import load_rules
from .db import PlaybookRow, ReviewPlaybookRow, ReviewRow, StepLogRow, now
from .llm import GroqClient, LLMError
from .pipeline import StepEvent, run_review
from .playbook import load_playbook

STUCK_AFTER = timedelta(minutes=5)
STUCK = "This review stopped before it finished. Run it again."
UNEXPECTED = "Something went wrong during the review. Run it again."

log = logging.getLogger("redlinedesk")


def step_key(name: str) -> str:
    return name.lower().replace(" ", "_")


class Runner:
    def __init__(self, sessions, make_llm: Callable | None = None):
        self._sessions = sessions
        self._make_llm = make_llm or self._groq
        self._llm = None
        self._llm_lock = threading.Lock()
        # One worker, because all reviews share one small token limit. Later ones wait as "queued".
        self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="review")
        self._waiting: set[str] = set()

    @staticmethod
    def _groq():
        settings = load_settings()
        return GroqClient(settings), (settings.primary_model, settings.second_model)

    def llm(self):
        """The one shared client and its two models, so every call counts against the same token limit."""
        with self._llm_lock:
            if self._llm is None:
                self._llm = self._make_llm()
            return self._llm

    def submit(self, review_id: str) -> None:
        self._waiting.add(review_id)
        self._pool.submit(self._run, review_id)

    def close(self) -> None:
        self._pool.shutdown(wait=False, cancel_futures=True)

    def fail_stuck(self) -> None:
        """A review with no news for 5 minutes was lost, for example in a restart. One still in our queue is not."""
        silent = (ReviewRow.status.in_(("queued", "running")), ReviewRow.updated_at < now() - STUCK_AFTER)
        with self._sessions.begin() as db:
            lost = [i for i in db.scalars(select(ReviewRow.id).where(*silent)) if i not in self._waiting]
            if lost:
                # Checked again here, because a review may have started since the line above.
                db.execute(update(ReviewRow).where(ReviewRow.id.in_(lost), *silent)
                           .values(status="failed", error=STUCK))

    def _run(self, review_id: str) -> None:
        try:
            with self._sessions.begin() as db:
                review = db.get(ReviewRow, review_id)
                review.status, review.updated_at = "running", now()
                text = review.source_text
                link = db.get(ReviewPlaybookRow, review_id)
                custom = db.get(PlaybookRow, link.playbook_id) if link else None
                rules = load_rules(custom.rules) if custom else load_playbook()
                company = custom.company if custom else None
            self._waiting.discard(review_id)  # Only after the start is saved, or it could look stuck
            client, models = self.llm()
            result = run_review(text, client, rules, models, lambda e: self._on_step(review_id, e), company)
            self._end(review_id, status="done", result=result.model_dump())
        except LLMError as e:
            self._end(review_id, status="failed", error=str(e))
        except Exception as e:
            # The type only: a message could hold contract text.
            log.error(json.dumps({"review_id": review_id, "error": type(e).__name__}))
            self._end(review_id, status="failed", error=UNEXPECTED)

    def _end(self, review_id: str, **values) -> None:
        with self._sessions.begin() as db:
            db.execute(update(ReviewRow).where(ReviewRow.id == review_id, ReviewRow.status == "running")
                       .values(updated_at=now(), **values))

    def _on_step(self, review_id: str, event: StepEvent) -> None:
        step = step_key(event.step)
        status = "done" if event.status == "skipped" else event.status
        with self._sessions.begin() as db:
            row = db.scalar(select(StepLogRow).where(
                StepLogRow.review_id == review_id, StepLogRow.step == step, StepLogRow.batch == event.batch,
                StepLogRow.attempt == event.attempt))
            if row is None:
                row = StepLogRow(review_id=review_id, step=step, batch=event.batch, attempt=event.attempt)
                db.add(row)
            row.batch_count, row.model, row.status = event.batch_count, event.model, status
            row.duration_ms, row.tokens = event.duration_ms, event.tokens
            db.execute(update(ReviewRow).where(ReviewRow.id == review_id).values(updated_at=now()))
        if event.status != "running":
            log.info(json.dumps({"review_id": review_id, "step": step, "batch": event.batch, "model": event.model,
                                 "status": event.status, "duration_ms": event.duration_ms, "tokens": event.tokens}))
