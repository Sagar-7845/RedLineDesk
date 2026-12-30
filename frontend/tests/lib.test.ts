import { inShort, plainClause } from '../src/lib/plain.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diffWords, fitsAbove } from '../src/lib/diff.ts'
import { changeDraft, clearDrafts, loadDrafts } from '../src/lib/drafts.ts'
import { countChars, fileProblem, MAX_BYTES } from '../src/lib/file.ts'
import { findQuote, markParts, replaceQuote } from '../src/lib/quote.ts'
import { vendorChanges, vendorReply } from '../src/lib/reply.ts'
import { changedSentences, finalText, reportGroups, reportSentence, sentences } from '../src/lib/report.ts'
import { withClosed, withOpened } from '../src/lib/tabs.ts'
import {
  allSteps, clauseState, currentText, nextOpenClause, headingLength, isDecidable, passesButHides, PLACE_BLANK, proposedWith, readersDisagree, tabStatus, tally,
} from '../src/lib/review.ts'

const show = (a: string, b: string) =>
  diffWords(a, b)
    .map((p) => (p.kind === 'del' ? `[-${p.text}-]` : p.kind === 'ins' ? `{+${p.text}+}` : p.text))
    .join('')
const after = (a: string, b: string) =>
  diffWords(a, b).filter((p) => p.kind !== 'del').map((p) => p.text).join('')

test('only the changed word is marked', () => {
  assert.equal(show('paid within 15 days of receipt.', 'paid within 30 days of receipt.'),
    'paid within [-15-]{+30+} days of receipt.')
})
test('same text and spacing-only changes have no marks', () => {
  assert.equal(show('a b\nc.', 'a b\nc.'), 'a b\nc.')
  assert.equal(show('a  b\nc.', 'a b c.'), 'a b c.')
})
test('insert only, delete only, and empty sides', () => {
  assert.equal(show('One. Three.', 'One. Two is new. Three.'), 'One. {+Two is new.+} Three.')
  assert.equal(show('keep this gone.', 'keep this.'), 'keep this[- gone-].')
  assert.equal(show('Vendor, who may', 'Vendor may'), 'Vendor [-, who -]may')
  assert.equal(show('', 'new'), '{+new+}')
  assert.equal(show('old', ''), '[-old-]')
})
test('the visible new text is always exactly the new wording', () => {
  const words = ['a', 'b', '7 ', "days' ", '.', ', ', '\n', 'Vendor ', '(3) ', '”']
  let seed = 7
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648)
  const text = () => Array.from({ length: 12 }, () => words[next() % words.length]).join('')
  for (let i = 0; i < 2000; i++) {
    const [a, b] = [text(), text()]
    assert.equal(after(a, b), b)
  }
})

const base = {
  clause_id: '6', heading: 'Governing Law', original_text: '6. Governing Law. Laws of A.',
  proposed_text: `6. Governing Law. Laws of ${PLACE_BLANK}. Courts of ${PLACE_BLANK}.`,
  status: 'needs_you' as const, severity: null, question: null, findings: [], uncovered_terms: [],
  decision: null,
}
test('the place replaces every blank, and $ is taken literally', () => {
  assert.equal(proposedWith(base, ' $& '), '6. Governing Law. Laws of $&. Courts of $&.')
  assert.equal(proposedWith(base, '  '), base.proposed_text)
})
test('a rejected clause shows the original, an edited one the edit', () => {
  const decided = (action: 'edit' | 'reject' | 'escalate', final_text: string | null) =>
    currentText({ ...base, decision: { action, final_text, answer: null } }, 'x')
  assert.equal(decided('reject', null), base.original_text)
  assert.equal(decided('escalate', null), base.original_text)
  assert.equal(decided('edit', 'mine'), 'mine')
})
test('undecided clauses are never counted as accepted', () => {
  const t = tally({ clauses: [base, { ...base, status: 'suggested' }, { ...base, status: 'compliant' }] } as never)
  assert.deepEqual([t.accepted.length, t.undecided.length], [0, 2])
})
test('heading is found with its number, and absent headings give 0', () => {
  assert.equal(headingLength(base.original_text, 'Governing Law'), '6. Governing Law.'.length)
  assert.equal(headingLength('Some text', 'Paragraph 1'), 0)
})
test('steps are matched by name in any style', () => {
  const steps = allSteps([{ name: 'Second Reader', status: 'running', duration_ms: null, batch: 2, batch_count: 4 }])
  assert.equal(steps.length, 9)
  assert.equal(steps[4].key, 'meaning_reader')
  assert.equal(steps[2].batch, 2)
})
test('readers disagree when one fact differs or one reader found nothing', () => {
  const f = (a: unknown, b: unknown) => readersDisagree({ reader_a: a, reader_b: b } as never)
  assert.equal(f({ x: 1 }, { x: 1 }), false)
  assert.equal(f({ x: 1 }, { x: null }), true)
  assert.equal(f({ x: 1 }, null), true)
})
test('file checks at the size boundary, and characters counted like Python', () => {
  assert.equal(fileProblem({ name: 'A.PDF', size: MAX_BYTES }), null)
  assert.match(fileProblem({ name: 'a.pdf', size: MAX_BYTES + 1 })!, /over 5 MB/)
  assert.match(fileProblem({ name: 'a.doc', size: 1 })!, /\.docx/)
  assert.match(fileProblem({ name: 'a.txt', size: 0 })!, /no text/)
  assert.equal(countChars('a𝒳'), 2)
})

