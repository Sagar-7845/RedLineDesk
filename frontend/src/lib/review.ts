import type { ClauseDraft } from './drafts.ts'
import type { ClauseResult, Facts, FactValue, Finding, Review, Step, Trap, TrapKind } from '../types'

export const PLACE_BLANK = '[JURISDICTION TO BE CHOSEN BY REVIEWER]'

export type Filter = 'suggested' | 'needs_you' | 'compliant' | 'unchecked' | 'hidden'

export const trapsOf = (clause: ClauseResult): Trap[] => clause.traps ?? []

export const TRAP_NAMES: Record<TrapKind, string> = {
  hidden_exception: 'Hidden exception',
  one_sided_control: 'One-sided control',
  weak_promise: 'Weak promise',
  silence_as_consent: 'Silence counts as consent',
  override: 'Overrides other clauses',
  blocked_right: 'Blocked right',
  narrowed_definition: 'Narrowed definition',
}

/** Every rule passed, yet the wording hides something. */
export const passesButHides = (clause: ClauseResult) =>
  trapsOf(clause).length > 0 &&
  clause.findings.length > 0 &&
  clause.findings.every((f) => f.verdict === 'pass')

export const isUnchecked = (clause: ClauseResult) =>
  clause.status === 'not_covered' || clause.uncovered_terms.length > 0

/** The playbook check asks for a change or an answer. */
export const needsAction = (clause: ClauseResult) =>
  clause.status === 'suggested' || clause.status === 'needs_you'

/** A person can decide on this clause: it needs action, or it hides something. */
export const isDecidable = (clause: ClauseResult) =>
  needsAction(clause) || trapsOf(clause).length > 0

export const matches = (clause: ClauseResult, filter: Filter | null) =>
  filter === null ||
  (filter === 'unchecked'
    ? isUnchecked(clause)
    : filter === 'hidden'
      ? trapsOf(clause).length > 0
      : clause.status === filter)

export const asksForPlace = (clause: ClauseResult) =>
  clause.proposed_text?.includes(PLACE_BLANK) ?? false

/** The proposed wording with the reviewer's place filled in. */
export function proposedWith(clause: ClauseResult, answer: string): string | null {
  const place = answer.trim()
  if (!clause.proposed_text || !place) return clause.proposed_text
  return clause.proposed_text.split(PLACE_BLANK).join(place)
}

/** The wording the contract shows now: the draft, the chosen text, or the original after a rejection. */
export function currentText(clause: ClauseResult, answer: string): string {
  if (clause.decision?.action === 'reject' || clause.decision?.action === 'escalate') return clause.original_text
  return clause.decision?.final_text ?? proposedWith(clause, answer) ?? clause.original_text
}

/** What a contract's tab says. */
export function tabStatus(review: Review): string {
  if (review.status === 'failed') return 'Failed'
  if (review.status === 'queued') return 'Waiting'
  if (review.status === 'running') return 'Running'
  if (review.finished_at) return 'Finished'
  return `${review.clauses.filter((c) => isDecidable(c) && !c.decision).length} pending`
}

/** Length of "3. Limitation of Liability." at the start of the clause, or 0. */
export function headingLength(text: string, heading: string): number {
  if (!heading.trim()) return 0
  const escaped = heading.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const start = new RegExp(
    `^\\s*(?:(?:section|clause|article)\\s+)?(?:\\d+(?:\\.\\d+)*[.:)]*\\s*)?${escaped}[.:]?(?=\\s|$)`,
    'i',
  )
  return text.match(start)?.[0].length ?? 0
}

export const readersDisagree = (finding: Finding) => {
  const { reader_a: a, reader_b: b } = finding
  if (!a && !b) return false
  return factNames(a, b).some((name) => !sameFact(a, b, name))
}

export const factNames = (a: Facts | null, b: Facts | null) => [
  ...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]),
]

export const sameFact = (a: Facts | null, b: Facts | null, name: string) =>
  (a?.[name] ?? null) === (b?.[name] ?? null)

