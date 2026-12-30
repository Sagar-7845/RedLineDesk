import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { diffWords } from '../lib/diff'
import { loadReply, saveReply } from '../lib/drafts'
import { vendorChanges, vendorReply } from '../lib/reply'
import { inShort, legalWords, nextSteps, NOT_LEGAL_ADVICE, plainClause } from '../lib/plain'
import {
  bodies, changedSentences, clauseName, finalText, isChanged, reportGroups, reportSentence, type ReportGroups,
} from '../lib/report'
import type { ClauseResult, Review } from '../types'

const TABS = ['Summary', 'Final contract', 'Reply to vendor'] as const

export function Report({ review, onBack }: { review: Review; onBack: () => void }) {
  const [tab, setTab] = useState(0)
  const groups = useMemo(() => reportGroups(review), [review])
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus({ preventScroll: true }), [])

  function move(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!step) return
    const next = (tab + step + TABS.length) % TABS.length
    setTab(next)
    document.getElementById(`report-tab-${next}`)?.focus()
  }

  return (
    <main className="mx-auto max-w-[1080px] px-4 py-6 wide:px-6 wide:py-10 print:max-w-none print:p-0">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 ref={title} tabIndex={-1} className="text-22 font-semibold outline-none wrap-anywhere wide:text-30">
            {review.title}
          </h1>
          <p className="mt-1 text-ink-soft">
            Finished {new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' }).format(new Date(review.finished_at!))}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <button type="button" className="btn" onClick={onBack}>
            Back to review
          </button>
          <button type="button" className="btn btn-main" onClick={() => window.print()}>
            Print or save as PDF
          </button>
        </div>
      </div>
      <p className="mt-4 text-17 font-medium">{reportSentence(groups)}</p>

      <div role="tablist" aria-label="Report" className="mt-6 flex border-b border-line print:hidden" onKeyDown={move}>
        {TABS.map((name, i) => (
          <button
            key={name}
            type="button"
            role="tab"
            id={`report-tab-${i}`}
            aria-selected={tab === i}
            aria-controls={`report-panel-${i}`}
            tabIndex={tab === i ? 0 : -1}
            className={`-mb-px min-h-11 border-b-3 px-2.5 py-2 text-13 whitespace-nowrap -outline-offset-2 wide:px-5 wide:text-15 ${
              tab === i ? 'border-action font-semibold' : 'border-transparent text-ink-soft hover:border-line hover:text-ink'
            }`}
            onClick={() => setTab(i)}
          >
            {name}
          </button>
        ))}
      </div>

      <Panel index={0} shown={tab === 0} printed>
        <SummaryTab review={review} groups={groups} />
      </Panel>
      <Panel index={1} shown={tab === 1} printed>
        <FinalContract review={review} groups={groups} />
      </Panel>
      <Panel index={2} shown={tab === 2}>
        <ReplyTab review={review} />
      </Panel>
    </main>
  )
}

/** Every tab stays on the page, so typed text is kept and the first two can print together. */
function Panel(props: { index: number; shown: boolean; printed?: boolean; children: ReactNode }) {
  const { index, shown, printed, children } = props
  return (
    <div
      role="tabpanel"
      id={`report-panel-${index}`}
      aria-labelledby={`report-tab-${index}`}
      className={`pt-6 ${shown ? '' : 'hidden'} ${printed ? 'print:block' : 'print:hidden'}`}
    >
      {children}
    </div>
  )
}

