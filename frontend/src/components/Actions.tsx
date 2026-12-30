import { useEffect, useId, useRef, useState } from 'react'
import type { ClauseDraft } from '../lib/drafts'
import { asksForPlace, needsAction, PLACE_BLANK, proposedWith } from '../lib/review'
import type { ClauseResult, DecisionRequest } from '../types'

/** Part of the edit box to select, so the changed words are easy to find. */
export interface EditFocus {
  start: number
  end: number
}

interface Props {
  clause: ClauseResult
  locked: boolean
  saving: boolean
  error?: string
  draft: ClauseDraft
  onDraft: (patch: ClauseDraft) => void
  editFocus: EditFocus | null
  onDecide: (request: DecisionRequest) => void
}

export function Actions(props: Props) {
  const { clause, locked, saving, error, draft, onDraft, editFocus, onDecide } = props
  const { decision, proposed_text, original_text } = clause
  const id = useId()
  const [editError, setEditError] = useState('')
  const undo = useRef<HTMLButtonElement>(null)
  const edit = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const note = useRef<HTMLTextAreaElement>(null)
  const focusNext = useRef<'undo' | 'edit' | 'box' | 'note' | null>(null)
  const editing = draft.edit !== undefined
  const escalating = !editing && draft.escalate !== undefined

  // The pressed button disappears after a choice, so move the focus to what replaced it.
  useEffect(() => {
    if (focusNext.current === 'undo') undo.current?.focus()
    if (focusNext.current === 'edit') edit.current?.focus()
    if (focusNext.current === 'box') box.current?.focus()
    if (focusNext.current === 'note') note.current?.focus()
    focusNext.current = null
  }, [decision, editing, escalating])
  useEffect(() => {
    if (!editFocus || !box.current) return
    box.current.focus()
    box.current.setSelectionRange(editFocus.start, editFocus.end)
  }, [editFocus])

  const answer = draft.answer ?? ''
  const place = asksForPlace(clause)
  const asks = clause.status === 'needs_you'
  // With no rewrite to accept, the person can keep the clause, but must say why.
  const keeps = !proposed_text
  const wantsAnswer = asks || keeps
  const answered = !wantsAnswer || answer.trim() !== ''
  const saidAnswer = answer.trim() || null

  function send(request: DecisionRequest) {
    focusNext.current = request.action === 'undo' ? 'edit' : 'undo'
    onDecide(request)
  }

  function saveEdit() {
    const text = draft.edit ?? ''
    if (!text.trim() || text.includes(PLACE_BLANK)) {
      setEditError(
        text.trim()
          ? `Replace ${PLACE_BLANK} with a place before you save.`
          : 'Write some wording before you save, or cancel.',
      )
      box.current?.focus()
      return
    }
    if (asks && !answered) {
      setEditError('Answer the question above before you save.')
      document.getElementById(`${id}-answer`)?.focus()
      return
    }
    send({ action: 'edit', final_text: text, answer: saidAnswer })
  }

  const alert = error && (
    <p role="alert" className="notice">
      {error}
    </p>
  )

  if (decision || locked) {
    const outcome = {
      accept: keeps ? 'Kept as written.' : 'Accepted. The new wording is in the contract.',
      edit: 'Edited. Your wording is in the contract.',
      reject: 'Rejected. The original wording stays.',
      escalate: 'Escalated. The original wording stays.',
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
        {decision?.answer && (
          <p className="wrap-anywhere text-ink-soft">
            {decision.action === 'escalate' ? 'Your note' : keeps && !asks ? 'Your reason' : 'Your answer'}:{' '}
            {decision.answer}
          </p>
        )}
      </div>
    )
  }

  const input = (label: string, placeholder: string) => (
    <>
      <label htmlFor={`${id}-answer`} className="font-medium">
        {label}
      </label>
      <input
        id={`${id}-answer`}
        className="field"
        autoComplete="off"
        maxLength={200}
        value={answer}
        aria-describedby={answered || editing ? undefined : `${id}-hint`}
        placeholder={placeholder}
        onChange={(e) => onDraft({ answer: e.target.value })}
      />
    </>
  )

  const question = asks && (
    <div className="notice flex flex-col gap-2">
      {input(
        clause.question || 'Read this clause and say what you decided.',
        place ? 'Type the place' : 'Type a short answer',
      )}
    </div>
  )

  if (editing) {
    return (
      <div className="flex flex-col gap-3 border-t border-line pt-3">
        {question}
        <label htmlFor={`${id}-edit`} className="font-medium">
          Your wording
        </label>
        <textarea
          ref={box}
          id={`${id}-edit`}
          className="field h-64 resize-y font-serif text-17 leading-[1.6]"
          value={draft.edit}
          aria-invalid={editError !== ''}
          aria-describedby={editError ? `${id}-edit-error` : undefined}
          onChange={(e) => {
            onDraft({ edit: e.target.value })
            setEditError('')
          }}
        />
        {editError && (
          <p id={`${id}-edit-error`} role="alert" className="notice">
            {editError}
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
              setEditError('')
              onDraft({ edit: undefined })
            }}
          >
            Cancel
          </button>
        </div>
      </div>
    )
  }

  if (escalating) {
    const ready = draft.escalate!.trim() !== ''
    return (
      <div className="flex flex-col gap-3 border-t border-line pt-3">
        <label htmlFor={`${id}-escalate`} className="font-medium">
          What should the next person look at?
        </label>
        <textarea
          ref={note}
          id={`${id}-escalate`}
          className="field h-24 resize-y"
          maxLength={500}
          placeholder="Type a short note"
          value={draft.escalate}
          aria-describedby={`${id}-escalate-hint`}
          onChange={(e) => onDraft({ escalate: e.target.value })}
        />
        <p id={`${id}-escalate-hint`} className="text-13 text-ink-soft">
          The note is saved with this review. The original wording stays.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn btn-main"
            disabled={saving || !ready}
            onClick={() => send({ action: 'escalate', final_text: null, answer: draft.escalate!.trim() })}
          >
            Save and escalate
          </button>
          <button
            type="button"
            className="btn"
            onClick={() => {
              focusNext.current = 'edit'
              onDraft({ escalate: undefined })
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
      {question}
      {keeps && !asks && (
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          {input('To keep it as written, say why', 'Type a short reason')}
        </div>
      )}
      {asks && (
        <p className="text-ink-soft">
          {keeps ? 'No new wording was drafted.' : 'The wording in the contract is a draft.'}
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
          {keeps ? 'Keep as written' : 'Accept'}
        </button>
        <button
          ref={edit}
          type="button"
          className="btn"
          onClick={() => {
            focusNext.current = 'box'
            onDraft({ edit: proposedWith(clause, answer) ?? original_text })
          }}
        >
          Edit
        </button>
        {needsAction(clause) && (
          <button
            type="button"
            className="btn"
            disabled={saving}
            onClick={() => send({ action: 'reject', final_text: null, answer: saidAnswer })}
          >
            Reject
          </button>
        )}
        <button
          type="button"
          className="btn"
          onClick={() => {
            focusNext.current = 'note'
            onDraft({ escalate: '' })
          }}
        >
          Escalate
        </button>
      </div>
      {!answered && (
        <p id={`${id}-hint`} className="text-13 text-ink-soft">
          {place ? 'Type the place' : asks ? 'Answer the question' : 'Type a reason'} to turn on{' '}
          {keeps ? 'Keep as written' : 'Accept'}.
        </p>
      )}
    </div>
  )
}
