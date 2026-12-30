# DESIGN.md

## Idea
A lawyer's marked-up copy. The contract is a sheet of paper in the middle, with edits written on it and notes in the margin beside the clause they refer to. This is a working tool, so the first screen is the product, not a landing page.

## Colour
| Token | Value | Use |
| --- | --- | --- |
| desk | #E9ECEA | Page background |
| sheet | #FFFFFF | Contract and notes |
| ink | #17201C | Main text |
| ink-soft | #55615B | Secondary text |
| line | #CDD3CF | Borders |
| action | #0E5A47 | Main button, focus ring, selected clause |
| cut | #B3261E | Deleted words only, struck through or crossed by the pen line |
| add | #1B4FC4 | Inserted words only, underlined or written above |
| ask | #8A5200 on #FFF3DC | Needs you |

Red and blue belong to the redline, as in Word. Never use them for buttons, badges or decoration. Never show a state by colour alone.

## Type
- Interface: Instrument Sans, 400, 500, 600
- Contract text: Source Serif 4, 400, 17px, line height 1.65, at most 68 characters per line
- Sizes: 13, 15, 17, 22, 30. Nothing smaller than 13. Tabular numbers for times and counts.
- Self-host with @fontsource. Sentence case everywhere.

## Layout
- Top bar: product name and main menu.
- On review pages only, one slim row of open contract tabs with name and status. It never scrolls. Contracts that do not fit are under My reviews.
- The browser stores only review ids and titles, besides unsaved drafts. Contract text stays in memory.
- Below it, one line of result: "7 changes to make. 2 need your decision." The counts filter the list.
- Desktop: contract sheet on the left (about 60%), margin notes on the right, each aligned with its clause. Selecting either one highlights both.
- Below 900px: each note sits directly under its clause. No sideways scrolling at 360px.
- Spacing steps 4, 8, 12, 16, 24, 40. Corner radius 4px. Borders, not shadows.

## Start screen
Heading: "Review a vendor contract before you sign", with one line below it. A large drop area is the main element, with "Paste text" and "Try a sample" beside it. The text box shows only after a file, paste or sample is chosen. Samples are cards with one line on what each demonstrates. One marked clause, labelled "Example", shows the pen marks. A small line reads "Demo only. Do not paste a real contract."

## While it runs
Show the nine pipeline steps by name ("Meaning reader" comes after "Check playbook") with a live state and time, next to the contract, which is already readable. Use skeleton notes at fixed heights so nothing jumps. Never use a full-page spinner.

A round magnifying glass with a thin ink rim and a handle glides over the contract and shows the real text about 1.5 times larger. It follows the mouse while the mouse is over the contract, and stops when the review ends. It is decoration: it uses transform only, is hidden from screen readers, and stays still for reduced motion. A caption above the contract names the step that is really running. Nothing hints at a problem before the result arrives.

## A margin note
1. Status in words: "Suggested change", "Needs you", "Follows the playbook" or "No rule covers this"
2. Severity in words: "Negotiate" or "Escalate"
3. One sentence: what the clause says against what the playbook asks
4. If it needs you: the exact question, in the ask colour
5. Buttons: Accept, Edit, Reject, Escalate. After a choice, show the result and Undo.
6. "Why?" opens the four checks, each passed or failed with its reason, the playbook rule, and what each Reader found

Only the selected clause's note is fully open. The others are short: status, one line and buttons. On desktop the contract runs without gaps, the open note lines up with its clause, and the others move to make room. A thin line at the top says how many clauses are decided. Order notes by clause.

Accept, Edit and Reject show only where there is something to decide. With no suggested rewrite, "Keep as written" replaces Accept and needs a short reason.

## Clause tracker
A compact list above the contract. Each clause has one state in words: To review, In progress, Decided, Escalated or No action needed. The counts filter the list. One click jumps to the clause, and "Next open clause" goes to the next one without a decision.

- Half-typed answers, edits and notes are kept in this browser until they are saved, cancelled or the review is finished. That clause shows "In progress".
- "Escalate" asks for a short note. It counts as decided, keeps the original wording, and has its own group in the summary.

## Redline
- A short replacement looks like a lawyer's pen: a thin, slightly uneven red line through the old words, and the new words above them in blue. The line of text grows to make room, so nothing overlaps.
- Longer changes, and words only added or only removed, stay inline: struck through in red, underlined in blue.
- Always del and ins elements.

## Reply to vendor
A tab of the report. Short and editable. For each change: clause, only the changed sentences, and one polite line of reason. It never includes internal notes, severity, answers, escalated, rejected, undecided or unchanged clauses. Edits are kept when switching tabs. "Copy" copies it. The text says that nothing is sent automatically.

## Report
Finishing opens the report, and a finished review opens on it after a reload. Header: title, date and one plain sentence. Three tabs, one at a time: "Summary", "Final contract", "Reply to vendor".

- Summary, for a reader with no legal knowledge. Everything is chosen in code from the review results and the decisions, and gaps are said, not filled.
  - It starts with "In short": what the contract is, whether it is ready to sign, the main risks (three at most), and what was not checked. Four sentences at most.
  - Then every clause once, grouped as Changes to send, Waiting for an answer, No decision yet, Kept as written, Read these yourself, and No problem found. Empty groups are hidden. Each clause answers: What the contract says, Why it matters to you, What we changed, What to do next. "Show the exact wording" opens Before and After side by side, and "Show full clause" the whole text.
  - It ends with "Next steps", a short numbered list, and one line saying it is not legal advice.
  - No "deviation", "verdict" or "playbook check". A legal word gets its meaning beside it.
- Final contract: clean text without marks. Clauses waiting for an answer or without a decision are labelled and keep the original wording.
- "Print or save as PDF" prints the summary and the final contract, without menus. "Back to review" opens the review as read-only.

## Main menu
On every page: New review, My reviews, Playbook, How it works. The current page is marked with a line and heavier text. My reviews lists the contracts opened in this browser, grouped as In progress and Finished, including closed tabs.

## Hidden meaning
- In the contract, the exact quote has a dotted ink underline and a small number. Selecting it opens its explanation in the note.
- In the note, under "Hidden meaning": the exact words, "What it looks like" beside "What it really means", "Harm it could do" (the largest text in the note), "Example", "Who benefits", and "Safer wording (a suggestion)".
- The first explanation is open. The others are one line each and open on click.
- When every rule passed, say "The numbers pass, but the meaning may not."
- "Use safer wording" only fills the Edit box. A person checks it and saves it.
- The top line counts them as a filter. With none: "No hidden meanings were found. Still read the contract yourself."

## Motion
Only three things move: a step completing, a redline appearing (200ms fade), and the magnifying glass while a review runs. Respect prefers-reduced-motion.

## States to build
Empty, running, done, saved result, failed (say what happened, with "Try again"), offline, file rejected, and no deviations found.

## Avoid
Gradients, glass effects, dark mode, robot or sparkle icons, emoji, percentages for confidence, charts, cards inside cards, uppercase labels.

## Accessibility
Text contrast at least 4.5:1, visible focus, full keyboard use, real buttons and labels, del and ins elements for the redline, and aria-live for progress.
