import { useMemo, useState } from 'react'
import { findQuote, replaceQuote } from '../lib/quote'
import {
  currentText, headingLength, isDecidable, needsAction, passesButHides, proposedWith, trapsOf,
} from '../lib/review'
import type { ClauseResult, DecisionRequest, Trap } from '../types'
import { Actions, type ClauseDraft, type EditFocus } from './Actions'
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
  onSelect: () => void
  /** Clears a filter that hides this note. */
  onShowNote: () => void
  onDecide: (request: DecisionRequest) => void
}

export function ClauseRow(props: Props) {
  const { clause, edge, selected, hideNote, onSelect, onShowNote } = props
  const [draft, setDraft] = useState<ClauseDraft>({ answer: clause.decision?.answer ?? undefined })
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
              onFocus={onSelect}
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
          <Note
            {...props}
            draft={draft}
            onDraft={(patch) => setDraft((d) => ({ ...d, ...patch }))}
            openTraps={openTraps}
            onToggleTrap={(index) =>
              setOpenTraps((open) => {
                const next = new Set(open)
                if (!next.delete(index)) next.add(index)
                return next
              })
            }
          />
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

interface NoteProps extends Props {
  draft: ClauseDraft
  onDraft: (patch: ClauseDraft) => void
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
