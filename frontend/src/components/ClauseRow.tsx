import { useMemo, useState } from 'react'
import type { ClauseDraft } from '../lib/drafts'
import { findQuote, replaceQuote } from '../lib/quote'
import {
  currentText, headingLength, isDecidable, needsAction, passesButHides, proposedWith, trapsOf,
} from '../lib/review'
import type { ClauseResult, DecisionRequest, Trap } from '../types'
import { Actions, type EditFocus } from './Actions'
import { FindingNote } from './FindingNote'
import { Redline } from './Redline'
import { clauseDomId, Row } from './ReviewScreen'
import { goToTrap, TrapNotes } from './TrapNotes'

interface Props {
  clause: ClauseResult
  edge?: 'top' | 'bottom'
  selected: boolean
  hideNote: boolean
  locked: boolean
  saving: boolean
  error?: string
  draft: ClauseDraft
  onDraft: (patch: ClauseDraft) => void
  onSelect: () => void
  /** Clears a filter that hides this note. */
  onShowNote: () => void
  onDecide: (request: DecisionRequest) => void
}

export function ClauseRow(props: Props) {
  const { clause, edge, selected, hideNote, draft, onSelect, onShowNote } = props
  const [openTraps, setOpenTraps] = useState<ReadonlySet<number>>(new Set([0]))
  const answer = draft.answer ?? ''

  const before = clause.original_text
  const after = currentText(clause, answer)
  const cut = headingLength(before, clause.heading)
  const sameHeading = cut > 0 && after.slice(0, cut) === before.slice(0, cut)
  const skip = sameHeading ? cut : 0
  const body = before.slice(skip).trimStart()
  const bodyStart = before.length - body.length

  const marks = useMemo(
    () =>
      trapsOf(clause).flatMap((trap, index) => {
        const found = findQuote(before, trap.quote)
        if (!found || found.end <= bodyStart) return []
        return [{ index, start: Math.max(0, found.start - bodyStart), end: found.end - bodyStart }]
      }),
    [clause, before, bodyStart],
  )

  function openTrap(index: number) {
    onSelect()
    onShowNote()
    setOpenTraps((open) => new Set(open).add(index))
    goToTrap(clause.clause_id, index)
  }

  return (
    <Row
      edge={edge}
      selected={selected}
      onSelect={onSelect}
      clause={
        <section aria-current={selected || undefined}>
          <h2>
            <button
              type="button"
              id={clauseDomId(clause.clause_id)}
              className="rounded text-left font-serif text-17 font-semibold"
              onClick={onSelect}
            >
              {sameHeading ? before.slice(0, cut).trim() : clause.heading || `Clause ${clause.clause_id}`}
            </button>
          </h2>
          <div className="contract">
            <Redline before={body} after={after.slice(skip).trimStart()} marks={marks} onOpenMark={openTrap} />
          </div>
        </section>
      }
      note={
        <div className={hideNote ? 'hidden' : undefined}>
          {!selected ? (
            <ShortNote {...props} />
          ) : (
          <Note
            {...props}
            openTraps={openTraps}
            onToggleTrap={(index) =>
              setOpenTraps((open) => {
                const next = new Set(open)
                if (!next.delete(index)) next.add(index)
                return next
              })
            }
          />
          )}
        </div>
      }
    />
  )
}

const STATUS = {
  suggested: 'Suggested change',
  needs_you: 'Needs you',
  compliant: 'Follows the playbook',
  not_covered: 'Not checked by any rule',
}
const SEVERITY = { negotiate: 'Negotiate', escalate: 'Escalate' }

const small = 'btn min-h-9 px-3 py-1'

