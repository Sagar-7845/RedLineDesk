import { diffWords } from './diff.ts'
import { bodies, changedSentences, isChanged, sentences, type ReportGroups } from './report.ts'
import { isUnchecked, plural, readersDisagree, ruleName, trapsOf } from './review.ts'
import type { ClauseResult, Facts, Finding, Review, Trap, TrapKind } from '../types'

// Everyday words for the report. Everything here is chosen in code from the review results and the
// decisions. Where the results do not say something, the report says so and never fills the gap.

const LEGAL_WORDS: [RegExp, string][] = [
  [/terminat(?:e|ion) for convenience/i, 'ending the contract without giving a reason'],
  [/indemni\w+/i, "a promise to pay for the other side's losses"],
  [/liabilit(?:y|ies)|liable/i, 'having to pay if something goes wrong'],
  [/governing law/i, 'whose law applies'],
  [/jurisdiction/i, 'the place whose law and courts apply'],
  [/consequential damages/i, 'follow-on losses, such as lost profit'],
  [/derivative works/i, 'new things made from the original'],
  [/integration clause/i, 'a line saying only this document counts'],
  [/unilateral(?:ly)?/i, 'by one side alone'],
  [/sole discretion/i, 'its own choice, without asking'],
  [/notwithstanding/i, 'despite'],
  [/supersedes?/i, 'replaces'],
  [/prevails?/i, 'comes first'],
  [/obligations?/i, 'something a side must do'],
  [/remed(?:y|ies)/i, 'what you can do if the other side breaks the contract'],
  [/waives?/i, 'give up'],
  [/deemed/i, 'treated as'],
  [/breach/i, 'breaking the contract'],
]
const ANY_LEGAL_WORD = new RegExp(`\\b(?:${LEGAL_WORDS.map(([word]) => word.source).join('|')})\\b`, 'gi')
const entryFor = (word: string) => LEGAL_WORDS.find(([pattern]) => pattern.test(word))!

/** The legal words in a text, each with a short meaning, for showing beside a quote or a heading. */
export function legalWords(text: string): { word: string; meaning: string }[] {
  const found = new Map<string, string>()
  for (const [word] of text.matchAll(ANY_LEGAL_WORD)) {
    const meaning = entryFor(word)[1]
    if (![...found.values()].includes(meaning)) found.set(word.toLowerCase(), meaning)
  }
  return [...found].map(([word, meaning]) => ({ word, meaning }))
}

