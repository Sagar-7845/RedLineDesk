import { useEffect, useRef, useState } from 'react'
import { allSteps, formatDuration } from '../lib/review'
import type { Review } from '../types'
import { Magnifier } from './Magnifier'

type StepView = ReturnType<typeof allSteps>[number]

export function ProgressScreen({ review, text }: { review: Review | null; text: string | null }) {
  const steps = allSteps(review?.steps ?? [])
  const contract =
    text ??
    (review?.clauses.length
      ? [review.preamble, ...review.clauses.map((c) => c.original_text)].filter(Boolean).join('\n\n')
      : null)
  const running = steps.filter((s) => s.status === 'running')
  const caption =
    running.length > 0
      ? `Now running: ${running.map((s) => `${s.label}${part(s, ', part ')}`).join(' and ')}`
      : review?.status === 'running'
        ? 'Waiting for the next step'
        : 'Waiting to start'

  return (
    <main className="mx-auto max-w-[1360px] px-4 py-6 wide:px-6">
      <h1 className="text-22 font-semibold">Reviewing the contract</h1>
      <p className="mt-1 text-ink-soft">You can read it while the steps run.</p>
      {/* Announces step names only. The ticking times would be noise. */}
      <p className="sr-only" aria-live="polite">
        {caption}
      </p>
      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 wide:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] wide:items-start">
        <section aria-label="Progress" className="wide:sticky wide:top-6 wide:order-2">
          <ol className="rounded border border-line bg-sheet px-4">
            {steps.map((step) => (
              <StepRow key={step.key} step={step} />
            ))}
          </ol>
          <div aria-hidden="true" className="mt-4 hidden flex-col gap-4 wide:flex">
            {[0, 1].map((i) => (
              <div key={i} className="flex h-24 flex-col gap-3 rounded border border-line bg-sheet p-4">
                <Bar width="35%" />
                <Bar width="90%" />
                <Bar width="70%" />
              </div>
            ))}
          </div>
        </section>
        <section
          aria-label="Contract"
          className="min-h-[60vh] overflow-clip rounded border border-line bg-sheet"
        >
          <p
            aria-hidden="true"
            className="sticky top-0 z-10 flex h-14 items-center border-b border-line bg-sheet px-4 font-medium wide:h-10 wide:px-10"
          >
            {caption}
          </p>
          {contract ? (
            <div className="relative min-h-[50vh] overflow-clip">
              <div className="paper-text">
                <div className="contract">{contract}</div>
              </div>
              <Magnifier text={contract} />
            </div>
          ) : (
            <div className="paper-text flex flex-col gap-4">
              <p className="text-ink-soft">The contract text shows here when the review is ready.</p>
              {['95%', '88%', '92%', '60%'].map((width) => (
                <Bar key={width} width={width} />
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  )
}

const Bar = ({ width }: { width: string }) => <div className="h-3 rounded bg-desk" style={{ width }} />

const part = (step: StepView, before = '') =>
  step.batch && step.batch_count && step.batch_count > 1
    ? `${before || 'Part '}${step.batch} of ${step.batch_count}`
    : ''

const STATE = { waiting: 'Waiting', running: 'Running', done: 'Done', failed: 'Failed' }

function StepRow({ step }: { step: StepView }) {
  const elapsed = useElapsed(step.status === 'running')
  const time = step.status === 'running' ? Math.max(step.duration_ms ?? 0, elapsed) : step.duration_ms
  const state = (step.status === 'running' && part(step)) || STATE[step.status]

  return (
    <li className="flex h-10 items-center gap-3 border-b border-line last:border-b-0 wide:h-14">
      <Mark status={step.status} />
      <span className="min-w-0 flex-1">
        <span className={`block truncate ${step.status === 'waiting' ? 'text-ink-soft' : 'font-medium'}`}>
          {step.label}
        </span>
        <span className="hidden truncate text-13 text-ink-soft wide:block">{step.job}</span>
      </span>
      <span className="shrink-0 text-13 text-ink-soft">{state}</span>
      <span className="w-16 shrink-0 text-right text-13 text-ink-soft">
        {time !== null && step.status !== 'waiting' && formatDuration(time)}
      </span>
    </li>
  )
}

function Mark({ status }: { status: StepView['status'] }) {
  if (status === 'done' || status === 'failed') {
    return (
      <svg viewBox="0 0 16 16" className="step-done size-4 shrink-0 text-action" aria-hidden="true">
        <path
          d={status === 'done' ? 'M3 8.5l3.2 3.2L13 5' : 'M4 4l8 8M12 4l-8 8'}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
      </svg>
    )
  }
  return (
    <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center">
      <span
        className={`size-3 rounded-full ${status === 'running' ? 'border-4 border-action' : 'border border-ink-soft'}`}
      />
    </span>
  )
}

/** Milliseconds since the step was first seen running, for steps that report no time yet. */
function useElapsed(running: boolean) {
  const [elapsed, setElapsed] = useState(0)
  const since = useRef<number | null>(null)
  useEffect(() => {
    if (!running) return
    since.current ??= performance.now()
    const timer = window.setInterval(() => setElapsed(performance.now() - since.current!), 200)
    return () => window.clearInterval(timer)
  }, [running])
  return elapsed
}
