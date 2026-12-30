"""Groq client: strict JSON answers, a wait and one retry, then the other model once.

Errors and logs never include the key, the prompt or the answer text."""
import json
import re
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import httpx
from pydantic import BaseModel, ValidationError

from .config import Settings

URL = "https://api.groq.com/openai/v1/chat/completions"
TOKENS_PER_MINUTE = 8000
LONGEST_WAIT = 20.0
DEFAULT_WAIT = 2.0


class LLMError(Exception):
    """A plain message that is safe to show to the user."""


class _Retryable(Exception):
    def __init__(self, reason: str, wait: float = DEFAULT_WAIT):
        super().__init__(reason)
        self.wait = min(max(wait, 0.0), LONGEST_WAIT)


class _BadAnswer(Exception):
    pass


@dataclass
class LLMAnswer:
    data: Any
    model: str
    tokens: int
    note: str = ""  # Why an earlier attempt failed, if one did


def strict_schema(model: type[BaseModel]) -> dict:
    """Pydantic's JSON schema in the form strict mode needs: no $ref, every property required."""
    raw = model.model_json_schema()
    defs = raw.pop("$defs", {})

    def clean(node):
        if isinstance(node, list):
            return [clean(n) for n in node]
        if not isinstance(node, dict):
            return node
        if "$ref" in node:
            return clean(defs[node["$ref"].rsplit("/", 1)[-1]])
        if "properties" in node:
            return {"type": "object",
                    "properties": {k: clean(v) for k, v in node["properties"].items()},
                    "required": list(node["properties"]), "additionalProperties": False}
        return {k: clean(v) for k, v in node.items() if k not in ("title", "default", "description")}

    return clean(raw)


def fix_brackets(text: str, list_key: str = "clauses", item_key: str = "clause_id") -> str:
    """Undoes the two bracket slips the small model makes. The words and figures are never touched,
    and the result still has to pass the full schema check."""
    # Slip 1: "{" is missing before a clause. clause_id is always the first key, so it can never follow "},".
    text = re.sub(r'([}\]]\s*,\s*)("clause_id"\s*:)', r"\1{\2", text)
    if item_key != "clause_id":
        text = re.sub(rf'([}}\]]\s*,\s*)("{item_key}"\s*:)', r"\1{\2", text)
    try:
        data = json.loads(text)
    except ValueError:
        return text
    # Slip 2: the answer is a list, either of the clauses or of the whole answer.
    if isinstance(data, list) and data and all(isinstance(d, dict) for d in data):
        if all(set(d) == {list_key} and isinstance(d[list_key], list) for d in data):
            data = {list_key: [c for d in data for c in d[list_key]]}
        elif all(item_key in d for d in data):
            data = {list_key: data}
    return json.dumps(data)


class _Pacer:
    """Keeps one model under its tokens-per-minute limit. Groq refills the limit all the time, not once a minute."""

    def __init__(self, limit: int, clock, sleep):
        self.limit, self.clock, self.sleep = limit, clock, sleep
        self.left, self.last = float(limit), clock()
        self.lock = threading.Lock()

    def reserve(self, tokens: int) -> None:
        while True:
            with self.lock:
                now = self.clock()
                self.left = min(self.limit, self.left + (now - self.last) * self.limit / 60)
                self.last = now
                if tokens <= self.left:
                    self.left -= tokens
                    return
                wait = (tokens - self.left) * 60 / self.limit
            self.sleep(wait + 0.05)

    def give_back(self, tokens: int) -> None:
        with self.lock:
            self.left += tokens


