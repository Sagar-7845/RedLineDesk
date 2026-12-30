// Made-up data for building the screens without a backend. Used only when VITE_USE_MOCK=true.
import { ApiError } from '../lib/errors'
import { countChars, FILE_ERRORS, MAX_CHARS } from '../lib/file'
import { PLACE_BLANK } from '../lib/review'
import type { Api, Check, ClauseResult, Finding, Review, Sample, Step } from '../types'

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const check = (name: string, passed: boolean, detail: string): Check => ({ name, passed, detail })

const checks = (failed: Record<string, string> = {}): Check[] =>
  [
    ['Quote is real', 'The quote appears in this clause.'],
    ['Readers agree', 'Both readers found the same facts.'],
    ['Rule is clear', 'The rule gives a clear answer for this clause.'],
    ['Rewrite holds', 'The new wording passes the rule and changes nothing else.'],
  ].map(([name, detail]) => check(name, !(name in failed), failed[name] ?? detail))

const clause = (
  c: Pick<ClauseResult, 'clause_id' | 'heading' | 'original_text' | 'status'> & Partial<ClauseResult>,
): ClauseResult => ({
  proposed_text: null,
  severity: null,
  question: null,
  findings: [],
  uncovered_terms: [],
  decision: null,
  ...c,
})

const RULES = {
  termination_notice: "Termination for convenience requires at least 30 days' written notice.",
  auto_renewal:
    'Auto-renewal terms must include a notice period of at least 30 days before renewal, and must be cancellable without penalty.',
  payment_terms: 'Payment terms should be Net 30 or longer; anything shorter needs escalation.',
  liability_cap: 'Liability cap must not exceed 12 months of fees paid under the agreement.',
  indemnification: 'Indemnification must be mutual, not one-sided.',
  data_ownership:
    'All data processed under the agreement remains the property of Zycus (or its customer, where applicable).',
  governing_law:
    "Governing law/jurisdiction should be a mutually neutral or Zycus-favorable jurisdiction, not automatically the counterparty's home jurisdiction.",
}

const finding = (
  rule_id: keyof typeof RULES,
  f: Omit<Finding, 'rule_id' | 'rule_text' | 'checks' | 'reader_b'> & Partial<Finding>,
): Finding => ({
  rule_id,
  rule_text: RULES[rule_id],
  checks: checks(),
  reader_b: f.reader_a,
  ...f,
})

interface MockContract extends Sample {
  preamble: string
  clauses: ClauseResult[]
  rules_not_found: Review['rules_not_found']
}

const contract = (c: Omit<MockContract, 'text'>): MockContract => ({
  ...c,
  text: [c.preamble, ...c.clauses.map((x) => x.original_text)].join('\n\n'),
})