test('a quote is found exactly, or with other spacing, case, quotes and dashes', () => {
  assert.deepEqual(findQuote('x (a.b) y', '(a.b)'), { start: 2, end: 7 })
  assert.deepEqual(findQuote('The “Fees”\nare non–refundable.', 'the "fees" are non-refundable.'), { start: 0, end: 30 })
  assert.equal(findQuote('abc', 'abd'), null)
  assert.equal(findQuote('abc', ' '), null)
})
test('a marked quote covers its words even where some are changed', () => {
  const [before, now] = ['Pay in 10 days or lose it.', 'Pay in 30 days or lose it.']
  const mark = { index: 0, ...findQuote(before, 'in 10 days')! }
  const parts = diffWords(before, now)
  const pieces = markParts(parts, before, [mark]).flat()
  assert.equal(pieces.filter((p) => p.marks.length).map((p) => p.text).join('|'), 'in |10| days')
  assert.equal(pieces.filter((p) => p.ends.length).length, 1)
  assert.equal(pieces.map((p) => p.text).join(''), parts.map((p) => p.text).join(''))
})
test('overlapping quotes each end once', () => {
  const text = 'one two three four'
  const marks = ['one two three', 'two three four'].map((q, index) => ({ index, ...findQuote(text, q)! }))
  const pieces = markParts(diffWords(text, text), text, marks).flat()
  assert.deepEqual(pieces.map((p) => [p.text, p.marks.join(), p.ends.join()]),
    [['one', '0', ''], [' ', '0', ''], ['two three', '0,1', '0'], [' ', '1', ''], ['four', '1', '1']].reduce<string[][]>((all, p) => {
      const last = all.at(-1)
      if (last && last[1] === p[1] && !last[2]) { last[0] += p[0]; last[2] = p[2] } else all.push([...p])
      return all
    }, []))
})
test('safer words replace the quote in the original and in a changed version', () => {
  const o = 'Notice of 10 days applies. End.'
  assert.equal(replaceQuote(o, o, 'of 10 days', 'of $& 60 days')!.text, 'Notice of $& 60 days applies. End.')
  assert.equal(replaceQuote(o, 'Notice of 30 days applies. New. End.', 'of 10 days', 'of 60 days')!.text,
    'Notice of 60 days applies. New. End.')
  assert.equal(replaceQuote(o, 'Notice of 30 days applies.', '10', '60')!.text, 'Notice of 60 days applies.')
  assert.equal(replaceQuote(o, o, 'missing', 'x'), null)
})
test('a clause that passes but hides something can be decided, and a missing trap list is empty', () => {
  const passed = { ...base, status: 'compliant' as const, findings: [{ verdict: 'pass' }], traps: [{}] } as never
  assert.equal(isDecidable(passed), true)
  assert.equal(passesButHides(passed), true)
  assert.equal(isDecidable({ ...base, status: 'compliant' }), false)
})

test('each clause has one state, and a half-typed draft means in progress', () => {
  const decided = (action: string) => ({ ...base, decision: { action, final_text: null, answer: null } }) as never
  assert.equal(clauseState(base, undefined), 'to_review')
  assert.equal(clauseState(base, { edit: '' }), 'in_progress')
  assert.equal(clauseState(decided('reject'), { answer: 'x' }), 'decided')
  assert.equal(clauseState(decided('escalate'), undefined), 'escalated')
  assert.equal(clauseState({ ...base, status: 'not_covered' }, undefined), 'no_action')
})
test('next open clause goes forward, then wraps, then ends', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((clause_id) => ({ ...base, clause_id }))
  const done = { ...b, decision: { action: 'accept' as const, final_text: 'x', answer: null } }
  assert.equal(nextOpenClause([a, done, c], 'a')?.clause_id, 'c')
  assert.equal(nextOpenClause([a, done, c], 'c')?.clause_id, 'a')
  assert.equal(nextOpenClause([done], null), null)
})
test('drafts are kept per clause, and empty ones are removed', () => {
  const store = new Map<string, string>()
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k),
  } })
  changeDraft('r', '1', { answer: 'yes' })
  changeDraft('r', '2', { edit: '' })
  assert.deepEqual(loadDrafts('r'), { 1: { answer: 'yes' }, 2: { edit: '' } })
  changeDraft('r', '1', { answer: '' })
  assert.deepEqual(changeDraft('r', '2', { edit: undefined }), {})
  assert.equal(store.size, 0)
  changeDraft('r', '1', { answer: 'x' })
  clearDrafts('r')
  assert.equal(store.size, 0)
})

