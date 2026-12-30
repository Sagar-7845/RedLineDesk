import json

import httpx
import pytest

from app.config import Settings
from app.llm import GroqClient, LLMError, strict_schema
from app.models import CriticAnswer, DrafterAnswer, ReaderAnswer

GOOD = {"clauses": [{"clause_id": "1", "edits": [], "proposed_text": "secret contract words"}]}


def ok(content=None, finish="stop", tokens=50):
    text = json.dumps(GOOD) if content is None else content
    return httpx.Response(200, json={"usage": {"total_tokens": tokens},
                                     "choices": [{"finish_reason": finish, "message": {"content": text}}]})


def client(*replies, clock=lambda: 0.0):
    """Returns the client, the bodies it sent and the waits it made."""
    replies, sent, waits = list(replies), [], []

    def handler(request):
        sent.append(json.loads(request.content))
        reply = replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply
    settings = Settings("big", "small", 30, "test-key")
    return GroqClient(settings, httpx.MockTransport(handler), waits.append, clock), sent, waits


def ask(c, model="big", **kw):
    return c.complete(agent="Drafter", model=model, system="s", user="u", schema=DrafterAnswer,
                      max_tokens=1000, **kw)


def test_request_and_answer():
    c, sent, _ = client(ok())
    answer = ask(c)
    assert (answer.model, answer.tokens, answer.data.clauses[0].clause_id) == ("big", 50, "1")
    body = sent[0]
    assert (body["temperature"], body["reasoning_effort"], body["max_completion_tokens"]) == (0, "low", 1000)
    assert body["response_format"]["json_schema"]["strict"] is True


@pytest.mark.parametrize("schema", [ReaderAnswer, DrafterAnswer, CriticAnswer])
def test_schema_is_strict_everywhere(schema):
    def walk(node):
        if isinstance(node, dict):
            assert "$ref" not in node
            if node.get("type") == "object":
                assert node["additionalProperties"] is False
                assert set(node["required"]) == set(node["properties"])
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)
    walk(strict_schema(schema))


@pytest.mark.parametrize("problem,wait", [
    (httpx.Response(429, headers={"retry-after": "7"}), 7), (httpx.Response(429, headers={"retry-after": "90"}), 20),
    (httpx.Response(503), 2), (httpx.ReadTimeout("t"), 2), (httpx.ConnectError("c"), 2)])
def test_retry_that_succeeds(problem, wait):
    c, sent, waits = client(problem, ok())
    assert ask(c).model == "big"
    assert waits == [wait]
    assert [b["model"] for b in sent] == ["big", "big"]


def test_backup_model_after_two_failures():
    c, sent, waits = client(httpx.Response(429), httpx.Response(429), ok())
    assert ask(c).model == "small"
    assert [b["model"] for b in sent] == ["big", "big", "small"] and len(waits) == 1


def test_second_model_falls_back_to_the_first():
    c, _, _ = client(httpx.Response(500), httpx.Response(500), ok())
    assert ask(c, model="small").model == "big"


def test_everything_fails():
    c, sent, _ = client(httpx.ReadTimeout("t"), httpx.Response(500), httpx.Response(429))
    with pytest.raises(LLMError, match="failed on both models"):
        ask(c)
    assert len(sent) == 3


BAD = ["not json", json.dumps(GOOD["clauses"]), '{"clauses": [{"clause_id": 1}]}', '{"clauses": [], "extra": 1}', ""]


@pytest.mark.parametrize("bad", BAD)
def test_bad_json_is_retried_then_goes_to_the_other_model_then_fails(bad):
    c, _, waits = client(ok(bad), ok())
    answer = ask(c)
    assert answer.model == "big" and "earlier attempts failed" in answer.note and waits == []
    c, _, _ = client(ok(bad), ok(bad), ok())
    assert ask(c).model == "small"
    c, sent, _ = client(ok(bad), ok(bad), ok(bad))
    with pytest.raises(LLMError):
        ask(c)
    assert len(sent) == 3


def test_groq_schema_rejection_is_a_bad_answer():
    rejected = httpx.Response(400, json={"error": {"code": "json_validate_failed", "failed_generation": "secret"}})
    c, _, _ = client(rejected, rejected, rejected)
    with pytest.raises(LLMError, match="cut off or did not match") as e:
        ask(c)
    assert "secret" not in str(e.value)


def slip(text):
    return httpx.Response(400, json={"error": {"code": "json_validate_failed", "failed_generation": text}})


ITEM = '{"clause_id": "%d", "edits": [], "proposed_text": "t"}'


@pytest.mark.parametrize("text", [
    '{"clauses": [%s, %s]}' % (ITEM % 1, (ITEM % 2)[1:]),
    "[%s, %s]" % (ITEM % 1, ITEM % 2),
    '[{"clauses": [%s, %s]}]' % (ITEM % 1, ITEM % 2),
])
def test_a_bracket_slip_is_fixed(text):
    c, sent, _ = client(slip(text))
    answer = ask(c)
    assert [x.clause_id for x in answer.data.clauses] == ["1", "2"]
    assert len(sent) == 1 and "bracket slip" in answer.note and answer.tokens > 0


@pytest.mark.parametrize("text", [
    '{"clauses": [%s, {"clause_id": "2", "edits": []' % (ITEM % 1), "[]", '["1"]', '{"clauses": [{"clause_id": "1"}]}'])
def test_a_cut_off_or_wrong_answer_is_never_fixed(text):
    c, sent, _ = client(slip(text), slip(text), slip(text))
    with pytest.raises(LLMError):
        ask(c)
    assert len(sent) == 3


def test_a_fixed_answer_must_still_cover_every_clause():
    def reject(answer):
        raise ValueError("answer skipped a clause")
    c, _, _ = client(*[slip("[%s]" % (ITEM % 1)) for _ in range(3)])
    with pytest.raises(LLMError):
        ask(c, validate=reject)


def test_cut_off_or_incomplete_answer_is_a_failure():
    def reject(answer):
        raise ValueError("answer skipped a clause")
    c, _, _ = client(*[ok(finish="length") for _ in range(3)])
    with pytest.raises(LLMError, match="cut off"):
        ask(c)
    c, _, _ = client(ok(), ok(), ok())
    with pytest.raises(LLMError, match="skipped a clause"):
        ask(c, validate=reject)


def test_refusal_is_not_retried_and_hides_secrets():
    c, sent, _ = client(httpx.Response(401, json={"error": {"code": "invalid_api_key", "message": "test-key"}}))
    with pytest.raises(LLMError) as e:
        ask(c)
    assert len(sent) == 1
    assert "test-key" not in str(e.value)
    assert "test-key" not in repr(Settings("a", "b", 1, "test-key"))


def test_waits_only_until_enough_of_the_limit_has_refilled():
    now, slept = [0.0], []
    c, sent, _ = client(ok(tokens=7400), ok(), ok(), clock=lambda: now[0])
    c._pacers["big"].sleep = lambda s: (slept.append(s), now.__setitem__(0, now[0] + s))
    ask(c)
    ask(c)
    # 600 tokens are left, and the second call books about 1,100 to 1,200. The limit refills at 133 a second.
    assert len(slept) == 1 and 3 < slept[0] < 6
    now[0] += 60
    ask(c)
    assert len(slept) == 1 and len(sent) == 3