const CONTRACTS: MockContract[] = [
  contract({
    id: 'calder',
    title: 'Calder Freight Systems agreement',
    preamble:
      'FREIGHT SOFTWARE AGREEMENT\n\nThis agreement is entered into between Calder Freight Systems Ltd. ("Vendor") and Zycus Inc. ("Customer").',
    rules_not_found: [],
    clauses: [
      clause({
        clause_id: '1',
        heading: 'Term and Termination',
        original_text:
          "1. Term and Termination. This Agreement continues for an initial term of 12 months and renews for successive 12-month terms unless either party gives written notice of non-renewal at least 14 days before the end of the current term. Either party may terminate for convenience upon 10 days' written notice.",
        proposed_text:
          "1. Term and Termination. This Agreement continues for an initial term of 12 months and renews for successive 12-month terms unless either party gives written notice of non-renewal at least 30 days before the end of the current term. Either party may decline renewal without penalty. Either party may terminate for convenience upon 30 days' written notice.",
        status: 'suggested',
        severity: 'negotiate',
        findings: [
          finding('termination_notice', {
            verdict: 'deviation',
            status: 'suggested',
            severity: 'negotiate',
            reason: 'The clause allows termination on 10 days notice, and the playbook asks for at least 30.',
            quote: "Either party may terminate for convenience upon 10 days' written notice.",
            reader_a: { termination_notice_days: 10 },
          }),
          finding('auto_renewal', {
            verdict: 'deviation',
            status: 'suggested',
            severity: 'negotiate',
            reason:
              'Notice before renewal is 14 days instead of 30, and the clause does not say that stopping renewal is free of penalty.',
            quote: 'at least 14 days before the end of the current term',
            reader_a: { renewal_notice_days: 14, renewal_penalty_free: null },
          }),
        ],
        traps: [
          {
            kind: 'silence_as_consent',
            quote: 'gives written notice of non-renewal at least 14 days before the end of the current term',
            looks_like: 'Either side can stop the renewal.',
            really_means: 'If nobody acts in time, the contract runs for another year.',
            harm: 'Zycus could owe a full extra year of fees after one missed date.',
            example: 'The reminder is missed in a busy month, and 12 more months are due.',
            who_benefits: 'vendor',
            safer_words: 'gives written notice of non-renewal at least 30 days before the end of the current term, after Vendor has sent a written reminder',
            rule_id: 'auto_renewal',
          },
        ],
      }),
      clause({
        clause_id: '2',
        heading: 'Fees and Payment',
        original_text:
          '2. Fees and Payment. Customer shall pay all invoiced amounts within 20 days of receipt. Late payments accrue interest at 1.5% per month.',
        proposed_text:
          '2. Fees and Payment. Customer shall pay all invoiced amounts within 30 days of receipt. Late payments accrue interest at 1.5% per month.',
        status: 'suggested',
        severity: 'escalate',
        findings: [
          finding('payment_terms', {
            verdict: 'deviation',
            status: 'suggested',
            severity: 'escalate',
            reason: 'Payment is due in 20 days, and the playbook asks for 30 or longer.',
            quote: 'Customer shall pay all invoiced amounts within 20 days of receipt.',
            reader_a: { payment_days: 20 },
          }),
        ],
        uncovered_terms: [
          {
            quote: 'Late payments accrue interest at 1.5% per month.',
            why_it_matters: 'Interest at this rate adds up to 18% a year on any late invoice.',
          },
        ],
      }),
      clause({
        clause_id: '3',
        heading: 'Limitation of Liability',
        original_text:
          "3. Limitation of Liability. Vendor's total liability under this Agreement shall not exceed the fees paid by Customer in the six (6) months preceding the claim.",
        proposed_text:
          "3. Limitation of Liability. Vendor's total liability under this Agreement shall not exceed the fees paid by Customer in the twelve (12) months preceding the claim.",
        status: 'needs_you',
        severity: 'escalate',
        question:
          'The rule sets a maximum of 12 months. Here the cap limits what the Vendor owes Zycus, so a low cap hurts Zycus. Is 12 months a ceiling or a floor when Zycus is the customer?',
        findings: [
          finding('liability_cap', {
            verdict: 'deviation',
            status: 'needs_you',
            severity: 'escalate',
            reason: 'The cap is 6 months of fees, and the playbook sets it at 12.',
            quote: 'the fees paid by Customer in the six (6) months preceding the claim',
            reader_a: { cap_months: 6 },
            checks: checks({ 'Rule is clear': 'The playbook asks for a person to decide on this rule.' }),
          }),
        ],
      }),
      clause({
        clause_id: '4',
        heading: 'Indemnification',
        original_text:
          "4. Indemnification. Each party shall indemnify and hold harmless the other party from third-party claims arising out of the indemnifying party's breach of this Agreement, except where Vendor reasonably believes the claim was caused by Customer data. Vendor shall use commercially reasonable efforts to defend such claims. If Customer does not object to a proposed settlement within 5 days, Customer is deemed to accept it.",
        status: 'compliant',
        findings: [
          finding('indemnification', {
            verdict: 'pass',
            status: 'compliant',
            severity: 'escalate',
            reason: 'Both parties give the same indemnity, as the playbook asks.',
            quote: 'Each party shall indemnify and hold harmless the other party',
            reader_a: { indemnity: 'mutual' },
          }),
        ],
        traps: [
          {
            kind: 'hidden_exception',
            quote: 'except where Vendor reasonably believes the claim was caused by Customer data',
            looks_like: 'A fair exception for problems Customer causes.',
            really_means: 'Vendor decides alone when the exception applies.',
            harm: 'Zycus could pay for a claim that Vendor caused, because Vendor only has to believe otherwise.',
            example: 'A shipper sues over a routing fault. Vendor says it believes the address data was wrong, and pays nothing.',
            who_benefits: 'vendor',
            safer_words: 'except to the extent a court finds that the claim was caused by Customer data',
            rule_id: 'indemnification',
          },
          {
            kind: 'weak_promise',
            quote: 'Vendor shall use commercially reasonable efforts to defend such claims',
            looks_like: 'Vendor will defend Zycus.',
            really_means: 'Vendor only has to try, as far as it finds that sensible for its business.',
            harm: 'Zycus could face a lawsuit without a defence it thought it had.',
            example: 'The defence gets expensive. Vendor stops, and says further cost is not reasonable.',
            who_benefits: 'vendor',
            safer_words: 'Vendor shall defend such claims at its own cost',
            rule_id: null,
          },
          {
            kind: 'silence_as_consent',
            quote: 'If Customer does not object to a proposed settlement within 5 days, Customer is deemed to accept it',
            looks_like: 'A quick way to agree on settlements.',
            really_means: 'Saying nothing for 5 days counts as a yes.',
            harm: 'Zycus could be bound to a settlement nobody at Zycus read.',
            example: 'The email arrives on the first day of a holiday week. By the time it is read, the settlement is accepted.',
            who_benefits: 'vendor',
            safer_words: 'No settlement binds Customer without its written consent',
            rule_id: null,
          },
        ],
      }),
      clause({
        clause_id: '5',
        heading: 'Data Ownership',
        original_text:
          '5. Data Ownership. Customer keeps ownership of the records it submits. Route models and insights derived from those records belong to Vendor, who may use them to improve its products.',
        proposed_text:
          '5. Data Ownership. Customer keeps ownership of the records it submits. Route models and insights derived from those records belong to Customer. Vendor may use them only to provide the services.',
        status: 'needs_you',
        severity: 'escalate',
        question:
          'One reader says the vendor owns the data, the other says ownership is split. Does this clause give the vendor data that should belong to Zycus?',
        findings: [
          finding('data_ownership', {
            verdict: 'deviation',
            status: 'needs_you',
            severity: 'escalate',
            reason: 'The vendor owns the insights drawn from Zycus records, and the playbook gives all data to Zycus.',
            quote: 'Route models and insights derived from those records belong to Vendor',
            reader_a: { data_owner: 'vendor' },
            reader_b: { data_owner: 'split' },
            checks: checks({ 'Readers agree': 'The readers gave different answers on who owns the data.' }),
          }),
        ],
      }),
      clause({
        clause_id: '6',
        heading: 'Governing Law',
        original_text:
          "6. Governing Law. This Agreement is governed by the laws of the place where Vendor's headquarters is located, and the parties accept the exclusive jurisdiction of the courts there.",
        proposed_text: `6. Governing Law. This Agreement is governed by the laws of ${PLACE_BLANK}, and the parties accept the exclusive jurisdiction of the courts there.`,
        status: 'needs_you',
        severity: 'negotiate',
        question:
          'The playbook does not name a preferred jurisdiction. Which one should this contract use?',
        findings: [
          finding('governing_law', {
            verdict: 'deviation',
            status: 'needs_you',
            severity: 'negotiate',
            reason: "The contract uses the law of the vendor's home, which the playbook does not accept.",
            quote: "the laws of the place where Vendor's headquarters is located",
            reader_a: { law_basis: 'vendor_home' },
            checks: checks({ 'Rule is clear': 'The playbook asks for a person to choose the place.' }),
          }),
        ],
      }),
      clause({
        clause_id: '7',
        heading: 'Confidentiality',
        original_text:
          "7. Confidentiality. Each party shall protect the other party's confidential information using reasonable care for two years after this Agreement ends.",
        status: 'not_covered',
        uncovered_terms: [
          {
            quote: 'for two years after this Agreement ends',
            why_it_matters: 'After two years the vendor may disclose Zycus information.',
          },
        ],
        traps: [
          {
            kind: 'narrowed_definition',
            quote: 'using reasonable care for two years after this Agreement ends',
            looks_like: 'Information stays protected.',
            really_means: 'The protection stops after two years, even for trade secrets.',
            harm: 'Vendor could share Zycus pricing data with a competitor once two years have passed.',
            example: 'Three years later, Vendor uses Zycus freight rates in a sales pitch.',
            who_benefits: 'vendor',
            safer_words: null,
            rule_id: null,
          },
        ],
      }),
      clause({
        clause_id: '8',
        heading: 'General',
        original_text:
          "8. General. This Agreement is the entire agreement between the parties and replaces all earlier discussions; notwithstanding anything to the contrary in this Agreement, in any order form, in any policy of Customer, or in any later message, notice, purchase order or amendment that is not signed by an officer of Vendor, the terms published on Vendor's website, as Vendor may change them from time to time without notice, shall apply to all services, to all fees, to all data handled by the services and to all duties of Vendor, and shall prevail over every other term in this Agreement.",
        status: 'not_covered',
        traps: [
          {
            kind: 'override',
            quote: "notwithstanding anything to the contrary in this Agreement, in any order form, in any policy of Customer, or in any later message, notice, purchase order or amendment that is not signed by an officer of Vendor, the terms published on Vendor's website, as Vendor may change them from time to time without notice, shall apply to all services, to all fees, to all data handled by the services and to all duties of Vendor, and shall prevail over every other term in this Agreement",
            looks_like: 'A standard closing sentence.',
            really_means: "Vendor's web page beats every term you negotiated, and Vendor can change that page at any time.",
            harm: 'Every protection agreed in this contract could disappear without notice.',
            example: 'Vendor updates its website to allow 5-day payment terms. They apply from that day.',
            who_benefits: 'vendor',
            safer_words: "this Agreement prevails over any terms published on Vendor's website",
            rule_id: null,
          },
        ],
      }),
    ],
  }),
  contract({
    id: 'harrow',
    title: 'Harrow Analytics agreement',
    preamble:
      'ANALYTICS SERVICES AGREEMENT\n\nThis agreement is entered into between Harrow Analytics Ltd. ("Vendor") and Zycus Inc. ("Customer").',
    rules_not_found: [
      { rule_id: 'liability_cap', rule_text: RULES.liability_cap },
      { rule_id: 'governing_law', rule_text: RULES.governing_law },
    ],
    clauses: [
      clause({
        clause_id: '1',
        heading: 'Termination',
        original_text:
          "1. Termination. Either party may terminate for convenience upon 60 days' written notice.",
        status: 'compliant',
        findings: [
          finding('termination_notice', {
            verdict: 'pass',
            status: 'compliant',
            severity: 'negotiate',
            reason: 'Notice is 60 days, and the playbook asks for at least 30.',
            quote: "upon 60 days' written notice",
            reader_a: { termination_notice_days: 60 },
          }),
        ],
      }),
      clause({
        clause_id: '2',
        heading: 'Payment',
        original_text: '2. Payment. Customer shall pay all undisputed invoices within 45 days of receipt.',
        status: 'compliant',
        findings: [
          finding('payment_terms', {
            verdict: 'pass',
            status: 'compliant',
            severity: 'escalate',
            reason: 'Payment is due in 45 days, and the playbook asks for 30 or longer.',
            quote: 'within 45 days of receipt',
            reader_a: { payment_days: 45 },
          }),
        ],
      }),
    ],
  }),
  contract({
    id: 'marlow',
    title: 'Marlow Cloud agreement',
    preamble:
      'CLOUD SERVICES AGREEMENT\n\nThis agreement is entered into between Marlow Cloud GmbH ("Vendor") and Zycus Inc. ("Customer").',
    rules_not_found: [{ rule_id: 'governing_law', rule_text: RULES.governing_law }],
    clauses: [
      clause({
        clause_id: '1',
        heading: 'Termination',
        original_text:
          '1. Termination. Either party may terminate for convenience upon reasonable prior written notice.',
        proposed_text:
          "1. Termination. Either party may terminate for convenience upon at least 30 days' prior written notice.",
        status: 'needs_you',
        severity: 'negotiate',
        question: 'The clause says "reasonable" notice and gives no number. Is 30 days right for this contract?',
        findings: [
          finding('termination_notice', {
            verdict: 'unclear',
            status: 'needs_you',
            severity: 'negotiate',
            reason: 'The clause gives no number of days, and the playbook asks for at least 30.',
            quote: 'upon reasonable prior written notice',
            reader_a: { termination_notice_days: null },
            checks: checks({ 'Rule is clear': 'The clause does not say how many days.' }),
          }),
        ],
      }),
      clause({
        clause_id: '2',
        heading: 'Limitation of Liability',
        original_text:
          "2. Limitation of Liability. Vendor's total liability shall not exceed the fees paid in the twelve (12) months preceding the claim.",
        status: 'needs_you',
        severity: 'escalate',
        question: 'The cap matches the playbook at 12 months. Are you happy with it when Zycus is the customer?',
        findings: [
          finding('liability_cap', {
            verdict: 'pass',
            status: 'needs_you',
            severity: 'escalate',
            reason: 'The cap is 12 months of fees, as the playbook asks, but this rule always needs a person.',
            quote: 'the fees paid in the twelve (12) months preceding the claim',
            reader_a: { cap_months: 12 },
            checks: checks({ 'Rule is clear': 'The playbook asks for a person to decide on this rule.' }),
          }),
        ],
      }),
    ],
  }),
]