/** A clause that is not open: its status, one line, and what can be done at once. */
function ShortNote({ clause, locked, saving, error, draft, onSelect, onDraft, onDecide }: Props) {
  const { status, severity, decision } = clause
  const traps = trapsOf(clause).length
  const reason =
    clause.findings.find((f) => f.status !== 'compliant')?.reason ??
    (traps > 0
      ? passesButHides(clause)
        ? 'The numbers pass, but the meaning may not.'
        : trapsOf(clause)[0].harm
      : status === 'compliant'
        ? clause.findings[0]?.reason
        : (clause.uncovered_terms[0]?.why_it_matters ?? 'No playbook rule covers this clause. Read it yourself.'))
  const outcome = decision && {
    accept: clause.proposed_text ? 'Accepted' : 'Kept as written',
    edit: 'Edited',
    reject: 'Rejected',
    escalate: 'Escalated',
  }[decision.action]
  const quick = status === 'suggested' && clause.proposed_text && Object.keys(draft).length === 0

  return (
    <article
      aria-label={`Note on ${clause.heading || `clause ${clause.clause_id}`}`}
      className="card cursor-pointer p-3 hover:border-action"
    >
      <p className="flex flex-wrap items-center gap-x-3">
        <span
          className={`font-semibold ${status === 'needs_you' && !decision ? 'rounded bg-ask-soft px-2 text-ask' : ''}`}
        >
          {outcome ?? STATUS[status]}
        </span>
        {!decision && severity && needsAction(clause) && <span className="font-medium">{SEVERITY[severity]}</span>}
        {traps > 0 && !decision && (
          <span className="text-13 text-ink-soft">
            {traps} hidden {traps === 1 ? 'meaning' : 'meanings'}
          </span>
        )}
      </p>
      <p className="mt-1 truncate text-ink-soft" title={reason}>
        {reason}
      </p>
      {error && (
        <p role="alert" className="notice mt-2">
          {error}
        </p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-2" onClick={(e) => e.stopPropagation()}>
        {!locked && decision && (
          <button
            type="button"
            className="link py-1"
            aria-disabled={saving}
            onClick={() => !saving && onDecide({ action: 'undo', final_text: null, answer: null })}
          >
            Undo
          </button>
        )}
        {!locked && !decision && quick && (
          <>
            <button
              type="button"
              className={`${small} btn-main`}
              disabled={saving}
              onClick={() => onDecide({ action: 'accept', final_text: clause.proposed_text, answer: null })}
            >
              Accept
            </button>
            <button
              type="button"
              className={small}
              onClick={() => {
                onDraft({ edit: clause.proposed_text! })
                onSelect()
              }}
            >
              Edit
            </button>
            <button
              type="button"
              className={small}
              disabled={saving}
              onClick={() => onDecide({ action: 'reject', final_text: null, answer: null })}
            >
              Reject
            </button>
          </>
        )}
        <button type="button" className={!locked && !decision && !quick && isDecidable(clause) ? small : 'link py-1'} onClick={onSelect}>
          {locked || decision || quick || !isDecidable(clause)
            ? 'Details'
            : Object.keys(draft).length > 0
              ? 'Continue'
              : clause.proposed_text
                ? 'Answer'
                : 'Decide'}
        </button>
      </div>
    </article>
  )
}

interface NoteProps extends Props {
  openTraps: ReadonlySet<number>
  onToggleTrap: (index: number) => void
}

function Note(props: NoteProps) {
  const { clause, selected, locked, saving, error, draft, onDraft, onDecide, openTraps, onToggleTrap } = props
  const [editFocus, setEditFocus] = useState<EditFocus | null>(null)
  const canEdit = !locked && !clause.decision
  const { status, severity, findings, uncovered_terms: terms } = clause
  const several = findings.length > 1
  const oneLine = status === 'compliant' && findings.length === 1

  /** Puts the safer words in the edit box. Nothing is saved until the person saves it. */
  function editWithSaferWords(trap: Trap) {
    const text = draft.edit ?? proposedWith(clause, draft.answer ?? '') ?? clause.original_text
    const changed = replaceQuote(clause.original_text, text, trap.quote, trap.safer_words ?? '')
    if (!changed) return
    onDraft({ edit: changed.text })
    setEditFocus({ start: changed.start, end: changed.end })
  }

  return (
    <article
      aria-label={`Note on ${clause.heading || `clause ${clause.clause_id}`}`}
      className={`flex flex-col gap-3 rounded border bg-sheet p-4 ${
        selected ? 'border-action outline-1 outline-action' : 'border-line'
      }`}
    >
      {!oneLine && <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={`font-semibold ${status === 'needs_you' ? 'rounded bg-ask-soft px-2 py-0.5 text-ask' : ''}`}>
          {STATUS[status]}
        </span>
        {severity && needsAction(clause) && <span className="font-medium">{SEVERITY[severity]}</span>}
      </p>}

      {findings.map((finding) => (
        <FindingNote
          key={finding.rule_id}
          finding={finding}
          title={several ? SEVERITY[finding.severity] : null}
          lead={oneLine ? STATUS.compliant : null}
        />
      ))}

      {status === 'not_covered' && terms.length === 0 && (
        <p>No playbook rule covers this clause. Read it yourself.</p>
      )}
      {terms.length > 0 && (
        <div>
          {status !== 'not_covered' && <p className="font-semibold">Not checked by any rule</p>}
          <ul className="flex flex-col gap-2">
            {terms.map((term) => (
              <li key={term.quote}>
                <q className="font-serif">{term.quote}</q>
                <p className="mt-1">{term.why_it_matters}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {trapsOf(clause).length > 0 && (
        <TrapNotes
          clause={clause}
          open={openTraps}
          onToggle={onToggleTrap}
          onUseSafer={canEdit ? editWithSaferWords : null}
          intro={passesButHides(clause) ? 'The numbers pass, but the meaning may not.' : null}
        />
      )}

      {isDecidable(clause) && (
        <Actions
          clause={clause}
          locked={locked}
          saving={saving}
          error={error}
          draft={draft}
          onDraft={onDraft}
          editFocus={editFocus}
          onDecide={onDecide}
        />
      )}
    </article>
  )
}
