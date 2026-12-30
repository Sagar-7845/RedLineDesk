import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diffWords } from '../src/lib/diff.ts'
import { countChars, fileProblem, MAX_BYTES } from '../src/lib/file.ts'
import {
  allSteps, currentText, headingLength, PLACE_BLANK, proposedWith, readersDisagree, tally,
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
  const decided = (action: 'edit' | 'reject', final_text: string | null) =>
    currentText({ ...base, decision: { action, final_text, answer: null } }, 'x')
  assert.equal(decided('reject', null), base.original_text)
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
  assert.equal(steps.length, 8)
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
