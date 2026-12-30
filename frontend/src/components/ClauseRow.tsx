import { useEffect, useId, useRef, useState } from 'react'
import { asksForPlace, currentText, headingLength, needsAction, PLACE_BLANK, proposedWith } from '../lib/review'
import type { ClauseResult, DecisionRequest } from '../types'
import { FindingNote } from './FindingNote'
import { Redline } from './Redline'
import { clauseDomId, Row } from './ReviewScreen'

interface Props {
  clause: ClauseResult
  edge?: 'top' | 'bottom'
  selected: boolean
  hideNote: boolean
  locked: boolean
  saving: boolean
  error?: string
  onSelect: () => void
  onDecide: (request: DecisionRequest) => void
}

export function ClauseRow(props: Props) {
  const { clause, edge, selected, hideNote, onSelect } = props
  const [answer, setAnswer] = useState(clause.decision?.answer ?? '')

  const before = clause.original_text
  const after = currentText(clause, answer)
  const cut = headingLength(before, clause.heading)
  const sameHeading = cut > 0 && after.slice(0, cut) === before.slice(0, cut)
  const skip = sameHeading ? cut : 0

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
            <Redline before={before.slice(skip).trimStart()} after={after.slice(skip).trimStart()} />
          </div>
        </section>
      }
      note={
        <div className={hideNote ? 'hidden' : undefined}>
          <Note {...props} answer={answer} onAnswer={setAnswer} />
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

function Note(props: Props & { answer: string; onAnswer: (answer: string) => void }) {
  const { clause, selected } = props
  const { status, severity, findings, uncovered_terms: terms } = clause
  const several = findings.length > 1
  const oneLine = status === 'compliant' && findings.length === 1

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

      {needsAction(clause) && <Actions {...props} />}
    </article>
  )
}

function Actions(props: Props & { answer: string; onAnswer: (answer: string) => void }) {
  const { clause, locked, saving, error, answer, onAnswer, onDecide } = props
  const { decision, proposed_text, original_text } = clause
  const id = useId()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [draftError, setDraftError] = useState('')
  const undo = useRef<HTMLButtonElement>(null)
  const edit = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const focusNext = useRef<'undo' | 'edit' | null>(null)

  // The pressed button disappears after a choice, so move the focus to what replaced it.
  useEffect(() => {
    if (focusNext.current === 'undo') undo.current?.focus()
    if (focusNext.current === 'edit') edit.current?.focus()
    focusNext.current = null
  }, [decision, editing])
  useEffect(() => {
    if (editing) box.current?.focus()
  }, [editing])

  const place = asksForPlace(clause)
  const asks = clause.status === 'needs_you'
  const answered = !asks || answer.trim() !== ''
  const saidAnswer = asks ? answer.trim() || null : null

  function send(request: DecisionRequest) {
    focusNext.current = request.action === 'undo' ? 'edit' : 'undo'
    onDecide(request)
  }

  function saveEdit() {
    if (!draft.trim()) {
      setDraftError('Write some wording before you save, or cancel.')
      box.current?.focus()
      return
    }
    if (draft.includes(PLACE_BLANK)) {
      setDraftError(`Replace ${PLACE_BLANK} with a place before you save.`)
      box.current?.focus()
      return
    }
    setEditing(false)
    send({ action: 'edit', final_text: draft, answer: saidAnswer })
  }

  const alert = error && (
    <p role="alert" className="notice">
      {error}
    </p>
  )

  if (decision || locked) {
    const outcome = {
      accept: proposed_text ? 'Accepted. The new wording is in the contract.' : 'Accepted as written.',
      edit: 'Edited. Your wording is in the contract.',
      reject: 'Rejected. The original wording stays.',
    }
    return (
      <div className="flex flex-col gap-2 border-t border-line pt-3">
        {alert}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <p role="status" className="font-medium">
            {decision ? outcome[decision.action] : 'No decision was made.'}
          </p>
          {!locked && (
            <button
              ref={undo}
              type="button"
              className="link py-1"
              // Not "disabled": the focus moves here while the choice is still saving.
              aria-disabled={saving}
              onClick={() => !saving && send({ action: 'undo', final_text: null, answer: null })}
            >
              {saving ? 'Saving' : 'Undo'}
            </button>
          )}
        </div>
        {decision?.answer && <p className="text-ink-soft">Your answer: {decision.answer}</p>}
      </div>
    )
  }

  if (editing) {
    return (
      <div className="flex flex-col gap-3 border-t border-line pt-3">
        <label htmlFor={`${id}-edit`} className="font-medium">
          Your wording
        </label>
        <textarea
          ref={box}
          id={`${id}-edit`}
          className="field h-64 resize-y font-serif text-17 leading-[1.6]"
          value={draft}
          aria-invalid={draftError !== ''}
          aria-describedby={draftError ? `${id}-edit-error` : undefined}
          onChange={(e) => {
            setDraft(e.target.value)
            setDraftError('')
          }}
        />
        {draftError && (
          <p id={`${id}-edit-error`} role="alert" className="notice">
            {draftError}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-main" disabled={saving} onClick={saveEdit}>
            Save wording
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              focusNext.current = 'edit'
              setEditing(false)
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {asks && (
        <div className="notice flex flex-col gap-2">
          <label htmlFor={`${id}-answer`} className="font-medium">
            {clause.question || 'Read this clause and say what you decided.'}
          </label>
          <input
            id={`${id}-answer`}
            className="field"
            autoComplete="off"
            maxLength={200}
            value={answer}
            aria-describedby={answered ? undefined : `${id}-hint`}
            placeholder={place ? 'Type the place' : 'Type a short answer'}
            onChange={(e) => onAnswer(e.target.value)}
          />
        </div>
      )}
      {asks && (
        <p className="text-ink-soft">
          {proposed_text
            ? 'The wording in the contract is a draft.'
            : 'No new wording was drafted. Accept keeps the clause as written.'}
        </p>
      )}
      {alert}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn btn-main"
          disabled={saving || !answered}
          aria-describedby={answered ? undefined : `${id}-hint`}
          onClick={() =>
            send({ action: 'accept', final_text: proposedWith(clause, answer) ?? original_text, answer: saidAnswer })
          }
        >
          Accept
        </button>
        <button
          ref={edit}
          type="button"
          className="btn"
          onClick={() => {
            setDraft(proposedWith(clause, answer) ?? original_text)
            setDraftError('')
            setEditing(true)
          }}
        >
          Edit
        </button>
        <button
          type="button"
          className="btn"
          disabled={saving}
          onClick={() => send({ action: 'reject', final_text: null, answer: saidAnswer })}
        >
          Reject
        </button>
      </div>
      {!answered && (
        <p id={`${id}-hint`} className="text-13 text-ink-soft">
          {place ? 'Type the place to turn on Accept.' : 'Answer the question to turn on Accept.'}
        </p>
      )}
    </div>
  )
}