const sentence = (id: string) => {
  const words = id.replace(/_/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export const ruleName = sentence

const FACT_NAMES: Record<string, string> = {
  termination_notice_days: 'Notice to terminate, in days',
  renewal_notice_days: 'Notice before renewal, in days',
  renewal_penalty_free: 'Can stop renewal without penalty',
  payment_days: 'Shortest payment period, in days',
  cap_months: 'Liability cap, in months of fees',
  data_owner: 'Who owns the data',
  indemnity: 'Who indemnifies',
  law_basis: 'Whose governing law',
}

const FACT_VALUES: Record<string, string> = {
  zycus_side: 'Zycus side',
  vendor: 'Vendor',
  split: 'Split between both',
  mutual: 'Both parties',
  customer_only: 'Customer only',
  vendor_only: 'Vendor only',
  unequal: 'Both, on unequal terms',
  neutral: 'Neutral place',
  vendor_home: "Vendor's home",
  other: 'Another place',
}

export const factName = (id: string) => FACT_NAMES[id] ?? sentence(id)

export function factValue(value: FactValue | undefined): string {
  if (value === null || value === undefined) return 'The clause does not say'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return FACT_VALUES[String(value)] ?? String(value)
}

export const CLAUSE_STATES = {
  to_review: 'To review',
  in_progress: 'In progress',
  decided: 'Decided',
  escalated: 'Escalated',
  no_action: 'No action needed',
}
export type ClauseState = keyof typeof CLAUSE_STATES

export function clauseState(clause: ClauseResult, draft: ClauseDraft | undefined): ClauseState {
  if (clause.decision) return clause.decision.action === 'escalate' ? 'escalated' : 'decided'
  if (!isDecidable(clause)) return 'no_action'
  return draft ? 'in_progress' : 'to_review'
}

/** The next clause without a decision after the given one, starting again from the top. */
export function nextOpenClause(clauses: ClauseResult[], afterId: string | null): ClauseResult | null {
  const from = clauses.findIndex((c) => c.clause_id === afterId) + 1
  return [...clauses.slice(from), ...clauses.slice(0, from)].find((c) => isDecidable(c) && !c.decision) ?? null
}

export interface Tally {
  accepted: ClauseResult[]
  edited: ClauseResult[]
  rejected: ClauseResult[]
  escalated: ClauseResult[]
  undecided: ClauseResult[]
}

export function tally(review: Review): Tally {
  const clauses = review.clauses.filter(isDecidable)
  const by = (action: string | undefined) => clauses.filter((c) => c.decision?.action === action)
  return {
    accepted: by('accept'),
    edited: by('edit'),
    rejected: by('reject'),
    escalated: by('escalate'),
    undecided: by(undefined),
  }
}

export const STEPS = [
  { key: 'split_clauses', label: 'Split clauses', job: 'Finds where each clause starts and ends' },
  { key: 'reader', label: 'Reader', job: 'Pulls out the facts and exact quotes' },
  { key: 'second_reader', label: 'Second reader', job: 'Does the same job on a different model' },
  { key: 'check_playbook', label: 'Check playbook', job: 'Compares the facts with each rule' },
  { key: 'meaning_reader', label: 'Meaning reader', job: 'Looks for wording that hides its real meaning' },
  { key: 'drafter', label: 'Drafter', job: 'Writes replacement wording' },
  { key: 'critic', label: 'Critic', job: 'Reads the new wording from scratch' },
  { key: 'recheck', label: 'Recheck', job: 'Checks the new wording against the rules' },
  { key: 'route', label: 'Route', job: 'Decides what needs a person' },
]

const stepKey = (name: string) => name.trim().toLowerCase().replace(/[\s-]+/g, '_')

/** All the steps in order, waiting until the server reports them. */
export function allSteps(reported: Step[]) {
  return STEPS.map(({ key, label, job }) => {
    const step = reported.findLast((s) => stepKey(s.name) === key)
    return {
      key,
      label,
      job,
      status: step?.status ?? 'waiting',
      duration_ms: step?.duration_ms ?? null,
      batch: step?.batch ?? null,
      batch_count: step?.batch_count ?? null,
    }
  })
}

export function formatDuration(ms: number): string {
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`
}

export const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`
