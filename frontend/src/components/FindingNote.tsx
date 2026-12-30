import { useId, useState } from 'react'
import { factName, factNames, factValue, readersDisagree, ruleName, sameFact } from '../lib/review'
import type { Finding } from '../types'

/** One rule's result: a sentence, and the evidence behind "Why?". */
export function FindingNote(props: { finding: Finding; title: string | null; lead: string | null }) {
  const { finding, title, lead } = props
  const [open, setOpen] = useState(false)
  const id = useId()
  const failed = finding.checks.filter((c) => !c.passed)
  const oneLine = finding.status === 'compliant'
  const name = ruleName(finding.rule_id)

  return (
    <div>
      <p>
        {lead && <span className="mr-3 font-semibold">{lead}</span>}
        {title && (
          <span className="block font-medium">
            {name}: {oneLine ? 'follows the playbook' : title.toLowerCase()}
          </span>
        )}
        {oneLine ? !title && `${name}. ` : `${finding.reason} `}
        <button
          type="button"
          className="link"
          aria-expanded={open}
          aria-controls={id}
          aria-label={`Why? ${name}`}
          onClick={() => setOpen(!open)}
        >
          {open ? 'Hide why' : 'Why?'}
        </button>
      </p>
      {finding.status === 'needs_you' && failed.length > 0 && (
        <p className="mt-1 text-ink-soft">
          {failed.length === 1 ? 'Failed check: ' : 'Failed checks: '}
          {failed.map((c) => c.name.toLowerCase()).join(', ')}.
          {readersDisagree(finding) && <strong className="font-semibold text-ask"> The two readers disagree.</strong>}
        </p>
      )}
      <div id={id} hidden={!open}>
        {open && <Evidence finding={finding} />}
      </div>
    </div>
  )
}

function Evidence({ finding }: { finding: Finding }) {
  const { reader_a: a, reader_b: b } = finding
  const facts = factNames(a, b)
  const disagree = readersDisagree(finding)

  return (
    <div className="mt-3 flex flex-col gap-4 border-t border-line pt-3">
      {finding.status === 'compliant' && <p>{finding.reason}</p>}
      <div>
        <h3 className="font-semibold">Quote from the contract</h3>
        {finding.quote ? <blockquote className="font-serif">“{finding.quote}”</blockquote> : <p>No quote was found.</p>}
      </div>
      <div>
        <h3 className="font-semibold">Playbook rule</h3>
        <p>{finding.rule_text}</p>
      </div>
      <div>
        <h3 className="font-semibold">Checks</h3>
        <ul className="flex flex-col gap-2">
          {finding.checks.map((check) => (
            <li key={check.name} className="grid grid-cols-[56px_minmax(0,1fr)] gap-x-2">
              <span className={check.passed ? 'text-ink-soft' : 'font-semibold text-ask'}>
                {check.passed ? 'Passed' : 'Failed'}
              </span>
              <span>
                <span className="font-medium">{check.name}.</span> {check.detail}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="font-semibold">What each reader found</h3>
        {disagree && <p className="font-medium text-ask">The readers disagree. The marked rows differ.</p>}
        {facts.length === 0 ? (
          <p>Neither reader found any facts.</p>
        ) : (
          <table className="mt-1 w-full table-fixed border-collapse text-left wrap-anywhere">
            <thead>
              <tr className="border-b border-line text-13 text-ink-soft">
                <th scope="col" className="py-1 pr-2 font-medium">Fact</th>
                <th scope="col" className="px-2 py-1 font-medium">Reader</th>
                <th scope="col" className="px-2 py-1 font-medium">Second reader</th>
              </tr>
            </thead>
            <tbody>
              {facts.map((fact) => {
                const same = sameFact(a, b, fact)
                return (
                  <tr key={fact} className={`border-b border-line align-top ${same ? '' : 'bg-ask-soft'}`}>
                    <th scope="row" className="py-2 pr-2 font-normal">
                      {factName(fact)}
                      {!same && <span className="block font-semibold text-ask">Differs</span>}
                    </th>
                    {[a, b].map((reader, i) => (
                      <td key={i} className={`px-2 py-2 ${same ? '' : 'font-semibold'}`}>
                        {reader ? factValue(reader[fact]) : 'Found nothing'}
                      </td>
                    ))}
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
