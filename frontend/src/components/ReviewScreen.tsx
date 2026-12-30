import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { api } from '../api'
import { changeDraft, clearDrafts, loadDrafts } from '../lib/drafts'
import { messageOf } from '../lib/errors'
import { matches, needsAction, ruleName, tabStatus, trapsOf, type Filter } from '../lib/review'
import { trackSave } from '../lib/saving'
import { setTabStatus } from '../lib/tabs'
import type { DecisionRequest, Review } from '../types'
import { ClauseRow } from './ClauseRow'
import { FinishBar } from './FinishBar'
import { Summary } from './Summary'
import { Tracker } from './Tracker'
import { VendorReply } from './VendorReply'

const NO_DRAFT = {}

export const clauseDomId = (clauseId: string) => `clause-${clauseId}`

/** Scrolls to a clause and puts the keyboard focus on it. */
export function goToClause(clauseId: string) {
  const heading = document.getElementById(clauseDomId(clauseId))
  heading?.scrollIntoView({ block: 'start' })
  heading?.focus({ preventScroll: true })
}

export function ReviewScreen({ first, runAgain }: { first: Review; runAgain: ReactNode }) {
  const [review, setReview] = useState(first)
  const [selected, setSelected] = useState<string | null>(null)
  const [filter, setFilter] = useState<Filter | null>(null)
  const [saving, setSaving] = useState<ReadonlySet<string>>(new Set())
  const [drafts, setDrafts] = useState(() => loadDrafts(first.id))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const summary = useRef<HTMLHeadingElement>(null)
  const justFinished = useRef(false)

  useEffect(() => {
    if (!review.finished_at || !justFinished.current) return
    window.scrollTo(0, 0)
    summary.current?.focus({ preventScroll: true })
  }, [review.finished_at])

  useEffect(() => setTabStatus(review.id, tabStatus(review)), [review])

  async function decide(clauseId: string, request: DecisionRequest) {
    const before = review.clauses.find((c) => c.clause_id === clauseId)?.decision ?? null
    const { action, final_text, answer } = request
    const show = (decision: typeof before) =>
      setReview((r) => ({
        ...r,
        clauses: r.clauses.map((c) => (c.clause_id === clauseId ? { ...c, decision } : c)),
      }))

    show(action === 'undo' ? null : { action, final_text, answer })
    setErrors(({ [clauseId]: _, ...rest }) => rest)
    setSaving((s) => new Set(s).add(clauseId))
    try {
      await trackSave(review.id, api.decide(review.id, clauseId, request))
      // The draft goes only once the choice is saved. Undoing an accepted answer brings the answer back.
      const answer = action === 'undo' && before?.action !== 'escalate' ? before?.answer : null
      changeDraft(review.id, clauseId, null)
      setDrafts(answer ? changeDraft(review.id, clauseId, { answer }) : loadDrafts(review.id))
    } catch (e) {
      show(before)
      setErrors((all) => ({
        ...all,
        [clauseId]: `That was not saved, so this clause is back to how it was. ${messageOf(e)}`,
      }))
    } finally {
      setSaving((s) => {
        const next = new Set(s)
        next.delete(clauseId)
        return next
      })
    }
  }

  async function finish() {
    await api.finish(review.id)
    justFinished.current = true
    clearDrafts(review.id)
    setDrafts({})
    setFilter(null)
    setReview((r) => ({ ...r, finished_at: new Date().toISOString() }))
  }

  function pickFilter(next: Filter | null) {
    setFilter(next)
    const target = next && review.clauses.find((c) => matches(c, next))
    if (!target) return
    setSelected(target.clause_id)
    requestAnimationFrame(() =>
      document.getElementById(clauseDomId(target.clause_id))?.scrollIntoView({ block: 'center' }),
    )
  }

  function openClause(clauseId: string) {
    setSelected(clauseId)
    goToClause(clauseId)
  }

  const notFound = review.rules_not_found ?? []

  return (
    <>
      <main className="mx-auto max-w-[1360px] px-4 py-6 wide:px-6">
        {review.finished_at && (
          <>
            <Summary ref={summary} review={review} />
            <VendorReply review={review} />
          </>
        )}
        <ResultLine review={review} filter={filter} onFilter={pickFilter} />
        {review.cached && (
          <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-ink-soft">
            This is a saved result from an earlier review of the same text. {runAgain}
          </p>
        )}

        <Tracker
          clauses={review.clauses}
          drafts={drafts}
          selected={selected}
          finished={review.finished_at !== null}
          onOpen={openClause}
        />

        <div className="mt-6">
          {review.preamble && (
            <Row
              edge="top"
              clause={<div className="contract py-2">{review.preamble}</div>}
            />
          )}
          {review.clauses.map((clause, i) => (
            <ClauseRow
              key={clause.clause_id}
              clause={clause}
              edge={
                i === 0 && !review.preamble ? 'top' : i === review.clauses.length - 1 ? 'bottom' : undefined
              }
              selected={selected === clause.clause_id}
              hideNote={!matches(clause, filter)}
              locked={review.finished_at !== null}
              saving={saving.has(clause.clause_id)}
              error={errors[clause.clause_id]}
              draft={drafts[clause.clause_id] ?? NO_DRAFT}
              onDraft={(patch) => setDrafts(changeDraft(review.id, clause.clause_id, patch))}
              onSelect={() => setSelected(clause.clause_id)}
              onShowNote={() => setFilter((f) => (matches(clause, f) ? f : null))}
              onDecide={(request) => decide(clause.clause_id, request)}
            />
          ))}
        </div>

        {notFound.length > 0 && (
          <section className="mt-6 rounded border border-line bg-sheet p-4 wide:max-w-[60%] wide:px-10">
            <h2 className="text-17 font-semibold">Not found in this contract</h2>
            <p className="mt-1 text-ink-soft">The playbook has these rules, but no clause to check them against.</p>
            <dl className="mt-3 flex flex-col gap-3">
              {notFound.map((rule) => (
                <div key={rule.rule_id}>
                  <dt className="font-medium">{ruleName(rule.rule_id)}</dt>
                  <dd>{rule.rule_text}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </main>
      {!review.finished_at && (
        <FinishBar
          review={review}
          drafts={drafts}
          selected={selected}
          saving={saving.size > 0}
          onOpen={openClause}
          onFinish={finish}
        />
      )}
    </>
  )
}

/** One strip of the contract sheet, with its note beside it, or under it on a phone. */
export function Row(props: {
  clause: ReactNode
  note?: ReactNode
  edge?: 'top' | 'bottom'
  selected?: boolean
  onSelect?: () => void
}) {
  const { clause, note, edge, selected, onSelect } = props
  return (
    <div className="wide:grid wide:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] wide:gap-x-6">
      <div
        className={`border-x border-line px-4 py-3 wide:px-10 ${edge === 'top' ? 'rounded-t border-t wide:pt-8' : ''} ${
          edge === 'bottom' ? 'rounded-b border-b wide:pb-8' : ''
        } ${selected ? 'bg-picked outline-2 -outline-offset-2 outline-action' : 'bg-sheet'}`}
        onClick={onSelect && (() => window.getSelection()?.isCollapsed !== false && onSelect())}
      >
        {clause}
      </div>
      {note && (
        <div className="py-3" onClick={onSelect} onFocus={onSelect}>
          {note}
        </div>
      )}
    </div>
  )
}

function ResultLine(props: { review: Review; filter: Filter | null; onFilter: (f: Filter | null) => void }) {
  const { review, filter, onFilter } = props
  const count = (f: Filter) => review.clauses.filter((c) => matches(c, f)).length
  const unchecked = count('unchecked')
  const hidden = review.clauses.reduce((sum, c) => sum + trapsOf(c).length, 0)
  const parts: [Filter, number, string][] = [
    ['suggested', count('suggested'), count('suggested') === 1 ? 'change suggested' : 'changes suggested'],
    ['needs_you', count('needs_you'), count('needs_you') === 1 ? 'needs your decision' : 'need your decision'],
    ['hidden', hidden, hidden === 1 ? 'hidden meaning found' : 'hidden meanings found'],
    ['compliant', count('compliant'), count('compliant') === 1 ? 'follows the playbook' : 'follow the playbook'],
    ['unchecked', unchecked, unchecked === 1 ? 'has terms no rule checked' : 'have terms no rule checked'],
  ]
  const clean = !review.clauses.some(needsAction)

  return (
    <div>
      <h1 className="text-22 leading-[1.6] font-semibold">
        {clean && 'No deviations found. '}
        {parts
          .filter(([, n]) => n > 0)
          .map(([key, n, words]) => (
            <Fragment key={key}>
              <button
                type="button"
                aria-pressed={filter === key}
                className={`rounded text-left underline underline-offset-4 hover:decoration-2 ${
                  filter === key ? 'bg-action text-sheet' : 'decoration-ink-soft'
                }`}
                onClick={() => onFilter(filter === key ? null : key)}
              >
                {n} {words}
              </button>
              .{' '}
            </Fragment>
          ))}
      </h1>
      {hidden === 0 && <p className="mt-1">No hidden meanings were found. Still read the contract yourself.</p>}
      <p className="mt-1 text-ink-soft" role="status">
        {filter ? 'Only these notes are shown. ' : 'Select a count to show only those notes.'}
        {filter && (
          <button type="button" className="link" onClick={() => onFilter(null)}>
            Show all notes
          </button>
        )}
      </p>
    </div>
  )
}
