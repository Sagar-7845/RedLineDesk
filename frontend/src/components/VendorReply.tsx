import { useMemo, useRef, useState } from 'react'
import { vendorChanges, vendorReply } from '../lib/reply'
import type { Review } from '../types'

export function VendorReply({ review }: { review: Review }) {
  const changes = useMemo(() => vendorChanges(review), [review])
  const [text, setText] = useState(() => vendorReply(changes))
  const [copied, setCopied] = useState('')
  const box = useRef<HTMLTextAreaElement>(null)

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied('Copied.')
    } catch {
      box.current?.focus()
      box.current?.select()
      setCopied('Your browser blocked copying. The text is selected, so copy it with the keyboard or the menu.')
    }
  }

  return (
    <section className="mb-6 rounded border border-line bg-sheet p-4 wide:p-6">
      <h2 className="text-22 font-semibold">Reply to vendor</h2>
      {changes.length === 0 ? (
        <p className="mt-2">No wording was changed by an accepted or edited clause, so there is nothing to send.</p>
      ) : (
        <>
          <p className="mt-2">
            Built from the accepted and edited changes only. Read it and change anything you like. Nothing is sent
            automatically.
          </p>
          <label htmlFor="vendor-reply" className="mt-4 block font-medium">
            Message
          </label>
          <textarea
            ref={box}
            id="vendor-reply"
            className="field mt-1 block h-96 resize-y"
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setCopied('')
            }}
          />
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button type="button" className="btn btn-main" onClick={copy}>
              Copy
            </button>
            <p role="status">{copied}</p>
          </div>
        </>
      )}
    </section>
  )
}
