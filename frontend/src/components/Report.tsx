import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { diffWords } from '../lib/diff'
import { loadReply, saveReply } from '../lib/drafts'
import { vendorChanges, vendorReply } from '../lib/reply'
import {
  bodies, changedSentences, changeReason, clauseName, finalText, reportGroups, reportSentence, type ReportGroups,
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
        <SummaryTab groups={groups} />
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

function SummaryTab({ groups }: { groups: ReportGroups }) {
  const { changes, escalated, kept, undecided, unchecked } = groups
  const counts: [number, string][] = [
    [changes.length, 'to send'],
    [escalated.length, 'escalated'],
    [kept.length, 'kept as written'],
    [undecided.length, 'no decision'],
    [unchecked.length, 'not checked'],
  ]
  return (
    <div className="flex flex-col gap-10">
      <dl className="grid grid-cols-2 gap-3 wide:grid-cols-5 print:grid-cols-5">
        {counts.map(([n, word]) => (
          <div key={word} className="card flex flex-col-reverse p-4">
            <dt className="text-ink-soft">{word}</dt>
            <dd className="text-30 font-semibold">{n}</dd>
          </div>
        ))}
      </dl>
      <Group title="Changes to send" clauses={changes}>
        {(clause) => <Change clause={clause} />}
      </Group>
      <Group title="Escalated" clauses={escalated}>
        {(clause) => <Said label="Reviewer's note" text={clause.decision?.answer} none="No note was written." />}
      </Group>
      <Group title="Kept as written" clauses={kept}>
        {(clause) => (
          <Said
            label="Reason"
            text={clause.decision?.answer}
            none={
              clause.decision?.action === 'reject' ? 'The suggested change was rejected.' : 'No reason was written.'
            }
          />
        )}
      </Group>
      <Group title="No decision" clauses={undecided}>
        {(clause) => <p>{changeReason(clause)} The original wording stays.</p>}
      </Group>
      <Group title="Not checked by any rule" clauses={unchecked}>
        {(clause) =>
          clause.uncovered_terms.length > 0 ? (
            <ul className="flex flex-col gap-2">
              {clause.uncovered_terms.map((term) => (
                <li key={term.quote}>
                  <q className="font-serif">{term.quote}</q> {term.why_it_matters}
                </li>
              ))}
            </ul>
          ) : (
            <p>No playbook rule covers this clause. Read it yourself.</p>
          )
        }
      </Group>
    </div>
  )
}

function Group(props: { title: string; clauses: ClauseResult[]; children: (clause: ClauseResult) => ReactNode }) {
  const { title, clauses, children } = props
  if (clauses.length === 0) return null
  return (
    <section>
      <h2 className="text-22 font-semibold">{title}</h2>
      <ul className="mt-3 flex flex-col gap-3">
        {clauses.map((clause) => (
          <li key={clause.clause_id} className="card p-4 wrap-anywhere wide:p-5 print:break-inside-avoid">
            <h3 className="mb-2 text-17 font-semibold">{clauseName(clause)}</h3>
            {children(clause)}
          </li>
        ))}
      </ul>
    </section>
  )
}

const Said = ({ label, text, none }: { label: string; text?: string | null; none: string }) =>
  text ? (
    <p>
      <span className="text-ink-soft">{label}:</span> {text}
    </p>
  ) : (
    <p>{none}</p>
  )

function Change({ clause }: { clause: ClauseResult }) {
  const [full, setFull] = useState(false)
  const { before, after } = bodies(clause)
  const rows = full ? [{ before, after }] : changedSentences(before, after)
  return (
    <>
      <p>{changeReason(clause)}</p>
      <div className="mt-4 flex flex-col gap-4">
        {rows.map((row, i) => (
          <div key={i} className="grid gap-4 wide:grid-cols-2 wide:gap-8 print:grid-cols-2">
            <Side title="Before" row={row} kind="del" empty="Not in the original." />
            <Side title="After" row={row} kind="ins" empty="Removed." />
          </div>
        ))}
      </div>
      <button type="button" className="link mt-3 py-1 print:hidden" aria-expanded={full} onClick={() => setFull(!full)}>
        {full ? 'Show only the changes' : 'Show full clause'}
      </button>
    </>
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
        Accepted and edited wording is in place. Escalated and undecided clauses keep the original wording.
      </p>
      <div className="card mt-4 px-4 py-6 wide:px-16 wide:py-12 print:border-0 print:p-0">
        <div className="mx-auto max-w-[620px] print:max-w-none">
        {review.preamble && <div className="contract mb-6">{review.preamble}</div>}
        {review.clauses.map((clause) => {
          const label =
            clause.decision?.action === 'escalate' ? 'Escalated' : open.has(clause) ? 'No decision' : null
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