test('tabs open once, close into history and come back, holding ids and titles only', () => {
  const extra = { id: 'a', title: 'A', text: 'secret' }
  let t = withOpened({ open: [], closed: [] }, extra)
  t = withOpened(withOpened(t, { id: 'b', title: 'B' }), { id: 'a', title: 'A2' })
  assert.deepEqual(t.open, [{ id: 'a', title: 'A2' }, { id: 'b', title: 'B' }])
  t = withClosed(withClosed(t, 'a'), 'missing')
  assert.deepEqual(t, { open: [{ id: 'b', title: 'B' }], closed: [{ id: 'a', title: 'A2' }] })
  assert.deepEqual(withOpened(t, { id: 'a', title: 'A2' }).closed, [])
})
test('tab status in words', () => {
  const at = (r: object) => tabStatus({ status: 'done', clauses: [base, { ...base, decision: {} }], finished_at: null, ...r } as never)
  assert.deepEqual([at({}), at({ status: 'running' }), at({ status: 'queued' }), at({ status: 'failed' }), at({ finished_at: 'x' })],
    ['1 pending', 'Running', 'Waiting', 'Failed', 'Finished'])
})

test('the vendor reply holds accepted and edited changes, and nothing internal', () => {
  const clause = (clause_id: string, action: string | null, final_text: string | null, more = {}) => ({
    clause_id, heading: `H${clause_id}`, original_text: `old ${clause_id}`, proposed_text: `new ${clause_id}`,
    status: 'suggested', severity: 'escalate', question: 'INTERNAL question', uncovered_terms: [],
    findings: [{ rule_id: 'payment_terms', verdict: 'deviation', reason: 'INTERNAL reason', severity: 'escalate' }],
    decision: action && { action, final_text, answer: 'INTERNAL note' }, ...more,
  })
  const review = { clauses: [
    clause('1', 'accept', 'new 1'), clause('2', 'edit', 'mine 2', { findings: [], traps: [{ kind: 'weak_promise', harm: 'INTERNAL harm' }] }),
    clause('3', 'reject', 'old 3'), clause('4', 'escalate', 'old 4'), clause('5', null, null),
    clause('6', 'accept', 'old  6', { proposed_text: null }),
  ] } as never
  const changes = vendorChanges(review)
  assert.deepEqual(changes.map((c) => c.sentences[0].after), ['new 1', 'mine 2'])
  const text = vendorReply(changes)
  assert.match(text, /ask for 2 changes/)
  assert.match(text, /old 1[^]*new 1[^]*normal payment cycle[^]*mine 2[^]*what each party commits to/)
  assert.doesNotMatch(text, /INTERNAL|escalat|negotiate|playbook|old [3-6]/i)
})

test('only short one-line replacements are written above', () => {
  const del = (text: string) => ({ kind: 'del' as const, text })
  const ins = (text: string) => ({ kind: 'ins' as const, text })
  assert.equal(fitsAbove(del('15'), ins('30')), true)
  assert.equal(fitsAbove(del('x'.repeat(24)), ins('y')), true)
  assert.equal(fitsAbove(del('x'.repeat(25)), ins('y')), false)
  assert.equal(fitsAbove(del('15'), ins('30\nand')), false)
  assert.equal(fitsAbove(del('15'), undefined), false)
  assert.equal(fitsAbove(ins('15'), ins('30')), false)
})