/** Text that is not one of the three samples. Nothing is checked, so nothing is claimed. */
const unknownContract = (title: string, text: string): MockContract => ({
  id: 'own',
  title,
  text,
  preamble: '',
  rules_not_found: [],
  clauses: text
    .split(/\n\s*\n/)
    .filter((p) => p.trim())
    .map((p, i) =>
      clause({
        clause_id: String(i + 1),
        heading: `Paragraph ${i + 1}`,
        original_text: p.trim(),
        status: 'not_covered',
      }),
    ),
})

// ---- A pretend server. It lives in localStorage, because a real server would remember its reviews. ----

interface Stored {
  review: Review
  startedAt: number
}

const KEY = 'redlinedesk:mock-server'
const read = (): Record<string, Stored> => JSON.parse(localStorage.getItem(KEY) ?? '{}')
const write = (all: Record<string, Stored>) => localStorage.setItem(KEY, JSON.stringify(all))

const TIMELINE = [
  { name: 'split_clauses', from: 0, to: 400, batches: 1 },
  { name: 'reader', from: 400, to: 4400, batches: 4 },
  { name: 'second_reader', from: 400, to: 5200, batches: 4 },
  { name: 'check_playbook', from: 5200, to: 5500, batches: 1 },
  { name: 'meaning_reader', from: 5500, to: 6500, batches: 1 },
  { name: 'drafter', from: 6500, to: 7500, batches: 1 },
  { name: 'critic', from: 7500, to: 9000, batches: 1 },
  { name: 'recheck', from: 9000, to: 9200, batches: 1 },
  { name: 'route', from: 9200, to: 9500, batches: 1 },
]
const TOTAL = 9500

