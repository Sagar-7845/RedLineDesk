"""Runs the real pipeline on sample contracts and saves the full result.

  .venv\\Scripts\\python scripts\\evaluate.py northwind          real API calls
  .venv\\Scripts\\python scripts\\evaluate.py northwind --show   print the saved result, no calls
  .venv\\Scripts\\python scripts\\evaluate.py orchard --playbook orchard --company "Orchard Retail Ltd."
                                                          read a custom playbook first, then check against it
"""
import argparse
import json
import sys
import time
from dataclasses import asdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))

from app.config import load_settings  # noqa: E402
from app.custom import RuleDraft, clean_company, confirm_draft, confirm_rules, load_rules  # noqa: E402
from app.custom_agents import read_playbook  # noqa: E402
from app.llm import GroqClient, LLMError  # noqa: E402
from app.pipeline import run_review  # noqa: E402
from app.playbook import load_playbook  # noqa: E402

SAMPLES = ROOT / "backend" / "data" / "samples"
OUT = ROOT / "backend" / "data" / "dev"
PLAYBOOKS = ROOT / "backend" / "data" / "playbooks"


def read_custom(name: str, client: GroqClient, model: str) -> tuple[dict, dict]:
    """Reads and confirms a playbook. Rules marked unclear are left out, as a user would have to fix or delete them."""
    text = (PLAYBOOKS / f"{name}.txt").read_text(encoding="utf-8").strip()
    started = time.monotonic()
    draft = confirm_draft(read_playbook(client, model, text), text)
    print(f"  Rule Reader: {len(draft['rules'])} rules, {draft['dropped']} dropped, {time.monotonic() - started:.1f} s")
    for r in draft["rules"]:
        print("   ", json.dumps(r, ensure_ascii=False))
    ready = [RuleDraft(**{k: r[k] for k in RuleDraft.model_fields}) for r in draft["rules"] if not r["unclear"]]
    saved = confirm_rules(ready)
    return {"extracted": draft, "confirmed": saved}, load_rules(saved)


def run(name: str, playbook: str | None = None, company: str | None = None) -> dict:
    text = (SAMPLES / f"{name}.txt").read_text(encoding="utf-8")
    settings = load_settings()
    steps = []

    def on_step(event):
        if event.status == "running":
            return
        steps.append(asdict(event))
        print(f"  {event.step:<15} {event.status:<8} batch {event.batch}/{event.batch_count} attempt {event.attempt} "
              f"{event.duration_ms or 0:>6} ms {event.tokens:>5} tokens  {event.model or '-'}  {event.result}", flush=True)

    client, models = GroqClient(settings), (settings.primary_model, settings.second_model)
    extra, rules = {}, load_playbook()
    if playbook:
        company = clean_company(company or "")
        book, rules = read_custom(playbook, client, models[0])
        extra = {"company": company, "playbook": book}
    started = time.monotonic()
    result = run_review(text, client, rules, models, on_step, company if playbook else None)
    return {"sample": name, **extra, "seconds": round(time.monotonic() - started, 1),
            "tokens": sum(s["tokens"] for s in steps), "steps": steps, "result": result.model_dump()}


def show(saved: dict) -> None:
    print(f"\n{saved['sample']}: {saved['seconds']} s, {saved['tokens']} tokens\n")
    print("| Clause | Rule | Verdict | Finding status | Clause status | Severity | Failed checks |")
    print("| --- | --- | --- | --- | --- | --- | --- |")
    for c in saved["result"]["clauses"]:
        for f in c["findings"]:
            failed = ", ".join(k["name"] for k in f["checks"] if not k["passed"]) or "none"
            print(f"| {c['clause_id']} {c['heading']} | {f['rule_id']} | {f['verdict']} | {f['status']} "
                  f"| {c['status']} | {f['severity']} | {failed} |")
        if not c["findings"]:
            print(f"| {c['clause_id']} {c['heading']} | - | - | - | {c['status']} | - | - |")
    for c in saved["result"]["clauses"]:
        print(f"\n[{c['clause_id']}] {c['heading']}")
        if c["proposed_text"]:
            print(f"  proposed: {c['proposed_text']}")
        if c["question"]:
            print(f"  question: {c['question']}")
        for f in c["findings"]:
            print(f"  {f['rule_id']}: {f['reason']} A={f['reader_a']} B={f['reader_b']}")
            for k in f["checks"]:
                if not k["passed"]:
                    print(f"    failed {k['name']}: {k['detail']}")
        for t in c.get("traps", []):
            print(f"  TRAP {t['kind']} (rule {t['rule_id']}, helps {t['who_benefits']}): \"{t['quote']}\"")
            for part in ("looks_like", "really_means", "harm", "example", "safer_words"):
                print(f"    {part}: {t[part]}")
        for t in c["uncovered_terms"]:
            print(f"  uncovered: \"{t['quote']}\" - {t['why_it_matters']}")
    print("\nnot found in contract:", ", ".join(r["rule_id"] for r in saved["result"]["rules_not_found"]) or "none")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("sample", choices=sorted(p.stem for p in SAMPLES.glob("*.txt")))
    parser.add_argument("--show", action="store_true", help="print the saved result without calling the API")
    parser.add_argument("--playbook", choices=sorted(p.stem for p in PLAYBOOKS.glob("*.txt")))
    parser.add_argument("--company", help="your company name, needed with --playbook")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    path = OUT / f"{args.sample}_result.json"
    if args.show:
        show(json.loads(path.read_text(encoding="utf-8")))
        return 0
    try:
        saved = run(args.sample, args.playbook, args.company)
    except (LLMError, RuntimeError, ValueError) as e:
        print(f"Review failed: {e}")
        return 1
    OUT.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(saved, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    show(saved)
    return 0


if __name__ == "__main__":
    sys.exit(main())