test('only the changed sentences are reported', () => {
  assert.deepEqual(sentences('Acme Ltd. The Vendor pays. See No. Five. Done.'), ['Acme Ltd. The Vendor pays.', 'See No. Five.', 'Done.'])
  assert.deepEqual(changedSentences('A stays. Pay in 10 days. B stays.', 'A stays. Pay in 30 days. New one. B stays.'),
    [{ before: 'Pay in 10 days.', after: 'Pay in 30 days. New one.' }])
  assert.deepEqual(changedSentences('A.  B b.', 'Aa. B b. Cc.'), [{ before: 'A. B b.', after: 'Aa. B b. Cc.' }])
  assert.deepEqual(changedSentences('Same  text.', 'Same text.'), [])
})
test('the report in plain words: at most four short sentences, and never ready while something is open', () => {
  const c = (clause_id: string, action: string | null, more = {}) => ({ ...base, clause_id, heading: 'Payment', status: 'suggested',
    original_text: 'Pay within 10 days.', proposed_text: 'Pay within 30 days.', uncovered_terms: [],
    findings: [{ rule_id: 'payment_terms', rule_text: 'r', verdict: 'deviation', severity: 'escalate', reason: 'x', reader_a: { payment_days: 10 }, reader_b: { payment_days: 10 } }],
    decision: action && { action, final_text: action === 'accept' ? 'Pay within 30 days.' : null, answer: null }, ...more })
  const short = (review: object) => inShort(review as never, reportGroups(review as never))
  const preamble = 'CLOUD AGREEMENT\n\nThis is made between Acme Ltd. ("Vendor") and Zycus Inc. ("Customer").'
  const open = { title: 'T', preamble, clauses: [c('1', 'accept'), c('2', 'escalate'), c('3', null), c('4', null, { status: 'not_covered', findings: [] })],
    rules_not_found: [{ rule_id: 'governing_law', rule_text: 'r' }] }
  const lines = short(open)
  assert.equal(lines.length, 4)
  assert.equal(lines[0], 'This is a cloud agreement between Acme Ltd. (the vendor) and Zycus Inc. (the customer).')
  assert.match(lines[1], /not ready to sign: 1 change needs .*, 1 clause waits .* and 1 clause has no decision/)
  assert.match(lines[2], /bills are due in 10 days/)
  assert.match(lines[3], /whose law applies.*clause 4/)
  const passed = c('1', null, { status: 'compliant', findings: [{ rule_id: 'x', verdict: 'pass', reason: 'Fine', reader_a: {}, reader_b: {} }] })
  const clear = short({ title: 'Mine', clauses: [passed] })
  assert.equal(clear[0], 'This report is about “Mine”.')
  assert.match(clear[1], /nothing that is still open/)
  assert.match(short({ title: 'Mine', clauses: [open.clauses[3]] })[1], /not ready to sign/)
})
test('each clause in plain words: numbers, added sentences, unknown rules and readings that differ', () => {
  const clause = (more: object) => plainClause({ ...base, heading: '', uncovered_terms: [], findings: [], ...more } as never)
  const was = 'Renew unless notice is given 10 days before. Either party may leave on 7 days notice.'
  const now = 'Renew unless notice is given 30 days before. No fee is due. Either party may leave on 30 days notice.'
  assert.deepEqual(clause({ original_text: was, decision: { action: 'edit', final_text: now, answer: null } }).changed,
    ['We changed 10 days to 30 days.', 'We added: “No fee is due.”', 'We changed 7 days to 30 days.'])
  const finding = { rule_id: 'own_rule', rule_text: 'Verdict on the playbook check', verdict: 'deviation', severity: 'negotiate', reason: 'A deviation on indemnity', reader_a: { a: 1 }, reader_b: { a: 1 } }
  const own = clause({ findings: [finding] })
  assert.deepEqual(own.says, ["A difference from our rules on indemnity (a promise to pay for the other side's losses)."])
  assert.doesNotMatch(JSON.stringify(own), /deviation|verdict|playbook/i)
  assert.match(clause({ findings: [{ ...finding, reader_a: { data_owner: 'vendor' }, reader_b: { data_owner: 'split' } }] }).says[0], /do not agree.*owns the data.*owns part/)
  assert.match(clause({ status: 'not_covered', original_text: 'Vendor is liable.' }).says.join(), /“Vendor is liable.”.*“liable” means/)
})
test('report groups: unchanged accepts and rejects are kept, undecided wording is never used', () => {
  const c = (clause_id: string, action: string | null, final_text: string | null) =>
    ({ ...base, clause_id, original_text: 'old', proposed_text: 'new', status: 'suggested', decision: action && { action, final_text, answer: null } })
  const clauses = [c('1', 'accept', 'new'), c('2', 'accept', 'old'), c('3', 'reject', 'old'), c('4', 'escalate', 'old'), c('5', null, null)]
  const groups = reportGroups({ clauses } as never)
  assert.equal(reportSentence(groups), '1 change to send, 1 waiting for an answer, 2 kept as written, 1 without a decision.')
  assert.deepEqual(clauses.map((x) => finalText(x as never)), ['new', 'old', 'old', 'old', 'old'])
})
