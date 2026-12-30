import { useEffect, useRef, useState } from 'react'
import { api } from '../api'
import { openReview, openStart } from '../App'
import { ApiError, messageOf } from '../lib/errors'
import { loadSource, newKey, saveSource } from '../lib/source'
import type { Review } from '../types'
import { ProgressScreen } from './ProgressScreen'
import { ReviewScreen } from './ReviewScreen'
import { TopBar } from './TopBar'

export function ReviewPage({ id }: { id: string }) {
  const [review, setReview] = useState<Review | null>(null)
  const [missing, setMissing] = useState(false)
  const [lost, setLost] = useState(false)
  const [source] = useState(() => loadSource(id))

  useEffect(() => {
    let stopped = false
    let timer: number | undefined
    async function poll() {
      try {
        const next = await api.getReview(id)
        if (stopped) return
        setReview(next)
        setLost(false)
        if (next.status === 'done' || next.status === 'failed') return
      } catch (e) {
        if (stopped) return
        if (e instanceof ApiError && e.status === 404) return setMissing(true)
        setLost(true)
      }
      timer = window.setTimeout(poll, 1000)
    }
    void poll()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [id])

  const title = review?.title || source?.title || 'Contract review'

  let body
  if (missing) {
    body = (
      <Message heading="We could not find this review">
        <p>The link may be old. Start a new review with the same contract.</p>
        <button type="button" className="btn btn-main" onClick={openStart}>
          Start a new review
        </button>
      </Message>
    )
  } else if (review?.status === 'failed') {
    body = (
      <Message heading="The review did not finish">
        <p>{review.error || 'A step stopped working.'} Nothing from this run is shown, because it is not complete.</p>
        {source ? (
          <RunAgain source={source} label="Try again" className="btn btn-main" />
        ) : (
          <button type="button" className="btn btn-main" onClick={openStart}>
            Start a new review
          </button>
        )}
      </Message>
    )
  } else if (review?.status === 'done') {
    body = (
      <ReviewScreen
        first={review}
        runAgain={source && <RunAgain source={source} label="Run again" className="link" />}
      />
    )
  } else {
    body = <ProgressScreen review={review} text={source?.text ?? null} />
  }

  return (
    <>
      <TopBar title={title} />
      {lost && (
        <p role="alert" className="border-b border-ask bg-ask-soft px-4 py-2 text-ask wide:px-6">
          We cannot reach the server. Check your connection. We keep trying every second.
        </p>
      )}
      {body}
    </>
  )
}

function Message({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto max-w-[640px] px-4 py-10">
      <div className="flex flex-col items-start gap-4 rounded border border-line bg-sheet p-6">
        <h1 className="text-22 font-semibold">{heading}</h1>
        {children}
      </div>
    </main>
  )
}

function RunAgain(props: { source: { title: string; text: string }; label: string; className: string }) {
  const { source, label, className } = props
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const key = useRef(newKey())

  async function run() {
    setBusy(true)
    setError('')
    try {
      const id = await api.startReview({ ...source, fresh: true }, key.current)
      saveSource(id, source)
      openReview(id)
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) key.current = newKey()
      setError(messageOf(e))
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className={className} disabled={busy} onClick={run}>
        {busy ? 'Starting review' : label}
      </button>
      {error && (
        <span role="alert" className="notice">
          {error}
        </span>
      )}
    </>
  )
}