function SummaryTab({ review, groups }: { review: Review; groups: ReportGroups }) {
  const short = useMemo(() => inShort(review, groups), [review, groups])
  const steps = useMemo(() => nextSteps(review, groups), [review, groups])
  return (
    <div className="flex flex-col gap-10">
      <section className="card border-l-4 border-l-action p-4 wrap-anywhere wide:p-6 print:break-inside-avoid">
        <h2 className="text-22 font-semibold">In short</h2>
        <div className="mt-2 flex max-w-[68ch] flex-col gap-2 text-17">
          {short.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </section>
      <p className="-mb-6 text-ink-soft">Clause by clause. “You” means Zycus.</p>
      <Group title="Changes to send" clauses={groups.changes} />
      <Group title="Waiting for an answer" clauses={groups.escalated} />
      <Group title="No decision yet" clauses={groups.undecided} />
      <Group title="Kept as written" clauses={groups.kept} />
      <Group title="Read these yourself" clauses={groups.unchecked} />
      <Group title="No problem found" clauses={groups.fine} />
      <section className="print:break-inside-avoid">
        <h2 className="text-22 font-semibold">Next steps</h2>
        <ol className="mt-3 flex max-w-[68ch] list-decimal flex-col gap-2 pl-6 text-17">
          {steps.map((step) => (
            <li key={step} className="pl-1">
              {step}
            </li>
          ))}
        </ol>
        <p className="mt-6 text-ink-soft">{NOT_LEGAL_ADVICE}</p>
      </section>
    </div>
  )
}

function Group({ title, clauses }: { title: string; clauses: ClauseResult[] }) {
  if (clauses.length === 0) return null
  return (
    <section>
      <h2 className="text-22 font-semibold">{title}</h2>
      <ul className="mt-3 flex flex-col gap-3">
        {clauses.map((clause) => (
          <li key={clause.clause_id} className="card p-4 wrap-anywhere wide:p-5 print:break-inside-avoid">
            <ClauseCard clause={clause} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function ClauseCard({ clause }: { clause: ClauseResult }) {
  const { says, matters, changed, next } = plainClause(clause)
  const heading = legalWords(clause.heading)[0]
  const note = clause.decision?.answer
  return (
    <>
      <h3 className="text-17 font-semibold">
        {clauseName(clause)}
        {heading && <span className="font-normal text-ink-soft"> ({heading.meaning})</span>}
      </h3>
      <dl className="mt-3 flex flex-col gap-3">
        <Answer label="What the contract says" lines={says} />
        <Answer label="Why it matters to you" lines={matters} />
        <Answer label="What we changed" lines={changed}>
          {!isChanged(clause) && note && (
            <p>
              <span className="text-ink-soft">Reviewer's note:</span> {note}
            </p>
          )}
          {isChanged(clause) && <ExactWords clause={clause} />}
        </Answer>
        <Answer label="What to do next" lines={next} strong />
      </dl>
    </>
  )
}

function Answer(props: { label: string; lines: string[]; strong?: boolean; children?: ReactNode }) {
  const { label, lines, strong, children } = props
  return (
    <div className="grid gap-x-6 gap-y-0.5 wide:grid-cols-[180px_minmax(0,1fr)] print:grid-cols-[150px_minmax(0,1fr)]">
      <dt className="text-ink-soft">{label}</dt>
      <dd className={`flex max-w-[76ch] flex-col gap-1 ${strong ? 'font-medium' : ''}`}>
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {children}
      </dd>
    </div>
  )
}

/** The old and new wording, for anyone who wants to check it. */
function ExactWords({ clause }: { clause: ClauseResult }) {
  const [open, setOpen] = useState(false)
  const [full, setFull] = useState(false)
  const { before, after } = bodies(clause)
  const rows = full ? [{ before, after }] : changedSentences(before, after)
  return (
    <div>
      <button type="button" className="link py-1 print:hidden" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Hide the exact wording' : 'Show the exact wording'}
      </button>
      {open && (
        <>
          <div className="mt-2 flex flex-col gap-4">
            {rows.map((row, i) => (
              <div key={i} className="grid gap-4 wide:grid-cols-2 wide:gap-8 print:grid-cols-2">
                <Side title="Before" row={row} kind="del" empty="Not in the original." />
                <Side title="After" row={row} kind="ins" empty="Removed." />
              </div>
            ))}
          </div>
          <button
            type="button"
            className="link mt-3 py-1 print:hidden"
            aria-expanded={full}
            onClick={() => setFull(!full)}
          >
            {full ? 'Show only the changes' : 'Show full clause'}
          </button>
        </>
      )}
    </div>
  )
}

/** One version of the text, with only its own side of the changes marked. */
function Side(props: { title: string; row: { before: string; after: string }; kind: 'del' | 'ins'; empty: string }) {
  const { title, row, kind, empty } = props
  const other = kind === 'del' ? 'ins' : 'del'
  const Mark = kind
  const parts = diffWords(row.before, row.after).filter((p) => p.kind !== other)
  const text = kind === 'del' ? row.before : row.after
  return (
    <div className="min-w-0">
      <h4 className="text-13 font-medium text-ink-soft">{title}</h4>
      {text ? (
        <p className="mt-1 font-serif text-17 leading-[1.6] whitespace-pre-wrap">
          {parts.map((part, i) => {
            if (part.kind === 'same') return part.text
            // The space around a removed word belongs to the hidden side, so give it back.
            const next = parts[i + 1]?.text ?? ' '
            const gap = kind === 'del' && !/\s$/.test(part.text) && /^[\p{L}\p{N}(]/u.test(next) ? ' ' : ''
            return (
              <span key={i}>
                <Mark>{part.text}</Mark>
                {gap}
              </span>
            )
          })}
        </p>
      ) : (
        <p className="mt-1 text-ink-soft">{empty}</p>
      )}
    </div>
  )
}

function FinalContract({ review, groups }: { review: Review; groups: ReportGroups }) {
  const open = new Set(groups.undecided)
  return (
    <section>
      <h2 className="text-22 font-semibold">Final contract</h2>
      <p className="mt-1 text-ink-soft">
        Accepted and edited wording is in place. Clauses waiting for an answer or without a decision keep the original wording.
      </p>
      <div className="card mt-4 px-4 py-6 wide:px-16 wide:py-12 print:border-0 print:p-0">
        <div className="mx-auto max-w-[620px] print:max-w-none">
        {review.preamble && <div className="contract mb-6">{review.preamble}</div>}
        {review.clauses.map((clause) => {
          const label =
            clause.decision?.action === 'escalate' ? 'Waiting for an answer' : open.has(clause) ? 'No decision' : null
          return (
            <div key={clause.clause_id} className="mb-6 last:mb-0">
              {label && (
                <p className="mb-1">
                  <span className="rounded bg-ask-soft px-2 py-0.5 text-13 font-semibold text-ask">{label}</span>
                </p>
              )}
              <div className="contract">{finalText(clause)}</div>
            </div>
          )
        })}
        </div>
      </div>
    </section>
  )
}

function ReplyTab({ review }: { review: Review }) {
  const changes = useMemo(() => vendorChanges(review), [review])
  const [text, setText] = useState(() => loadReply(review.id) ?? vendorReply(changes))
  const [copied, setCopied] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied('Copied.')
    } catch {
      box.current?.focus()
      box.current?.select()
      setCopied('Your browser blocked copying. The text is selected, so copy it with the keyboard or the menu.')
    }
  }

  return (
    <section>
      <h2 className="text-22 font-semibold">Reply to vendor</h2>
      {changes.length === 0 ? (
        <p className="mt-2">No wording was changed, so there is nothing to send.</p>
      ) : (
        <>
          <p className="mt-1 text-ink-soft">
            Only the changed sentences are here. Edit anything you like. Nothing is sent automatically.
          </p>
          <label htmlFor="vendor-reply" className="mt-4 block font-medium">
            Message
          </label>
          <textarea
            ref={box}
            id="vendor-reply"
            className="field mt-1 block h-[max(360px,55vh)] resize-y p-4 leading-[1.6]"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              saveReply(review.id, e.target.value)
              setCopied('')
            }}
          />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-main" onClick={copy}>
              Copy
            </button>
            <p role="status">{copied}</p>
          </div>
        </>
      )}
    </section>
  )
}
