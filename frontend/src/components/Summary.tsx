import type { Ref } from 'react'
import { isUnchecked, plural, tally } from '../lib/review'
import type { ClauseResult, Review } from '../types'
import { goToClause } from './ReviewScreen'

export function Summary({ review, ref }: { review: Review; ref: Ref<HTMLHeadingElement> }) {
  const { accepted, edited, rejected, escalated, undecided } = tally(review)
  const unchecked = review.clauses.filter(isUnchecked).length
  const groups: [string, ClauseResult[]][] = [
    ['accepted', accepted],
    ['edited', edited],
    ['rejected', rejected],
    ['escalated', escalated],
    ['undecided', undecided],
  ]

  return (
    <section className="mb-6 rounded border border-line bg-sheet p-4 wide:p-6">
      <h2 ref={ref} tabIndex={-1} className="text-22 font-semibold outline-none">
        Review finished
      </h2>
      <dl className="mt-4 grid gap-4 wide:grid-cols-5 wide:gap-6">
        {groups.map(([word, clauses]) => (
          <div key={word}>
            <dt className="text-17 font-semibold">
              {clauses.length} {word}
            </dt>
            {clauses.map((clause) => (
              <dd key={clause.clause_id}>
                <button type="button" className="link py-1 text-left" onClick={() => goToClause(clause.clause_id)}>
                  {clause.heading || `Clause ${clause.clause_id}`}
                </button>
              </dd>
            ))}
          </div>
        ))}
      </dl>
      {unchecked > 0 && (
        <p className="mt-4">
          {plural(unchecked, 'clause has', 'clauses have')} terms not checked by any rule. Read{' '}
          {unchecked === 1 ? 'it' : 'them'} yourself.
        </p>
      )}
    </section>
  )
}