const stepsAt = (elapsed: number): Step[] =>
  TIMELINE.map(({ name, from, to, batches }) => {
    const status = elapsed >= to ? 'done' : elapsed >= from ? 'running' : 'waiting'
    const share = Math.max(0, Math.min(1, (elapsed - from) / (to - from)))
    return {
      name,
      status,
      duration_ms: status === 'done' ? to - from : null,
      batch: Math.min(batches, Math.floor(share * batches) + 1),
      batch_count: batches,
    }
  })

const keys = new Map<string, string>()

function find(id: string): [Record<string, Stored>, Stored] {
  const all = read()
  if (!all[id]) throw new ApiError(404, 'We could not find this review.')
  return [all, all[id]]
}

export const mockApi: Api = {
  async extract(file) {
    await wait(700)
    const name = file.name.toLowerCase()
    if (name.includes('scan')) throw new ApiError(422, FILE_ERRORS.scan)
    if (name.includes('password')) throw new ApiError(422, FILE_ERRORS.password)
    if (name.includes('damaged')) throw new ApiError(422, FILE_ERRORS.damaged)
    if (name.includes('empty')) throw new ApiError(422, FILE_ERRORS.empty)
    if (name.includes('long')) throw new ApiError(422, FILE_ERRORS.long)
    // The browser cannot read a PDF or Word file here, so the mock returns a sample.
    const text = name.endsWith('.txt') ? await file.text() : CONTRACTS[0].text
    if (!text.trim()) throw new ApiError(422, FILE_ERRORS.empty)
    if (countChars(text) > MAX_CHARS) throw new ApiError(422, FILE_ERRORS.long)
    return text
  },

  async startReview({ title, text, fresh }, idempotencyKey) {
    const known = keys.get(idempotencyKey)
    if (known) return known
    const id = crypto.randomUUID()
    keys.set(idempotencyKey, id)
    await wait(400)
    const source =
      CONTRACTS.find((c) => text.includes(c.preamble.split('\n\n')[1])) ?? unknownContract(title, text)
    const all = read()
    const saved = Object.values(all).some((s) => s.review.title === title && Date.now() - s.startedAt > TOTAL)
    const cached = saved && !fresh
    all[id] = {
      startedAt: cached ? 0 : Date.now(),
      review: {
        id,
        title,
        status: 'queued',
        error: null,
        cached,
        steps: [],
        clauses: structuredClone(source.clauses),
        finished_at: null,
        preamble: source.preamble,
        source_text: text,
        rules_not_found: source.rules_not_found,
      },
    }
    write(all)
    return id
  },

  async getReview(id) {
    await wait(100)
    const [, { review, startedAt }] = find(id)
    const elapsed = Date.now() - startedAt
    const done = elapsed >= TOTAL
    return {
      ...review,
      status: done ? 'done' : 'running',
      steps: stepsAt(elapsed),
      clauses: done ? review.clauses : [],
    }
  },

  async getPlaybook() {
    await wait(100)
    const why: Record<keyof typeof RULES, string> = {
      termination_notice: "Shorter notice periods don't give enough time to transition critical procurement workflows.",
      auto_renewal: 'Silent auto-renewals with penalties trap the company into unwanted terms.',
      payment_terms: 'Shorter payment cycles create working-capital strain and are non-standard.',
      liability_cap: 'Uncapped or excessive liability exposure is a standard deal-breaker for procurement contracts.',
      indemnification: 'One-sided indemnification unfairly shifts risk onto Zycus.',
      data_ownership: 'Ambiguous data ownership clauses create downstream compliance and IP risk.',
      governing_law: 'Unfavorable jurisdiction increases legal cost and risk if disputes arise.',
    }
    const negotiate = ['termination_notice', 'auto_renewal', 'governing_law']
    return (Object.keys(RULES) as (keyof typeof RULES)[]).map((id) => ({
      id,
      rule: RULES[id],
      why: why[id],
      severity: negotiate.includes(id) ? ('negotiate' as const) : ('escalate' as const),
      needs_human_decision: id === 'liability_cap' || id === 'governing_law',
    }))
  },

  async getSamples() {
    await wait(150)
    return CONTRACTS.map(({ id, title, text }) => ({ id, title, text }))
  },

  async decide(reviewId, clauseId, { action, final_text, answer }) {
    await wait(300)
    const [all, { review }] = find(reviewId)
    const target = review.clauses.find((c) => c.clause_id === clauseId)
    if (!target || review.finished_at) throw new ApiError(409, 'This clause cannot be changed.')
    target.decision = action === 'undo' ? null : { action, final_text, answer }
    write(all)
  },

  async finish(reviewId) {
    await wait(300)
    const [all, { review }] = find(reviewId)
    if (review.clauses.some((c) => c.status === 'needs_you' && !c.decision))
      throw new ApiError(409, 'Some clauses still need your decision.')
    review.finished_at = new Date().toISOString()
    write(all)
  },
}