/** Notes from the review in plainer words. A legal word gets its meaning beside it the first time. */
export function everyday(text: string): string {
  const seen = new Set<string>()
  const plain = text
    .trim()
    .replace(/\bplaybook check/gi, 'check against our rules')
    .replace(/\b(?:the |our )?playbook\b/gi, 'our rules')
    .replace(/\bdeviations?\b/gi, 'difference from our rules')
    .replace(/\bverdicts?\b/gi, 'result')
    .replace(ANY_LEGAL_WORD, (word) => {
      const meaning = entryFor(word)[1]
      if (seen.has(meaning)) return word
      seen.add(meaning)
      return `${word} (${meaning})`
    })
  // The harm of a trap can start in the middle of a sentence: "could delay the exit".
  const full = /^(?:could|can|may|might|would|will)\b/.test(plain) ? `This ${plain}` : plain
  return full && full.charAt(0).toUpperCase() + full.slice(1) + (/[.!?]["”’)]?$/.test(full) ? '' : '.')
}

const shorten = (text: string, max = 220) =>
  text.length <= max ? text : `${text.slice(0, text.lastIndexOf(' ', max)).replace(/[\s,;:]+$/, '')} …`
const quote = (text: string) => `“${shorten(text.trim())}”`

const days = (n: unknown) => (n === 1 ? '1 day' : `${n} days`)
const months = (n: unknown) => (n === 1 ? '1 month' : `${n} months`)

/** What each fact means in one sentence. The value is null when the clause does not say. */
const FACT_SAYS: Record<string, (value: never) => string | undefined> = {
  termination_notice_days: (n: number | null) =>
    n === null
      ? 'It does not say how many days of warning are needed to end the contract early.'
      : `The contract can be ended early, without a reason, with ${days(n)} of warning.`,
  renewal_notice_days: (n: number | null) =>
    n === null
      ? 'It does not say how early you must speak up to stop the contract from renewing.'
      : `To stop the contract from renewing by itself, you must say so ${days(n)} before it ends.`,
  renewal_penalty_free: (free: boolean | null) =>
    free === null
      ? 'It does not say whether stopping the renewal costs anything.'
      : free
        ? 'Stopping the renewal costs nothing extra.'
        : 'Stopping the renewal costs extra.',
  payment_days: (n: number | null) =>
    n === null ? 'It does not say how many days you have to pay a bill.' : `You must pay bills within ${days(n)}. If there are several deadlines, this is the shortest.`,
  cap_months: (n: number | null) =>
    n === null
      ? 'It does not set a limit, counted in months of fees, on what is paid if something goes wrong.'
      : `If something goes wrong, the most that has to be paid is ${months(n)} of fees.`,
  data_owner: (who: string | null) =>
    who === null
      ? 'It does not say who owns the data.'
      : { zycus_side: 'Zycus or its customer owns all the data.', vendor: 'The vendor owns the data.', split: 'The vendor owns part of the data.' }[who],
  indemnity: (who: string | null) =>
    who === null
      ? "It does not say who pays for the other side's losses."
      : {
          mutual: "Both sides promise to pay for the other side's losses on the same terms.",
          customer_only: "Only Zycus promises to pay for the other side's losses.",
          vendor_only: "Only the vendor promises to pay for the other side's losses.",
          unequal: "Both sides promise to pay for the other side's losses, but not on equal terms.",
        }[who],
  law_basis: (whose: string | null) =>
    whose === null
      ? 'It does not say whose law applies.'
      : {
          neutral: "The law of a neutral place applies.",
          zycus_side: "The law of Zycus's place applies.",
          vendor_home: "The law of the vendor's home applies.",
          other: 'It names a place whose law applies, but not whose side that place is on.',
        }[whose],
}

function factsSay(facts: Facts | null): string | null {
  const parts = Object.entries(facts ?? {}).map(([name, value]) => FACT_SAYS[name]?.(value as never))
  return parts.length > 0 && parts.every(Boolean) ? parts.join(' ') : null
}

function findingSays(finding: Finding): string {
  const [a, b] = [factsSay(finding.reader_a), factsSay(finding.reader_b)]
  if (readersDisagree(finding))
    return a && b && a !== b
      ? `Our two automatic readings do not agree. One says: ${a} The other says: ${b}`
      : 'Our two automatic readings of this clause do not agree.'
  return a ?? everyday(finding.reason)
}

const WHY: Record<string, string> = {
  termination_notice: 'If the contract ends suddenly, you have little time to move your work elsewhere.',
  auto_renewal: 'If you miss the date, you can be tied in for another term, or pay to leave.',
  payment_terms: "You must pay sooner than Zycus's rules allow, which puts pressure on cash.",
  liability_cap: "This limit is not the one in Zycus's rules. If a loss is bigger than the limit, the rest is not paid back.",
  data_ownership: 'The vendor could keep or reuse information that should belong to you.',
  indemnification: 'If an outsider makes a claim, one side carries more of the cost than the other.',
  governing_law: 'If there is a dispute, settling it away from home can cost you more.',
}

function findingMatters(finding: Finding, hides: boolean): string {
  if (readersDisagree(finding)) return 'A person must read this clause, because the meaning is not certain.'
  if (finding.verdict === 'pass') 
    return hides
      ? "The basic terms fit Zycus's rules, but other words in this clause can work against you."
      : "This fits Zycus's rules."
  if (finding.verdict === 'unclear') return 'This is not clear, so each side could read it differently.'
  return WHY[finding.rule_id] ?? `This does not match one of Zycus's rules: ${everyday(finding.rule_text)}`
}

const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu))
function likeness(a: string, b: string): number {
  const [x, y] = [wordsOf(a), wordsOf(b)]
  return (2 * [...x].filter((word) => y.has(word)).length) / (x.size + y.size || 1)
}

