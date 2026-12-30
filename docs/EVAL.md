# Evaluation

Real Groq calls on 30 December 2026. The models are not fully repeatable, even at temperature 0, so another run can differ. `clean` and `tricky` have not been run for real yet.

## Meaning Reader: planted traps

One full pipeline run on each contract. "Hidden meanings" was supplied with the task. "Fenwick" was written for this test, and none of its wording is in the prompt.

| Contract | Planted traps | Caught | Missed | Safe clauses | Wrongly flagged as a trap |
| --- | --- | --- | --- | --- | --- |
| Hidden meanings | 5 | 5 | 0 | 1 | 0 |
| Fenwick | 3 | 3 | 0 | 3 | 0 |

| Contract | Clause | Kind it chose | Note |
| --- | --- | --- | --- |
| Hidden meanings | 1 Term | one_sided_control | blocked_right would also fit |
| Hidden meanings | 2 Payment | silence_as_consent | Its example invented "two days" |
| Hidden meanings | 3 Data | narrowed_definition | Its example got the parties muddled |
| Hidden meanings | 4 Service Levels | one_sided_control | "reasonable efforts" in the same clause was not flagged as a trap |
| Hidden meanings | 5 Order of Terms | override | |
| Fenwick | 1 Termination | hidden_exception | We expected blocked_right |
| Fenwick | 3 Support | weak_promise | Its safer words had a blank, "X business days". Code now removes such words. |
| Fenwick | 6 Price | one_sided_control | |

In the Fenwick run the three safe clauses had no trap, but two of them (Payment and Data) still became needs_you. The Second Reader's own model failed twice, so both readings came from one model.

## Meaning Reader: a failure on Northwind, and the fix

Northwind has open deviations and no planted trap. The first full run with this agent reported 7 traps, all of them repeats of playbook findings. All 7 were wrong, and four clauses moved from suggested to needs_you.

After the fix (see BUILD_LOG.md) we ran this one agent again on all three contracts:

| Contract | Traps found | Wrong |
| --- | --- | --- |
| Northwind | 0 | 0 |
| Fenwick | 3 of 3 | 0 |
| Hidden meanings | 5 of 5 | 0 |

The two planted contracts were already known to us by then, so this second check is weaker proof than a new contract would be. The saved files for them in backend/data/dev are from the first runs, before the fix.

## Full pipeline: Northwind, latest run

75.0 seconds, 22,411 tokens. No traps reported.

| Clause | Rule | Verdict | Finding status | Failed checks |
| --- | --- | --- | --- | --- |
| 1 | termination_notice | deviation | suggested | none |
| 1 | auto_renewal | deviation | suggested | none |
| 2 | payment_terms | deviation | suggested | none |
| 3 | liability_cap | deviation | needs_you | Rule is clear |
| 4 | indemnification | deviation | needs_you | Rewrite holds |
| 5 | data_ownership | deviation | suggested | none |
| 6 | governing_law | deviation | needs_you | Rule is clear |
| 7, 8 | none | - | not_covered | - |

All seven expected deviations were found. Clause 4 went to a person because both drafts made the two indemnities unequal, and the recheck caught it. The payment draft says "within Net 30 days of receipt", which is clumsy.

Times for full Northwind runs through the finished API or script: 17.8, 75.9, 36.3 and 75.0 seconds. Most of the difference is retries and waiting for Groq's free token limit.
