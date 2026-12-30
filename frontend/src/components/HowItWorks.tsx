const STEPS: [string, 'AI' | 'Code', string][] = [
  ['Split clauses', 'Code', 'Cuts the contract into its clauses without changing a word.'],
  ['Reader', 'AI', 'Pulls out the facts for each rule, such as days of notice, with the exact quote.'],
  ['Second reader', 'AI', 'A different model does the same job without seeing the first answer.'],
  ['Check playbook', 'Code', 'Compares the facts with the rules. No AI decides if a number passes.'],
  ['Meaning reader', 'AI', 'Looks for wording that means something other than it seems to.'],
  ['Drafter', 'AI', 'Writes new wording where a rule is broken or unclear.'],
  ['Critic', 'AI', 'Reads the new wording from scratch and lists anything else that changed.'],
  ['Recheck', 'Code', 'Tests the new wording against the rules. If it fails, the Drafter gets one more try.'],
  ['Route', 'Code', 'Decides what is a suggestion and what needs you.'],
]

const CHECKS = [
  ['Quote is real', 'The quoted words are really in the clause.'],
  ['Readers agree', 'Both readers found the same facts.'],
  ['Rule is clear', 'The clause gives an answer, and the rule does not ask for a person.'],
  ['Rewrite holds', 'The new wording passes the rule and changes nothing else.'],
]

export function HowItWorks() {
  return (
    <main className="mx-auto max-w-[880px] px-4 py-8 wide:py-12">
      <h1 className="text-30 font-semibold">How it works</h1>
      <p className="mt-2 text-ink-soft">AI reads and writes. Code compares and decides the route. You make the decision.</p>

      <h2 className="mt-8 text-22 font-semibold">The nine steps</h2>
      <ol className="card mt-3 px-4 wide:px-5">
        {STEPS.map(([name, kind, job], i) => (
          <li key={name} className="flex gap-3 border-b border-line py-3 last:border-b-0">
            <span className="w-5 shrink-0 text-ink-soft">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{name}</span>
              <span className="block">{job}</span>
            </span>
            <span
              className={`h-fit w-12 shrink-0 rounded border py-0.5 text-center text-13 font-medium ${
                kind === 'AI' ? 'border-action bg-picked text-action' : 'border-line text-ink-soft'
              }`}
            >
              {kind}
            </span>
          </li>
        ))}
      </ol>

      <h2 className="mt-8 text-22 font-semibold">The four checks</h2>
      <p className="mt-1">Every finding goes through these. Each one passes or fails, and you can see why.</p>
      <dl className="mt-3 grid gap-3 wide:grid-cols-2">
        {CHECKS.map(([name, text]) => (
          <div key={name} className="card p-4">
            <dt className="font-semibold">{name}</dt>
            <dd className="mt-1">{text}</dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-8 text-22 font-semibold">When the app is not sure</h2>
      <div className="card mt-3 flex flex-col gap-3 p-4 wide:p-5">
        <p>If any check fails, the clause is marked "Needs you" with the exact question to answer.</p>
        <p>You accept, edit, reject or escalate. The review cannot be finished while one of these is open.</p>
        <p>Anything no rule covers is labelled "Not checked by any rule". It is never called approved.</p>
        <p>If a step stops working, the review fails and says so. Half a result is never shown as finished.</p>
      </div>
    </main>
  )
}
