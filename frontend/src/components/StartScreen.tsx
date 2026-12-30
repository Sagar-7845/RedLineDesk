import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { api } from '../api'
import { openReview } from '../App'
import { ApiError, messageOf } from '../lib/errors'
import { countChars, FILE_ERRORS, fileProblem, MAX_CHARS } from '../lib/file'
import { newKey, saveSource } from '../lib/source'
import { openTab } from '../lib/tabs'
import type { Sample } from '../types'
import { Redline } from './Redline'
import { TopBar } from './TopBar'

const number = new Intl.NumberFormat('en')

const SAMPLE_SHOWS: Record<string, string> = {
  northwind: 'A one-sided contract that breaks many rules at once.',
  calder: 'Short notice, early payment and unclear data ownership, next to clauses that pass.',
  harrow: 'Fair terms, to see what a clean review looks like.',
  marlow: 'Vague wording, where the app asks you instead of guessing.',
}

/** A pasted contract is named after its first line. */
const titleFrom = (text: string) => text.trim().split('\n', 1)[0].trim().slice(0, 120)

// Typed text survives a look at another tab. It is in memory only, never stored.
let unsent = { text: '', name: '', readFrom: '' }

export function StartScreen() {
  const [text, setText] = useState(unsent.text)
  const [name, setName] = useState(unsent.name)
  const [readFrom, setReadFrom] = useState(unsent.readFrom)
  const [pasting, setPasting] = useState(false)
  const [showSamples, setShowSamples] = useState(false)
  const here = useRef(true)
  const [busy, setBusy] = useState<'reading' | 'starting' | null>(null)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const [samples, setSamples] = useState<Sample[] | null>(null)
  const [samplesError, setSamplesError] = useState('')
  const picker = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  // One key per text: a double click, or a retry after a lost answer, starts one review.
  const start = useRef({ key: newKey(), active: false })

  const loadSamples = useCallback(() => {
    setSamplesError('')
    api.getSamples().then(setSamples, (e) => setSamplesError(messageOf(e)))
  }, [])
  useEffect(loadSamples, [loadSamples])

  useEffect(() => {
    unsent = { text, name, readFrom }
  }, [text, name, readFrom])
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])

  // A file dropped beside the sheet must not make the browser leave the page.
  useEffect(() => {
    const stop = (event: Event) => event.preventDefault()
    window.addEventListener('dragover', stop)
    window.addEventListener('drop', stop)
    return () => {
      window.removeEventListener('dragover', stop)
      window.removeEventListener('drop', stop)
    }
  }, [])

  const replaceText = (next: string) => {
    setText(next)
    setError('')
    start.current.key = newKey()
  }

  async function readFile(file: File) {
    if (busy) return
    const problem = fileProblem(file)
    if (problem) return setError(problem)
    setBusy('reading')
    setError('')
    try {
      replaceText(await api.extract(file))
      setName(file.name.replace(/\.[^.]+$/, ''))
      setReadFrom(file.name)
      box.current?.scrollTo(0, 0)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(null)
    }
  }

  function onDrop(event: DragEvent) {
    event.preventDefault()
    setDragging(false)
    const { files } = event.dataTransfer
    if (files.length > 1) setError('Drop one file at a time.')
    else if (files.length === 1) void readFile(files[0])
  }

  async function review() {
    if (busy || start.current.active) return
    if (!text.trim()) {
      setError('Add a contract first. Choose a file, paste the text or pick a sample.')
      box.current?.focus()
      return
    }
    if (countChars(text) > MAX_CHARS) {
      setError(FILE_ERRORS.long)
      box.current?.focus()
      return
    }
    start.current.active = true
    setBusy('starting')
    setError('')
    const source = { title: name || titleFrom(text), text }
    try {
      const id = await api.startReview(source, start.current.key)
      saveSource(id, source)
      openTab(id, source.title)
      unsent = { text: '', name: '', readFrom: '' }
      // Someone who moved to another tab meanwhile stays there.
      if (here.current) openReview(id)
    } catch (e) {
      // After a clear refusal the next try is a new request. After a lost answer it is the same one.
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) start.current.key = newKey()
      setError(messageOf(e))
      setBusy(null)
    } finally {
      start.current.active = false
    }
  }

  const count = countChars(text)
  const over = count > MAX_CHARS
  const editing = text !== '' || pasting

  const alert = error && (
    <p role="alert" className="notice mt-4">
      {error}
    </p>
  )

  return (
    <>
      <TopBar current="#/" />
      <main className="mx-auto max-w-[1000px] px-4 py-8 wide:py-14">
        <h1 className="text-30 font-semibold text-balance wide:text-40">Review a vendor contract before you sign</h1>
        <p className="mt-3 text-17 text-ink-soft">
          Finds what breaks the Zycus playbook, explains hidden meanings, and leaves the decision to you.
        </p>

        <input
          ref={picker}
          type="file"
          accept=".pdf,.docx,.txt"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void readFile(file)
          }}
        />

        {!editing ? (
          <>
            <div className="mt-8 grid gap-4 wide:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <div
                className={`flex flex-col items-center justify-center gap-3 rounded border-2 border-dashed px-4 py-10 text-center transition-colors wide:min-h-72 ${
                  dragging ? 'border-action bg-picked' : 'border-ink-soft bg-sheet'
                }`}
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragging(true)
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false)
                }}
                onDrop={onDrop}
              >
                <p className="text-22 font-semibold">
                  {busy === 'reading' ? 'Reading the file' : dragging ? 'Drop the file to read it' : 'Drop a contract here'}
                </p>
                <button
                  type="button"
                  className="btn btn-main px-6"
                  disabled={busy !== null}
                  onClick={() => picker.current?.click()}
                >
                  Choose a file
                </button>
                <p className="text-ink-soft">PDF, Word or text, up to 5 MB</p>
              </div>
              <div className="grid gap-4">
                <Choice
                  title="Paste text"
                  text="Copy the contract from an email or document."
                  disabled={busy !== null}
                  onClick={() => {
                    setPasting(true)
                    setError('')
                  }}
                />
                <Choice
                  title="Try a sample"
                  text="See a full review without your own contract."
                  disabled={busy !== null}
                  expanded={showSamples}
                  onClick={() => setShowSamples(!showSamples)}
                />
              </div>
            </div>
            {alert}
            {showSamples && (
              <section aria-label="Samples" className="mt-6">
                <h2 className="text-17 font-semibold">Pick a sample</h2>
                {!samples && !samplesError && <p className="mt-2 text-ink-soft">Loading samples</p>}
                {samplesError && (
                  <p className="mt-2">
                    The samples did not load.{' '}
                    <button type="button" className="link" onClick={loadSamples}>
                      Load them again
                    </button>
                  </p>
                )}
                <div className="mt-3 grid gap-3 wide:grid-cols-2">
                  {samples?.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      className="card p-4 text-left transition-colors hover:border-action hover:bg-picked"
                      disabled={busy !== null}
                      onClick={() => {
                        replaceText(sample.text)
                        setName(sample.title)
                        setReadFrom('')
                      }}
                    >
                      <span className="block font-semibold">{sample.title}</span>
                      <span className="mt-1 block text-ink-soft">
                        {SAMPLE_SHOWS[sample.id] ?? 'A short vendor contract.'}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            )}
            <Example />
            <p className="mt-6 text-13 text-ink-soft">Demo only. Do not paste a real contract.</p>
          </>
        ) : (
          <div className="card mt-8 p-4 wide:p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <label htmlFor="contract" className="text-17 font-semibold">
                {name || 'Contract text'}
              </label>
              <span id="count" className={`text-13 ${over ? 'font-semibold text-ask' : 'text-ink-soft'}`}>
                {number.format(count)} of {number.format(MAX_CHARS)} characters
                {over && `, ${number.format(count - MAX_CHARS)} too many`}
              </span>
            </div>
            {readFrom && (
              <p role="status" className="mt-1 text-ink-soft">
                This is the text we read from {readFrom}. Check it and fix anything that came out wrong.
              </p>
            )}
            <textarea
              ref={box}
              id="contract"
              className="field mt-3 block h-[clamp(240px,46vh,560px)] resize-y font-serif text-17 leading-[1.65]"
              placeholder="Paste the contract here"
              autoFocus={pasting}
              value={text}
              readOnly={busy !== null}
              aria-describedby="count"
              aria-invalid={over}
              onChange={(e) => {
                // An emptied box stays open, so the person can paste again.
                setPasting(true)
                replaceText(e.target.value)
                if (!e.target.value) {
                  setName('')
                  setReadFrom('')
                }
              }}
            />
            {alert}
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-3">
              <button type="button" className="btn btn-main px-6" disabled={busy !== null} onClick={review}>
                {busy === 'starting' ? 'Starting review' : 'Review contract'}
              </button>
              <button
                type="button"
                className="btn"
                disabled={busy !== null}
                onClick={() => {
                  replaceText('')
                  setName('')
                  setReadFrom('')
                  setPasting(false)
                }}
              >
                Choose another contract
              </button>
              <p className="text-13 text-ink-soft">Demo only. Do not paste a real contract.</p>
            </div>
          </div>
        )}
      </main>
    </>
  )
}

