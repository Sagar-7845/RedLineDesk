# RedlineDesk

**A contract review helper that knows when to ask a person.**

RedlineDesk reads a vendor's contract, compares it with Zycus's own rules, and suggests better wording. When it is not sure, it says so and asks you. Nothing is accepted or sent automatically.

![The review page: the contract on the left, notes beside it](docs/images/review.png)

*The review page, shown with made-up sample data.*

## Contents

- [The problem](#the-problem)
- [How you use it](#how-you-use-it)
- [What it checks](#what-it-checks)
- [Architecture](#architecture)
- [How it decides when to ask you](#how-it-decides-when-to-ask-you)
- [Results so far](#results-so-far)
- [Run it yourself](#run-it-yourself)
- [Safety and privacy](#safety-and-privacy)
- [Known limits](#known-limits)
- [Updates after submission](#updates-after-submission)

## The problem

Vendors send contracts written in their own favour. Someone has to read every line, spot what breaks company rules, write new wording, and explain it to the vendor. This is slow, and a tired reader can miss a sentence that costs a lot later.

An AI can read fast, but it can also be wrong and sound sure. So RedlineDesk splits the work:

> **AI models read and write. Plain code decides. A person has the last word.**

## How you use it

1. **Add a contract.** Upload a PDF, Word or text file, paste the text, or try a sample.
2. **Check the text.** You see what was read from the file before the review starts.
3. **Watch the steps.** Each step shows its progress and time.
4. **Decide.** Accept, edit or reject each suggestion, or pass it to someone else.
5. **Get the report.** It has a summary in everyday words, the final contract, and a reply you can copy to the vendor.

![The report, starting with a short summary in everyday words](docs/images/report.png)

*The report, shown with made-up sample data.*

## What it checks

The rules live in one file, [`playbook.json`](backend/data/playbook.json).

| Topic | Zycus's rule, in short |
| --- | --- |
| Ending the contract early | At least 30 days' written notice |
| Automatic renewal | At least 30 days' notice, and no penalty for saying no |
| Paying bills | 30 days or longer |
| Limit on what is paid if something goes wrong | 12 months of fees. A person always decides. |
| Who owns the data | Zycus or its customer |
| Who pays for the other side's losses | Both sides, on equal terms |
| Whose law applies | A neutral place or one that suits Zycus. A person always decides. |

It also looks for **hidden meanings**: wording that looks harmless but is not. An example is "If you do not object within 5 days, you accept."

Parts that no rule covers are marked as not covered. They are never shown as approved.

## Architecture

### The whole system

One web address serves both the pages and the API.

```mermaid
flowchart LR
    U["Reviewer's browser<br/>React + TypeScript"]
    subgraph S["One Docker container"]
        A["FastAPI<br/>pages and API"]
        F["File reader<br/>PDF, Word, text"]
        R["Background runner<br/>one review at a time"]
        P["LangGraph pipeline"]
        B["Playbook rules<br/>plain Python"]
    end
    D[("Database<br/>SQLite or Postgres")]
    G["Groq<br/>two AI models"]

    U <--> A
    A --> F
    A --> R
    R --> P
    P --> B
    P <--> G
    A <--> D
    R --> D
```

### What happens to a contract

Blue steps use an AI model. Green steps are plain Python.

```mermaid
flowchart TD
    A["Split into clauses"] --> B["Reader<br/>finds facts and exact quotes"]
    A --> C["Second Reader<br/>same job, different model"]
    B --> D["Check playbook<br/>compares facts with the rules"]
    C --> D
    D --> E["Meaning Reader<br/>looks for hidden meanings"]
    E -->|"something to fix"| F["Drafter<br/>writes new wording"]
    E -->|"nothing to fix"| I
    F --> G["Critic<br/>reads the new wording from scratch"]
    G --> H["Recheck<br/>tests it against the rules"]
    H -->|"failed: one more try"| F
    H -->|"done"| I["Route<br/>suggest it, or ask a person"]
    I --> J(["You decide"])

    classDef ai fill:#dbe7ff,stroke:#1b4fc4,color:#17201c
    classDef code fill:#d9efe6,stroke:#0e5a47,color:#17201c
    classDef person fill:#fff3dc,stroke:#8a5200,color:#17201c
    class B,C,E,F,G ai
    class A,D,H,I code
    class J person
```

### Built with

| Part | Tools |
| --- | --- |
| Pages | React, TypeScript, Vite, Tailwind |
| Server | Python, FastAPI, LangGraph, SQLAlchemy |
| AI models | `openai/gpt-oss-120b` and `openai/gpt-oss-20b`, through Groq |
| Database | SQLite on a laptop, Postgres when deployed |
| Hosting | One Docker image, with settings for Render in [`render.yaml`](render.yaml) |

### Where things are

```text
backend/app/        the server: API, pipeline, AI steps, rule checks, file reading
backend/data/       the playbook and the sample contracts
backend/tests/      server tests, with the AI models replaced by fakes
frontend/src/       the pages
docs/SPEC.md        what we set out to build
docs/EVAL.md        real results, including mistakes
docs/BUILD_LOG.md   what broke, why, and how we fixed it
DESIGN.md           how the pages should look and behave
```

## How it decides when to ask you

We do not show a made-up confidence score. A suggestion must pass four checks:

| Check | The question it answers |
| --- | --- |
| **Quote is real** | Are the quoted words really in the clause? |
| **Readers agree** | Did two different AI models find the same facts? |
| **Rule is clear** | Do the rule and the clause give a clear answer? |
| **Rewrite holds** | Does the new wording meet the rule and change nothing else? |

If all four pass, you get a **suggestion**. If any fails, you get a **question** that says what is uncertain. A clause with a hidden meaning always goes to a person.

## Results so far

These are from real AI runs on 30 December 2026. Results can differ from run to run.

| Test | Result |
| --- | --- |
| Northwind sample, 7 known problems | All 7 found. 4 got a suggestion and 3 went to a person. |
| Hidden meanings, 8 planted in 2 contracts | All 8 found |
| Time for a full Northwind review | 18 to 76 seconds over 4 runs |

This is a small test on a few short contracts, so it is not proof of accuracy. An early run also raised 7 false alarms on Northwind. After a fix, a repeat of that step raised none. The full story is in [`docs/EVAL.md`](docs/EVAL.md).

## Run it yourself

You need Python 3.12, Node.js 24 and a Groq API key.

**1. Settings.** Create a file named `.env` in the main folder. Never commit it.

```text
GROQ_API_KEY=your-key
PRIMARY_MODEL=openai/gpt-oss-120b
SECOND_MODEL=openai/gpt-oss-20b
```

`DATABASE_URL` is optional. Without it, a local SQLite file is used.

**2. Server.** From the main folder:

```bash
pip install -r requirements.txt
uvicorn app.main:app --app-dir backend --port 8000
```

**3. Pages.** In a second terminal:

```bash
cd frontend
npm ci
npm run dev
```

Open the address it prints, usually http://localhost:5173.

**Only want to look around?** Run `npm run dev:mock` instead of `npm run dev`. It uses made-up data and needs no server or key.

**Tests.** They need no network and no key.

```bash
pytest
cd frontend && npm test
```

## Safety and privacy

- Contract text is treated as untrusted. The AI is told never to follow instructions found inside a contract.
- The API key stays on the server. It is never sent to the browser.
- Logs hold step names and times, never contract text.
- Contract text is sent to Groq for reading and is stored in the app's database. Use only contracts you are allowed to share that way.
- There is no login. Anyone with the link to a review can open it.

## Known limits

- It cannot read scanned PDFs.
- Files can be up to 5 MB and contracts up to 40,000 characters.
- Reviews run one at a time, so a second one waits its turn.
- If you reload during a review, the contract text is hidden until the review is done.
- Export to Word with tracked changes is not built.
- Explanations of hidden meanings are written by AI and can be wrong.
- It helps you read a contract. It is not legal advice.

We also left out accounts, a playbook editor and extra servers, to keep a one-day project small enough to test well.

## Updates after submission

Anything merged into `main` after 7:44 PM IST on 30 December 2026 is listed here.

- **Report in everyday words.** The summary now starts with "In short", explains each clause under four plain headings, and ends with next steps.
- **This README**, with the architecture diagrams and pictures.

---

Built with Claude Code.
