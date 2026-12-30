import { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { messageOf } from '../lib/errors'
import { ruleName } from '../lib/review'
import type { PlaybookRule } from '../types'

export function Playbook() {
  const [rules, setRules] = useState<PlaybookRule[] | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    setError('')
    api.getPlaybook().then(setRules, (e) => setError(messageOf(e)))
  }, [])
  useEffect(load, [load])

  return (
    <main className="mx-auto max-w-[880px] px-4 py-8 wide:py-12">
      <h1 className="text-30 font-semibold">Playbook</h1>
      <p className="mt-2 text-ink-soft">The rules every contract is checked against.</p>
      {error && (
        <p role="alert" className="notice mt-6">
          {error}{' '}
          <button type="button" className="link" onClick={load}>
            Try again
          </button>
        </p>
      )}
      {!rules && !error && <p className="mt-6">Loading the rules</p>}
      <ol className="mt-6 flex flex-col gap-3">
        {rules?.map((rule) => (
          <li key={rule.id} className="card p-4 wide:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4">
              <h2 className="text-17 font-semibold">{ruleName(rule.id)}</h2>
              <span className="font-medium">{rule.severity === 'escalate' ? 'Escalate' : 'Negotiate'}</span>
            </div>
            <p className="mt-2">{rule.rule}</p>
            <p className="mt-2 text-ink-soft">
              <span className="font-medium">Why it matters:</span> {rule.why}
            </p>
            {rule.needs_human_decision && (
              <p className="mt-3">
                <span className="rounded bg-ask-soft px-2 py-0.5 font-medium text-ask">A person always decides</span>
              </p>
            )}
          </li>
        ))}
      </ol>
      {rules && (
        <p className="mt-6 text-ink-soft">
          Negotiate means propose new wording. Escalate means the point is serious enough to raise with someone senior.
        </p>
      )}
    </main>
  )
}