function Choice(props: { title: string; text: string; disabled: boolean; expanded?: boolean; onClick: () => void }) {
  const { title, text, disabled, expanded, onClick } = props
  return (
    <button
      type="button"
      className={`card flex flex-col justify-center p-5 text-left transition-colors hover:border-action hover:bg-picked ${
        expanded ? 'border-action bg-picked' : ''
      }`}
      disabled={disabled}
      aria-expanded={expanded}
      onClick={onClick}
    >
      <span className="text-17 font-semibold">{title}</span>
      <span className="mt-1 text-ink-soft">{text}</span>
    </button>
  )
}

const EXAMPLE = [
  "Either party may terminate for convenience upon 7 days' written notice.",
  "Either party may terminate for convenience upon 30 days' written notice.",
]
const NO_MARKS: never[] = []

function Example() {
  return (
    <figure className="card mt-10 grid gap-4 p-5 wide:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] wide:gap-8 wide:p-6">
      <div>
        <figcaption className="text-13 font-medium text-ink-soft">Example</figcaption>
        <p className="contract mt-1">
          <Redline before={EXAMPLE[0]} after={EXAMPLE[1]} marks={NO_MARKS} onOpenMark={() => {}} />
        </p>
      </div>
      <div className="border-t border-line pt-4 wide:border-t-0 wide:border-l wide:pt-0 wide:pl-8">
        <p className="font-semibold">Suggested change</p>
        <p className="mt-1">The clause gives 7 days' notice. The playbook asks for at least 30.</p>
      </div>
    </figure>
  )
}