/** Swapped numbers in a few words. Null when anything else in the sentence changed too. */
function numberSwaps(before: string, after: string): string[] | null {
  const parts = diffWords(before, after)
  const swaps: string[] = []
  for (let i = 0; i < parts.length; i++) {
    if (parts[i].kind === 'same') continue
    const [old, now] = [parts[i], parts[i + 1]]
    const unit = parts[i + 2]?.text.match(/^\s*(days|months|years)\b/i)?.[1]
    const isNumber = (text = '') => /^(?:net )?\d+$/i.test(text.trim())
    if (!unit || old.kind !== 'del' || now?.kind !== 'ins' || !isNumber(old.text) || !isNumber(now.text)) return null
    swaps.push(`We changed ${old.text.trim()} ${unit} to ${now.text.trim().replace(/^net /i, '')} ${unit}.`)
    i++
  }
  return swaps
}

/** The new sentence, cut around its first change when it is long. */
function newSentence(before: string, after: string): string {
  const parts = diffWords(before, after).filter((p) => p.kind !== 'del')
  const at = parts.slice(0, parts.findIndex((p) => p.kind === 'ins')).reduce((n, p) => n + p.text.length, 0)
  if (after.length <= 220 || at < 120) return quote(after)
  const start = after.indexOf(' ', at - 80) + 1
  return `“… ${shorten(after.slice(start))}”`
}

/** What really changed: a swapped number in a few words, anything else as the new sentence. */
function changesMade(clause: ClauseResult): string[] {
  const { before, after } = bodies(clause)
  return changedSentences(before, after).flatMap((row) => {
    const old = sentences(row.before)
    const lines = sentences(row.after).flatMap((sentence) => {
      const best = old.reduce((a, b) => (likeness(b, sentence) > likeness(a, sentence) ? b : a), '')
      if (likeness(best, sentence) < 0.5) return [`We added: ${quote(sentence)}`]
      old.splice(old.indexOf(best), 1)
      return numberSwaps(best, sentence) ?? [`It now says: ${newSentence(best, sentence)}`]
    })
    return [...lines, ...old.map((sentence) => `We took out: ${quote(sentence)}`)]
  })
}

function wordHelp(text: string): string[] {
  const words = legalWords(text)
  return words.length ? [`In plain words: ${words.map((w) => `“${w.word}” means ${w.meaning}`).join('; ')}.`] : []
}

const againstUs = (trap: Trap) => trap.who_benefits !== 'customer'

export interface PlainClause {
  says: string[]
  matters: string[]
  changed: string[]
  next: string[]
}

export function plainClause(clause: ClauseResult): PlainClause {
  const says = clause.findings.map(findingSays)
  const hides = trapsOf(clause).some(againstUs)
  const matters = clause.findings.map((f) => findingMatters(f, hides))
  const quoted: string[] = []

  for (const trap of trapsOf(clause)) {
    says.push(`${quote(trap.quote)}. This really means: ${everyday(trap.really_means)}`)
    matters.push(everyday(trap.harm))
    quoted.push(trap.quote)
  }
  for (const term of clause.uncovered_terms) {
    // The same words can be both a hidden meaning and an unchecked term. Say them once.
    if (quoted.some((q) => q.includes(term.quote) || term.quote.includes(q))) continue
    says.push(quote(term.quote))
    matters.push(`${everyday(term.why_it_matters)} None of Zycus's rules covers this part.`)
    quoted.push(term.quote)
  }
  if (says.length === 0) {
    const { before } = bodies(clause)
    const first = sentences(before)[0] ?? before
    says.push(quote(first))
    matters.push("None of Zycus's rules covers this clause, so we cannot say if it is good or bad for you.")
    quoted.push(first)
  }
  says.push(...wordHelp(quoted.map((q) => shorten(q)).join(' ')))

  const { decision } = clause
  const made = isChanged(clause) ? changesMade(clause) : []
  const changed = made.length
    ? [...made, ...wordHelp(made.join(' '))]
    : decision?.action === 'escalate'
      ? ['Nothing yet. The question was passed to someone else.']
      : decision?.action === 'reject' && clause.proposed_text
        ? ['Nothing. The suggested change was turned down.']
        : decision
          ? ['Nothing. The wording was accepted as it is.']
          : needsDecision(clause)
            ? ['Nothing yet. Nobody has decided, so the original wording stays.']
            : ['Nothing.']

  const next: string[] = []
  if (isChanged(clause)) next.push('Send this change to the vendor and get a written yes before you sign.')
  else if (decision?.action === 'escalate') next.push('Get the answer before you sign.')
  else if (decision) next.push('Nothing to send. Make sure you can live with this wording.')
  else if (needsDecision(clause)) next.push('Decide if you can live with this wording. If you are not sure, ask someone who knows contracts.')
  if (isUnchecked(clause)) next.push('Read this clause yourself. Our rules do not cover all of it.')
  return { says: [...new Set(says)], matters: [...new Set(matters)], changed: [...new Set(changed)], next: next.length ? next : ['Nothing.'] }
}

