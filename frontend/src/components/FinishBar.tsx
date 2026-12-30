import { useRef, useState } from 'react'
import { messageOf } from '../lib/errors'
import { plural } from '../lib/review'
import type { Review } from '../types'
import { goToClause } from './ReviewScreen'

export function FinishBar(props: { review: Review; saving: boolean; onFinish: () => Promise<void> }) {
  const { review, saving, onFinish } = props
  const dialog = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const open = review.clauses.filter((c) => !c.decision)
  const waiting = open.filter((c) => c.status === 'needs_you')
  const undecided = open.filter((c) => c.status === 'suggested')

  async function finish() {
    setBusy(true)
    setError('')
    try {
      await onFinish()
    } catch (e) {
      dialog.current?.close()
      setError(`The review is not finished. ${messageOf(e)}`)
      setBusy(false)
    }
  }

  return (
    <div className="sticky bottom-0 border-t border-line bg-sheet">
      <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3 wide:px-6">
        <div>
          <p id="finish-state" role="status">
            {waiting.length > 0 ? (
              <>
                {plural(waiting.length, 'clause still needs', 'clauses still need')} your decision.{' '}
                <button type="button" className="link" onClick={() => goToClause(waiting[0].clause_id)}>
                  Go to the {waiting.length === 1 ? 'clause' : 'next one'}
                </button>
              </>
            ) : undecided.length > 0 ? (
              `${plural(undecided.length, 'suggested change has', 'suggested changes have')} no decision yet.`
            ) : (
              'Nothing is waiting for a decision.'
            )}
          </p>
          {error && (
            <p role="alert" className="text-ask">
              {error}
            </p>
          )}
        </div>
        <button
          type="button"
          className="btn btn-main"
          disabled={waiting.length > 0 || saving || busy}
          aria-describedby="finish-state"
          onClick={() => (undecided.length > 0 ? dialog.current?.showModal() : void finish())}
        >
          {busy ? 'Finishing' : 'Finish review'}
        </button>
      </div>

      <dialog
        ref={dialog}
        aria-labelledby="finish-title"
        className="m-auto w-[min(520px,calc(100vw-32px))] rounded border border-line bg-sheet p-6 text-ink backdrop:bg-ink/40"
      >
        <h2 id="finish-title" className="text-17 font-semibold">
          {plural(undecided.length, 'suggested change has', 'suggested changes have')} no decision
        </h2>
        <p className="mt-2">If you finish now, these stay undecided. They are not counted as accepted.</p>
        <ul className="mt-3 flex flex-col items-start gap-1">
          {undecided.map((clause) => (
            <li key={clause.clause_id}>
              <button
                type="button"
                className="link py-1 text-left"
                onClick={() => {
                  dialog.current?.close()
                  goToClause(clause.clause_id)
                }}
              >
                {clause.heading || `Clause ${clause.clause_id}`}
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-6 flex flex-wrap gap-2">
          <button type="button" className="btn btn-main" disabled={busy} onClick={finish}>
            {busy ? 'Finishing' : 'Finish anyway'}
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => dialog.current?.close()}>
            Go back
          </button>
        </div>
      </dialog>
    </div>
  )
}
