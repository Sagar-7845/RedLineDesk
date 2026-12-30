import type { ReactNode } from 'react'
import { findQuote } from '../lib/quote'
import { ruleName, TRAP_NAMES, trapsOf } from '../lib/review'
import type { ClauseResult, Trap } from '../types'

const trapId = (clauseId: string, index: number) => `hidden-${clauseId}-${index}`

/** Brings an explanation into view, once it is on the screen. */
export function goToTrap(clauseId: string, index: number) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const button = document.getElementById(trapId(clauseId, index))
      button?.scrollIntoView({ block: 'nearest' })
      button?.focus({ preventScroll: true })
    }),
  )
}

const BENEFITS = { vendor: 'The vendor', customer: 'The customer', unclear: 'Unclear' }

interface Props {
  clause: ClauseResult
  intro: string | null
  open: ReadonlySet<number>
  onToggle: (index: number) => void
  /** Null when the clause can no longer be edited. */
  onUseSafer: ((trap: Trap) => void) | null
}

export function TrapNotes({ clause, intro, open, onToggle, onUseSafer }: Props) {
  return (
    <section aria-label="Hidden meaning" className="border-t border-line pt-3">
      <h3 className="font-semibold">Hidden meaning</h3>
      {intro && <p className="mt-1 font-medium">{intro}</p>}
      <ol className="mt-1">
        {trapsOf(clause).map((trap, index) => {
          const id = trapId(clause.clause_id, index)
          const isOpen = open.has(index)
          return (
            <li key={index} className="border-b border-line last:border-b-0">
              <button
                type="button"
                id={id}
                aria-expanded={isOpen}
                aria-controls={`${id}-body`}
                className="flex min-h-10 w-full items-center gap-2 rounded text-left"
                onClick={() => onToggle(index)}
              >
                <span className="trap-number shrink-0">{index + 1}</span>
                <span className="shrink-0 font-medium">{TRAP_NAMES[trap.kind] ?? 'Hidden meaning'}</span>
                {!isOpen && <span className="min-w-0 truncate font-serif text-ink-soft">“{trap.quote}”</span>}
                <span className="ml-auto shrink-0 pl-2 text-13 text-action underline underline-offset-3">
                  {isOpen ? 'Close' : 'Open'}
                </span>
              </button>
              <div id={`${id}-body`} hidden={!isOpen}>
                {isOpen && (
                  <Explanation
                    trap={trap}
                    found={findQuote(clause.original_text, trap.quote) !== null}
                    onUseSafer={onUseSafer}
                  />
                )}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function Explanation(props: { trap: Trap; found: boolean; onUseSafer: Props['onUseSafer'] }) {
  const { trap, found, onUseSafer } = props
  return (
    <div className="flex flex-col gap-3 pt-1 pb-4 wrap-anywhere">
      <blockquote className="font-serif">“{trap.quote}”</blockquote>
      {!found && <p className="text-ask">We could not find these exact words in the clause. Check them yourself.</p>}
      <div className="grid grid-cols-2 gap-4">
        <Part name="What it looks like">{trap.looks_like}</Part>
        <Part name="What it really means">{trap.really_means}</Part>
      </div>
      <div className="border-l-4 border-ink pl-3 text-17">
        <h4 className="font-semibold">Harm it could do</h4>
        <p className="font-medium">{trap.harm}</p>
      </div>
      <Part name="Example">{trap.example}</Part>
      <Part name="Who benefits">{BENEFITS[trap.who_benefits] ?? 'Unclear'}</Part>
      {trap.rule_id && <Part name="Related rule">{ruleName(trap.rule_id)}</Part>}
      <Part name="Safer wording (a suggestion)">
        {trap.safer_words ? (
          <span className="font-serif">{trap.safer_words}</span>
        ) : (
          'None was suggested. You can write your own with Edit.'
        )}
      </Part>
      {trap.safer_words && found && onUseSafer && (
        <button type="button" className="btn self-start" onClick={() => onUseSafer(trap)}>
          Use safer wording
        </button>
      )}
    </div>
  )
}

const Part = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="min-w-0">
    <h4 className="text-13 font-medium text-ink-soft">{name}</h4>
    <p>{children}</p>
  </div>
)