const needsDecision = (clause: ClauseResult) =>
  !clause.decision && (clause.status === 'suggested' || clause.status === 'needs_you' || trapsOf(clause).length > 0)

/** The most serious first. */
const TRAP_RISKS: Record<TrapKind, string> = {
  override: 'other terms can override what is agreed here',
  one_sided_control: 'the vendor alone decides on something important',
  silence_as_consent: 'staying silent counts as saying yes',
  blocked_right: 'one of your rights is hard to use',
  hidden_exception: 'an exception takes back part of a promise',
  narrowed_definition: 'a word covers less than you would expect',
  weak_promise: 'a promise is too weak to rely on',
}

function findingRisk(finding: Finding, clause: ClauseResult): string | null {
  const facts = finding.reader_a ?? {}
  if (readersDisagree(finding)) return `clause ${clause.clause_id} can be read in two ways`
  if (finding.verdict === 'pass') return null
  if ('termination_notice_days' in facts && facts.termination_notice_days !== null)
    return `the contract can end with ${days(facts.termination_notice_days)} of warning`
  if (facts.renewal_penalty_free === false) return 'stopping the renewal costs extra'
  if ('renewal_notice_days' in facts && facts.renewal_notice_days !== null)
    return `it renews unless you object ${days(facts.renewal_notice_days)} before it ends`
  if ('payment_days' in facts && facts.payment_days !== null) return `bills are due in ${days(facts.payment_days)}`
  if ('cap_months' in facts && facts.cap_months !== null)
    return `payment for a loss stops at ${months(facts.cap_months)} of fees`
  if (facts.data_owner === 'vendor') return 'the vendor owns the data'
  if (facts.data_owner === 'split') return 'the vendor owns part of the data'
  if (facts.indemnity === 'customer_only') return "only Zycus pays for the other side's losses"
  if (facts.indemnity === 'vendor_only' || facts.indemnity === 'unequal')
    return "the promise to pay for each other's losses is not equal"
  if (facts.law_basis === 'vendor_home') return "disputes follow the vendor's home law"
  if (facts.termination_notice_days === null) return 'it does not say how much warning is needed to end it'
  if (facts.renewal_notice_days === null) return 'it does not say how to stop the renewal in time'
  if (facts.payment_days === null) return 'it does not say when bills are due'
  if (facts.data_owner === null) return 'it does not say who owns the data'
  return finding.verdict === 'unclear'
    ? `clause ${clause.clause_id} is not clear`
    : `clause ${clause.clause_id} does not match Zycus's rules`
}

/** The most serious first: rules that need a senior decision, then hidden meanings, then the rest. */
function mainRisks(review: Review): string[] {
  const risks: [number, string][] = []
  for (const clause of review.clauses) {
    for (const finding of clause.findings) {
      const risk = findingRisk(finding, clause)
      if (risk) risks.push([finding.severity === 'escalate' ? 0 : 2, risk])
    }
  }
  Object.entries(TRAP_RISKS).forEach(([kind, risk], i) => {
    const where = review.clauses.filter((c) => trapsOf(c).some((t) => t.kind === kind && againstUs(t)))
    if (where.length) risks.push([1 + i / 10, `${risk} (${clausesNamed(where)})`])
  })
  return [...new Set(risks.sort((a, b) => a[0] - b[0]).map(([, risk]) => risk))].slice(0, 3)
}

const TOPICS: Record<string, string> = {
  liability_cap: 'how much is paid if something goes wrong',
  termination_notice: 'how to end the contract early',
  auto_renewal: 'automatic renewal',
  data_ownership: 'who owns the data',
  indemnification: "who pays for the other side's losses",
  payment_terms: 'when bills are due',
  governing_law: 'whose law applies',
}

