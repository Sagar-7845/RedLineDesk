import { bodies, changedSentences, clauseName, isChanged, type SentenceChange } from './report.ts'
import { trapsOf } from './review.ts'
import type { Review, TrapKind } from '../types'

// The reasons are written here, not taken from the notes, so nothing internal can reach the vendor.
const RULE_REASONS: Record<string, string> = {
  termination_notice: 'both sides have enough time to hand over if the agreement ends',
  auto_renewal: 'renewal is always a clear choice for both sides',
  payment_terms: 'invoices can go through our normal payment cycle',
  liability_cap: 'the limit on liability is balanced against the value of the agreement',
  indemnification: 'both parties carry the same responsibility',
  data_ownership: 'it is clear who owns the data',
  governing_law: 'any dispute is handled in a place both parties have agreed on',
}

const TRAP_REASONS: Record<TrapKind, string> = {
  hidden_exception: 'it is clear when the exception applies',
  one_sided_control: 'important decisions are made by both parties',
  weak_promise: 'it is clear what each party commits to',
  silence_as_consent: 'agreement is always given in writing',
  override: 'the terms we agree here are the ones that apply',
  blocked_right: 'both parties can use their rights when they need to',
  narrowed_definition: 'the words mean the same to both parties',
}

const DEFAULT_REASON = 'the clause is clear to both parties'

export interface VendorChange {
  name: string
  sentences: SentenceChange[]
  reason: string
}

/** Accepted and edited clauses whose wording really changes. Everything else stays internal. */
export function vendorChanges(review: Review): VendorChange[] {
  return review.clauses.filter(isChanged).map((clause) => {
    const { before, after } = bodies(clause)
    const reasons = [
      ...clause.findings.filter((f) => f.verdict !== 'pass').map((f) => RULE_REASONS[f.rule_id]),
      ...trapsOf(clause).map((t) => TRAP_REASONS[t.kind]),
    ].filter(Boolean)
    return {
      name: clauseName(clause).replace(/^(\d+)\. /, 'Clause $1, '),
      sentences: changedSentences(before, after),
      reason: `So that ${reasons[0] ?? DEFAULT_REASON}.`,
    }
  })
}

const lines = ({ before, after }: SentenceChange) =>
  !before ? `Please add: ${after}` : !after ? `Please remove: ${before}` : `Now: ${before}\nChange to: ${after}`

export function vendorReply(changes: VendorChange[]): string {
  return [
    'Hello,',
    `Thank you for sending the agreement. We would like to ask for ${
      changes.length === 1 ? 'one change' : `${changes.length} changes`
    }.`,
    ...changes.map((c, i) => `${i + 1}. ${c.name}\n${c.sentences.map(lines).join('\n')}\nWhy: ${c.reason}`),
    'Please tell us if this works for you, or if you would like to talk it through.',
    'Kind regards,',
  ].join('\n\n')
}
