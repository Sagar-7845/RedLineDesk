import { useState } from 'react'
import type { Drafts } from '../lib/drafts'
import { CLAUSE_STATES, clauseState, isUnchecked, nextOpenClause, type ClauseState } from '../lib/review'
import type { ClauseResult } from '../types'

interface Props {
  clauses: ClauseResult[]
  drafts: Drafts
  selected: string | null
  finished: boolean
  onOpen: (clauseId: string) => void
}

export function Tracker({ clauses, drafts, selected, finished, onOpen }: Props) {
  const [only, setOnly] = useState<ClauseState | null>(null)
  const rows = clauses.map((clause) => ({ clause, state: clauseState(clause, drafts[clause.clause_id]) }))
  const count = (state: ClauseState) => rows.filter((r) => r.state === state).length
  const shown = rows.filter((r) => only === null || r.state === only)
  const next = finished ? null : nextOpenClause(clauses, selected)

  return (
    <section aria-label="Clause tracker" className="mt-4 rounded border border-line bg-sheet p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-2 font-semibold">Clauses</h2>
        {(Object.keys(CLAUSE_STATES) as ClauseState[])
          .filter((state) => count(state) > 0 || state === only)
          .map((state) => (
            <button
              key={state}
              type="button"
              aria-pressed={only === state}
              className={`min-h-8 rounded border px-2 text-13 ${
                only === state ? 'border-action bg-action text-sheet' : 'border-line hover:border-ink-soft'
              }`}
              onClick={() => setOnly(only === state ? null : state)}
            >
              {count(state)} {CLAUSE_STATES[state].toLowerCase()}
            </button>
          ))}
        {only && (
          <button type="button" className="link text-13" onClick={() => setOnly(null)}>
            Show all clauses
          </button>
        )}
        {next && (
          <button type="button" className="btn wide:ml-auto" onClick={() => onOpen(next.clause_id)}>
            Next open clause
          </button>
        )}
      </div>
      {shown.length === 0 && <p className="mt-3 text-ink-soft">No clauses are in this state now.</p>}
      <ul className="mt-3 grid max-h-44 gap-x-6 overflow-y-auto wide:grid-cols-3">
        {shown.map(({ clause, state }) => (
          <li key={clause.clause_id} className="min-w-0 border-t border-line">
            <button
              type="button"
              aria-current={selected === clause.clause_id || undefined}
              className={`flex min-h-9 w-full items-center gap-3 px-1 text-left text-13 -outline-offset-2 hover:bg-picked ${
                selected === clause.clause_id ? 'bg-picked font-semibold' : ''
              }`}
              onClick={() => onOpen(clause.clause_id)}
            >
              <span className="min-w-0 flex-1 truncate">
                {clause.clause_id}. {clause.heading || 'Clause'}
              </span>
              <span
                className={`shrink-0 ${
                  state === 'to_review' || state === 'in_progress' ? 'font-medium text-ink' : 'font-normal text-ink-soft'
                }`}
              >
                {CLAUSE_STATES[state]}
                {state === 'no_action' && isUnchecked(clause) && ', not checked'}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
