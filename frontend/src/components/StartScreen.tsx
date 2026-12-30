import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react'
import { api } from '../api'
import { openReview } from '../App'
import { ApiError, messageOf } from '../lib/errors'
import { countChars, FILE_ERRORS, fileProblem, MAX_CHARS } from '../lib/file'
import { newKey, saveSource } from '../lib/source'
import { openTab } from '../lib/tabs'
import type { Sample } from '../types'
import { TopBar } from './TopBar'

const number = new Intl.NumberFormat('en')

/** A pasted contract is named after its first line. */
const titleFrom = (text: string) => text.trim().split('\n', 1)[0].trim().slice(0, 120)

// Typed text survives a look at another tab. It is in memory only, never stored.
let unsent = { text: '', name: '', readFrom: '' }

export function StartScreen() {
  const [text, setText] = useState(unsent.text)
  const [name, setName] = useState(unsent.name)
  const [readFrom, setReadFrom] = useState(unsent.readFrom)
  const [moreSamples, setMoreSamples] = useState(false)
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

  return (
    <>
      <TopBar current="#/" />
      <main className="mx-auto max-w-[880px] px-4 py-6 wide:py-10">
        <h1 className="text-22 font-semibold">Check a contract against the Zycus playbook</h1>
        <div
          className={`mt-4 rounded border bg-sheet p-4 wide:p-6 ${
            dragging ? 'border-action outline-2 outline-action' : 'border-line'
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
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <button type="button" className="btn" disabled={busy !== null} onClick={() => picker.current?.click()}>
              Choose a file
            </button>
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
            <p className="text-ink-soft">
              {dragging ? 'Drop the file to read it.' : 'Or drop it here. PDF, Word or text, up to 5 MB.'}
            </p>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-ink-soft" id="samples-label">
              Or try a sample:
            </span>
            {samples?.slice(0, moreSamples ? undefined : 2).map((sample) => (
              <button
                key={sample.id}
                type="button"
                className="btn"
                disabled={busy !== null}
                onClick={() => {
                  replaceText(sample.text)
                  setName(sample.title)
                  setReadFrom('')
                  box.current?.scrollTo(0, 0)
                }}
              >
                {sample.title}
              </button>
            ))}
            {samples && samples.length > 2 && (
              <button
                type="button"
                className="link px-1 py-2"
                aria-expanded={moreSamples}
                onClick={() => setMoreSamples(!moreSamples)}
              >
                {moreSamples ? 'Fewer samples' : 'More samples'}
              </button>
            )}
            {!samples && !samplesError && <span className="flex h-10 items-center text-ink-soft">Loading samples</span>}
            {samplesError && (
              <span className="text-ink-soft">
                The samples did not load.{' '}
                <button type="button" className="link" onClick={loadSamples}>
                  Load them again
                </button>
              </span>
            )}
          </div>

          <div className="mt-6 flex flex-wrap items-baseline justify-between gap-x-4">
            <label htmlFor="contract" className="font-medium">
              Contract text
            </label>
            <span id="count" className={`text-13 ${over ? 'font-semibold text-ask' : 'text-ink-soft'}`}>
              {number.format(count)} of {number.format(MAX_CHARS)} characters
              {over && `, ${number.format(count - MAX_CHARS)} too many`}
            </span>
          </div>
          <p role="status" className="text-13 text-ink-soft">
            {busy === 'reading'
              ? 'Reading the file'
              : readFrom && `This is the text we read from ${readFrom}. Check it and fix anything that came out wrong.`}
          </p>
          <textarea
            ref={box}
            id="contract"
            className="field mt-2 block h-[clamp(240px,46vh,560px)] resize-y font-serif text-17 leading-[1.65]"
            placeholder="Paste the contract here"
            value={text}
            readOnly={busy !== null}
            aria-describedby="count"
            aria-invalid={over}
            onChange={(e) => {
              replaceText(e.target.value)
              if (!e.target.value) {
                setName('')
                setReadFrom('')
              }
            }}
          />

          {error && (
            <p role="alert" className="notice mt-4">
              {error}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
            <button type="button" className="btn btn-main" disabled={busy !== null} onClick={review}>
              {busy === 'starting' ? 'Starting review' : 'Review contract'}
            </button>
            <p className="text-13 text-ink-soft">Demo only. Do not paste a real contract.</p>
          </div>
        </div>
      </main>
    </>
  )
}
