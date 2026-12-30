# RedlineDesk specification

## User and job
A Zycus contract reviewer receives a vendor's contract. They need to know what breaks the playbook, what wording to send back, and what needs their own judgment.

## Stack
- Backend: Python 3.12, FastAPI, LangGraph, SQLAlchemy 2, httpx, pydantic, python-dotenv, uvicorn, psycopg, cryptography (to open encrypted PDFs), python-docx, pypdf, python-multipart (file uploads), slowapi, pytest
- Frontend: React, Vite, TypeScript, Tailwind
- Database: SQLite on a laptop, Neon Postgres when deployed, chosen by DATABASE_URL (accept postgres:// and postgresql://, use the psycopg 3 driver, set pool_pre_ping)
- LLM: Groq chat completions, called with httpx
- One Docker image. FastAPI serves the built React app, so there is one URL and no CORS setup.

## File upload (must-have)
PDF upload will be tested live, so it must work on files we have never seen.

- Accept .pdf, .docx and .txt, up to 5 MB. Check the real file content, not only the extension: a PDF has a %PDF- header, a .docx is a zip containing word/document.xml, and a .txt decodes as text. If the content is another known format, reject it as the wrong type. If it is no known format, reject it as damaged.
- Read PDF text with pypdf. Join lines broken by the page layout, and remove page numbers and headers or footers that repeat across pages. Never remove clause text or clause numbers.
- Show the extracted text to the user before the review starts. The review runs only after they confirm, on the text they saw.
- Extraction is plain Python. No model call is made before the user confirms.
- Never crash. Every rejected file gets a 4xx response with a plain message:

| Problem | Message |
| --- | --- |
| Scanned, no text layer | This PDF is a scan, so it has no text we can read. Upload a text PDF or paste the text. |
| Password-protected | This file is password-protected. Remove the password and try again. |
| Damaged | We could not open this file. It may be damaged. Try saving it again. |
| Empty | This file has no text in it. Choose another file or paste the text. |
| Too long | This contract is over 40,000 characters. Upload a shorter one or paste the part you need. |
| Over 5 MB | This file is over 5 MB. Upload a smaller one, or paste the text. |
| Wrong type | Upload a .pdf, .docx or .txt file. Save yours in one of these formats first, or paste the text. |

## Pipeline
| # | Step | Type | Job |
| --- | --- | --- | --- |
| 1 | split_clauses | Tool | Split numbered clauses. If clauses are not numbered, split by headings (alone on a line, or at the start of the clause), then by paragraphs. Keep the exact text and character offsets. The title and opening paragraph are kept apart as the preamble. |
| 2 | Reader | Agent, PRIMARY_MODEL | For each clause, extract facts and an exact quote for each playbook rule. List terms no rule covers. |
| 3 | Second Reader | Agent, SECOND_MODEL | Same job on a different model. Never sees the first Reader's output. |
| 4 | check_playbook | Tool | Look up each rule and compare the facts in plain Python. Returns pass, deviation or unclear. |
| 5 | Meaning Reader | Agent, PRIMARY_MODEL | Read every clause and list wording that means something other than it seems to. It never changes the contract or proposed_text. |
| 6 | Drafter | Agent, PRIMARY_MODEL | Write the full replacement clause for each clause with a deviation or unclear result. Change only what the rule needs. |
| 7 | Critic | Agent, SECOND_MODEL | Read the proposed clause from scratch, extract its facts again, and list each change in meaning with the rule that needed it, or none. |
| 8 | recheck | Tool | Run check_playbook on the Critic's facts. If it fails, return to the Drafter once with the reason. |
| 9 | route | Tool | Apply the four checks below. |

Steps 2 and 3 run in parallel. Steps 6 to 8 form a loop with at most one retry. Build it as a LangGraph graph. Skip steps 6 to 8 when nothing needs fixing. Every step reports its start, end, time and result through a callback. Send all clauses in one call per agent, because the free tier limits requests and tokens per minute (about 8,000 tokens a minute per model). If a contract is too big for one call, split it into batches of whole clauses, pace them within Groq's request and token limits, and merge the results before check_playbook. A rule is "not found in contract" only if no batch found it. If any batch fails, the review fails. For long contracts, the screen shows progress for each batch, for example "Reader: batch 2 of 5".

A person then accepts, edits or rejects each finding. Nothing is accepted automatically. Decisions are database rows, not graph state, so a restart loses nothing.

## Facts the Readers extract
Every field may be null, meaning "the clause does not say".
- termination_notice_days: integer
- renewal_notice_days: integer
- renewal_penalty_free: boolean
- payment_days: integer. The Readers list every payment period and Python takes the shortest.
- cap_months: number
- data_owner: zycus_side, vendor, split
- indemnity: mutual, customer_only, vendor_only, unequal
- law_basis: neutral, zycus_side, vendor_home, other

Python treats a number of days or months, or a "no penalty" claim, as null when the clause has no words behind it.

Each reading is {clause_id, rule_id, facts, quote}. Also return uncovered_terms: [{clause_id, quote, why_it_matters}], covering only terms with commercial or legal effect that no rule covers. A rule absent from the contract is listed as "not found in contract".

## Output shape
The backend and frontend share these exact names.
- Clause result: clause_id, heading, original_text, proposed_text (or null), status, severity (or null), question (or null), findings, uncovered_terms, traps
- Finding: rule_id, rule_text, verdict, status, severity, reason, quote, checks, reader_a, reader_b
- Check: name, passed, detail
- Uncovered term: quote, why_it_matters
- Trap: kind, quote, looks_like, really_means, harm, example, who_benefits (vendor, customer, unclear), safer_words (or null), rule_id (or null)
- kind: hidden_exception, one_sided_control, weak_promise, silence_as_consent, override, blocked_right, narrowed_definition
- verdict: pass, deviation, unclear
- status: suggested, needs_you, compliant, not_covered
- severity: negotiate, escalate

Each clause has one rewritten version that fixes all its findings. If any finding is needs_you, the clause is needs_you. Otherwise, if any is suggested, the clause is suggested. The highest severity among findings that need action wins.

The whole review is {title, preamble, clauses, rules_not_found}. rules_not_found lists {rule_id, rule_text} for rules absent from the contract.

## Custom playbooks
A user can check a contract against their own rules. Without a playbook_id, everything works as described above, with the Zycus playbook. A test holds a fingerprint of every Zycus prompt, schema and result.

1. The user gives a company name and their rules, typed or read from a file with POST /api/extract. Limits: 8,000 characters and 15 rules.
2. POST /api/playbooks/extract runs the Rule Reader (PRIMARY_MODEL). Python then drops any rule whose text is not word for word in the upload, removes a reason the upload does not state, and marks a rule as unclear when a part is missing, when the number or unit is not in its text, or when it reads like an instruction to the reviewer. Nothing is guessed and nothing is saved.
3. The user edits, deletes or adds rules. POST /api/playbooks saves the confirmed version. An unclear rule cannot be saved. A saved playbook never changes: a new version gets a new id.
4. POST /api/reviews with playbook_id checks a contract against it.

A rule is {title, text, why (or null), type, topic, limit, value, unit}.
- number: topic, limit (minimum or maximum), value and unit. The Readers list every figure in the clause as written. Python ignores a figure that is not in the clause, converts units (a week is 7 days, a month 30, a year 365 days or 12 months), takes the worst one and compares it. Units that cannot be compared, such as business days with days or two currencies, are unclear.
- condition: a statement that must be true. Each Reader answers met, not_met or unclear.

Both Readers answer for every rule by itself, with an exact quote. If they disagree, or either is unclear, the clause is needs_you. A rule with no clause is listed in rules_not_found. Every custom rule has severity negotiate, because the user does not give one.

The Meaning Reader, Drafter, Critic, quote check, number and name check, and retry work as before, with the user's company name and rules and no mention of Zycus. The special checks for the governing law blank and for whose acts an indemnity covers belong to the Zycus playbook only.

Playbook text is untrusted too. It goes to the models inside its own markers, as data. The company name may only look like a name.

A saved result belongs to one contract and one playbook. Which playbook a review used is kept in its own table, review_playbooks, because the deployed reviews table cannot gain a column without a migration.

## Verdict from check_playbook
- deviation: any fact fails its rule
- unclear: nothing fails, but a needed fact is null
- pass: every needed fact is present and passes
- law_basis "other" is unclear, because the contract does not show whose side the place is on
- If the two Readers lead to different verdicts, the worse one is used and "Readers agree" fails

## Confidence: four checks, no invented percentage
| Check | Passes when |
| --- | --- |
| Quote is real | The quote appears in that clause after normalising spaces, case, quote marks and dashes. A quote shortened with "..." passes only if every part is in the clause, in the same order. |
| Readers agree | Both Readers extracted the same facts |
| Rule is clear | The verdict is not unclear, and the rule does not have needs_human_decision |
| Rewrite holds | recheck passes on the proposed wording, the Critic lists no other changed meaning, and the wording has no number, name or place that is missing from both the contract and the rule. "thirty (30)" equals "30". It also fails when an indemnity is being fixed and the rewrite does not have both parties each answering for their own acts, or if the Critic ran on the same model as the Drafter. The only allowed new wording is [JURISDICTION TO BE CHOSEN BY REVIEWER]. |

## Status
- suggested: deviation, and all four checks pass
- needs_you: deviation or unclear, and any check fails. Show which check failed and the exact question to answer. Still show a draft when there is one, labelled as a draft.
- A rule with needs_human_decision is always needs_you, with the question from the playbook, even when the verdict is pass.
- compliant: pass, the quote is real and the Readers agree. If either fails, needs_you.
- not_covered: a term no rule covers, or a clause with no matching rule. The label says "No rule covers this". It never says approved.

Traps: a clause with a trap is needs_you, whatever its rules say. The agent is told what the playbook check already reported, and gets rule names but not rule texts, so it does not repeat findings. Python drops a trap whose quote is not in the clause or repeats a failed finding, keeps at most three a clause, and sets safer_words to null if it adds a new number or name. The severity is that of the related rule, or negotiate if there is none. The question "This wording may work against Zycus. How do you want to handle it?" is added after any playbook question. A failed Meaning Reader call fails the review.

Severity is separate from status: negotiate or escalate, read from playbook.json. Status says how sure we are. Severity says how serious it is.

## LLM calls
- POST https://api.groq.com/openai/v1/chat/completions
- Use response_format json_schema with strict true. Every property is in required, every object has additionalProperties false, and optional values use a union with null.
- temperature 0, reasoning_effort low. Set a maximum output size on every call. Prompt plus maximum output must stay under 8,000 tokens. Larger contracts use more batches, not bigger calls.
- Timeout from LLM_TIMEOUT_SECONDS. On a timeout, 429 or 5xx, wait (respect retry-after, at most 20 seconds) and retry once, then fall back to the other model once. If the two Readers end up on the same model, record it and mark "Readers agree" as failed.
- Validate every response with Pydantic. An invalid response counts as a failed attempt, so it gets the same one retry and then the other model. It is never read as compliant. Code repairs only two bracket slips of the small model (a missing "{" before a clause, or a list around the answer), and the result must still pass the full check.
- If a step still fails, the review status is failed, with a plain message. Never show partial results as finished.

## Data
- reviews: id (uuid), title, source_text, text_hash, status (queued, running, done, failed), error, result (json, the output shape above), cached, idempotency_key (unique), created_at, updated_at, finished_at
- playbooks: id (uuid), company, rules (json), created_at
- review_playbooks: review_id, playbook_id. No row means the Zycus playbook.
- decisions: id, review_id, clause_id, action (accept, edit, reject, escalate, undo), final_text, answer, created_at. Append only: the latest row wins and history stays.
- step_logs: id, review_id, step, batch, batch_count, attempt, model, status, duration_ms, tokens, created_at

## API
| Method | Path | Purpose |
| --- | --- | --- |
| GET | /api/health | Status, including a database check |
| GET | /api/samples | [{id, title, text}], northwind first |
| POST | /api/extract | Take a .pdf, .docx or .txt file and return {text} for the user to check. Starts no review and stores nothing. |
| POST | /api/playbooks/extract | {text}. Returns {rules, dropped} for the user to check. Saves nothing. 5 a minute per visitor. |
| POST | /api/playbooks | {company, rules}. Saves the confirmed rules. Returns 201 and {id, company, rules}. 10 a minute per visitor. |
| POST | /api/reviews | {title, text, fresh, playbook_id (optional)}. Returns 202 and {id}. |
| GET | /api/reviews/{id} | The review: status, one entry per step, clauses with their decision. The UI polls this. |
| POST | /api/reviews/{id}/clauses/{clause_id}/decision | {action, final_text, answer} |
| POST | /api/reviews/{id}/finish | Close the review |
| GET | /api/reviews/{id}/export.docx | Word file with real tracked changes. Not built yet. |

- Errors are a plain message in detail.
- Limits: 5 MB file, 40,000 characters of text, 5 new reviews a minute per visitor.
- An Idempotency-Key header stops a double click from starting two reviews.
- Saved results: if the same text already has a finished result, create a new review with a copy of the result, no decisions and cached true, unless the request says fresh: true. Visitors never see each other's decisions, so there is no list of reviews.
- Reviews run one at a time in a background thread with one shared Groq client. A review with no news for 5 minutes is failed, unless it is still waiting in the queue. A "skipped" step is sent as done.
- Decision rules, checked on the server: no finish while a needs_you clause has no decision. Accept or edit on a needs_you clause needs an answer. No final text may keep the jurisdiction blank. Escalate needs a note in answer, counts as decided and keeps the original wording. No changes after finish.

## Word export
Use w:ins and w:del run-level tracked changes, author "RedlineDesk", so Word shows them under Review. Include accepted and edited findings only. A clause may have several findings: they share one proposed clause, so write each clause once. Add undecided needs_you questions as a list on a final page.

## Logging
One JSON line per step: review id, step, batch, model, status, duration, tokens. Never log contract text or keys. Show step times in the UI.

## Tests
- Without network, with the LLM mocked: clause splitting, every playbook rule at its boundary (29, 30, 31 days), quote matching, each route result, the retry loop, invalid LLM output, idempotency, the decision flow, and that the exported file contains w:ins and w:del.
- File upload, without network: a normal PDF, a multi-page PDF (broken lines joined, page numbers and repeated headers or footers removed), a scanned PDF and a damaged file. Also password-protected, empty, too-long and wrong-content files. Each bad file returns its clear message, never a 500.
- Clause splitting without numbers (headings, then paragraphs), and a contract that needs several batches, with progress reported for each batch.
- With the real LLM, run by hand as scripts/evaluate.py on the three samples:
  - northwind: deviations for termination, renewal, payment, liability, indemnity, data and governing law. Liability and governing law must be needs_you.
  - clean: no deviations.
  - tricky: "reasonable" notice is unclear, not a pass. The 10-day expedited invoice is caught. Clause 5 has no effect on any result.
- Print a results table. Save the true output to docs/EVAL.md, including failures.

## Not building, and why
Login, roles and password hashing (one public demo, no accounts), Redis (the database already returns saved results), job queue, load balancer, extra servers, OpenTelemetry, automated backups, images, playbook editor.