class GroqClient:
    def __init__(self, settings: Settings, transport: httpx.BaseTransport | None = None,
                 sleep: Callable[[float], None] = time.sleep, clock: Callable[[], float] = time.monotonic):
        self.models = (settings.primary_model, settings.second_model)
        self._sleep = sleep
        self._pacers = {m: _Pacer(TOKENS_PER_MINUTE, clock, sleep) for m in self.models}
        self._http = httpx.Client(transport=transport, timeout=settings.timeout_seconds,
                                  headers={"Authorization": f"Bearer {settings.api_key}"})

    def complete(self, *, agent: str, model: str, system: str, user: str, schema: type[BaseModel],
                 max_tokens: int, validate: Callable[[Any], None] | None = None) -> LLMAnswer:
        """validate raises ValueError when the answer has the right shape but the wrong content."""
        backup = self.models[1] if model == self.models[0] else self.models[0]
        reasons = []
        for current, is_retry in ((model, False), (model, True), (backup, False)):
            try:
                answer = self._call(agent, current, system, user, schema, max_tokens, validate)
                if reasons:
                    answer.note += f" (earlier attempts failed: {'; '.join(reasons)})"
                return answer
            except _Retryable as e:
                reasons.append(str(e))
                if current == model and not is_retry:
                    self._sleep(e.wait)
            except _BadAnswer as e:
                # Worth one more try on the same model: temperature 0 does not repeat exactly on Groq,
                # and switching models would cost the two Readers their independence.
                reasons.append(str(e))
        raise LLMError(f"The {agent} step failed on both models ({'; '.join(reasons)}).")

    def _call(self, agent, model, system, user, schema, max_tokens, validate) -> LLMAnswer:
        json_schema = strict_schema(schema)
        prompt_tokens = (len(system) + len(user) + len(json.dumps(json_schema))) // 4 + 50
        max_tokens = min(max_tokens, TOKENS_PER_MINUTE - prompt_tokens - 200)
        if max_tokens < 600:
            raise LLMError("One clause in this contract is too long to review. Paste a shorter part.")

        pacer, booked = self._pacers[model], prompt_tokens + max_tokens
        pacer.reserve(booked)
        body = {
            "model": model,
            "temperature": 0,
            "reasoning_effort": "low",
            "max_completion_tokens": max_tokens,
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
            "response_format": {"type": "json_schema", "json_schema": {
                "name": agent.lower().replace(" ", "_"), "strict": True, "schema": json_schema}},
        }
        try:
            response = self._http.post(URL, json=body)
        except httpx.TimeoutException:
            raise _Retryable("timeout") from None
        except httpx.TransportError:
            raise _Retryable("connection problem") from None

        if response.status_code == 429 or response.status_code >= 500:
            pacer.give_back(booked)
            raise _Retryable(f"HTTP {response.status_code}", _retry_after(response))
        if response.status_code != 200:
            code = _error_code(response)
            if code == "json_validate_failed":
                # Groq uses one code for a cut-off answer, a wrong shape and a bracket slip.
                data = _rescue(response, schema, validate)
                if data is None:
                    raise _BadAnswer("answer was cut off or did not match the schema")
                return LLMAnswer(data, model, booked - max_tokens + len(data.model_dump_json()) // 4,
                                 " (fixed a bracket slip)")
            raise LLMError(f"The {agent} step was refused by Groq (HTTP {response.status_code}, {code}).")

        try:
            payload = response.json()
            tokens = int(payload["usage"]["total_tokens"])
            choice = payload["choices"][0]
            content = choice["message"]["content"]
        except (ValueError, KeyError, IndexError, TypeError):
            raise _BadAnswer("unreadable response") from None
        pacer.give_back(booked - tokens)
        if choice.get("finish_reason") == "length":
            raise _BadAnswer("answer was cut off")
        try:
            data = schema.model_validate_json(content or "", strict=True)
        except ValidationError:
            raise _BadAnswer("answer did not match the schema") from None
        if validate:
            try:
                validate(data)
            except ValueError as e:
                raise _BadAnswer(str(e)) from None
        return LLMAnswer(data, model, tokens)


def _retry_after(response: httpx.Response) -> float:
    try:
        return float(response.headers["retry-after"])
    except (KeyError, ValueError):
        return DEFAULT_WAIT


def _rescue(response: httpx.Response, schema: type[BaseModel], validate):
    """The rejected answer, if fixing its brackets makes it fully valid. Otherwise None."""
    try:
        # The first field of an answer is its list, and the first field of an item is its id.
        list_key, field = next(iter(schema.model_fields.items()))
        item_key = next(iter(field.annotation.__args__[0].model_fields))
        text = fix_brackets(response.json()["error"]["failed_generation"], list_key, item_key)
        data = schema.model_validate_json(text, strict=True)
        if validate:
            validate(data)
        return data
    except (ValueError, KeyError, TypeError):  # Pydantic's ValidationError is a ValueError
        return None


def _error_code(response: httpx.Response) -> str:
    try:
        error = response.json()["error"]
        return str(error.get("code") or error.get("type") or "no code")
    except (ValueError, KeyError, TypeError, AttributeError):
        return "no code"