const listed = (items: string[]) =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`
const missingTopics = (review: Review) =>
  (review.rules_not_found ?? []).map((r) => TOPICS[r.rule_id] ?? ruleName(r.rule_id).toLowerCase())
const clausesNamed = (clauses: ClauseResult[]) =>
  `${clauses.length === 1 ? 'clause' : 'clauses'} ${listed(clauses.map((c) => c.clause_id))}`

/** The kind of contract and its two sides, but only when the opening lines plainly say so. */
function whatItIs(review: Review): string {
  const opening = review.preamble ?? ''
  const kind = opening.split('\n')[0].trim()
  const sides = opening.match(/\bbetween\s+(.{2,100}?)\s*\(["“]Vendor["”]\)\s*,?\s*and\s+(.{2,100}?)\s*\(["“]Customer["”]\)/is)
  const named = /^[\p{L} ,&/-]{3,60}(?:agreement|contract)$/iu.test(kind)
  if (!named) return `This report is about “${review.title}”.`
  const article = /^[aeiou]/i.test(kind) ? 'an' : 'a'
  const between = sides ? ` between ${sides[1]} (the vendor) and ${sides[2]} (the customer)` : ''
  return `This is ${article} ${kind.toLowerCase()}${between}.`
}

/** At most four sentences: what it is, whether it can be signed, the main risks, and what was not checked. */
export function inShort(review: Review, groups: ReportGroups): string[] {
  const { changes, escalated, undecided } = groups
  const open: string[] = []
  if (changes.length) open.push(`${plural(changes.length, 'change needs', 'changes need')} the vendor's yes`)
  if (escalated.length) open.push(`${plural(escalated.length, 'clause waits', 'clauses wait')} for someone's answer`)
  if (undecided.length) open.push(`${plural(undecided.length, 'clause has', 'clauses have')} no decision`)

  const missing = missingTopics(review)
  const unchecked = review.clauses.filter(isUnchecked)
  const gaps: string[] = []
  if (missing.length) gaps.push(`we found nothing about ${listed(missing)}`)
  if (unchecked.length) gaps.push(`our rules do not cover parts of ${clausesNamed(unchecked)}`)

  const risks = mainRisks(review)
  const lines = [
    whatItIs(review),
    open.length
      ? `It is not ready to sign: ${listed(open)}.`
      : gaps.length
        ? 'It is not ready to sign until someone has read the parts we could not check.'
        : 'We found nothing that is still open, so it can go to the person who signs.',
    risks.length
      ? `Main ${risks.length === 1 ? 'risk' : 'risks'} in the vendor's wording: ${risks.join('; ')}.`
      : "We found no wording that goes against Zycus's rules.",
  ]
  if (gaps.length) lines.push(`Be careful: ${gaps.join(', and ')}.`)
  return lines
}

export function nextSteps(review: Review, groups: ReportGroups): string[] {
  const { changes, escalated, undecided } = groups
  const missing = missingTopics(review)
  const unchecked = review.clauses.filter(isUnchecked)
  const steps: string[] = []
  if (undecided.length) steps.push(`Decide what to do about ${clausesNamed(undecided)}.`)
  if (escalated.length) steps.push(`Get an answer on ${clausesNamed(escalated)} from the person it was passed to.`)
  if (changes.length)
    steps.push(
      `Send the ${changes.length === 1 ? 'change' : 'changes'} in ${clausesNamed(changes)} to the vendor. The message is ready under “Reply to vendor”.`,
    )
  if (unchecked.length) steps.push(`Read ${clausesNamed(unchecked)} yourself. Our rules do not cover all of it.`)
  if (missing.length) steps.push(`Ask someone who knows contracts if it is fine that we found nothing about ${listed(missing)}.`)
  steps.push(
    steps.length
      ? 'Sign only when all of this is settled and the final text matches what was agreed.'
      : 'Give the final contract to the person who signs for Zycus.',
  )
  return steps
}

export const NOT_LEGAL_ADVICE = 'This is an automatic summary to help you read the contract. It is not legal advice.'
