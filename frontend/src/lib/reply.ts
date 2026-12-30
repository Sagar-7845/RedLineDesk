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
  before: string
  after: string
  reason: string
}

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Accepted and edited clauses whose wording really changes. Everything else stays internal. */
export function vendorChanges(review: Review): VendorChange[] {
  return review.clauses.flatMap((clause) => {
    const { decision } = clause
    if (decision?.action !== 'accept' && decision?.action !== 'edit') return []
    const before = tidy(clause.original_text)
    const after = tidy(decision.final_text ?? clause.proposed_text ?? '')
    if (!after || after === before) return []
    const reasons = [
      ...clause.findings.filter((f) => f.verdict !== 'pass').map((f) => RULE_REASONS[f.rule_id]),
      ...trapsOf(clause).map((t) => TRAP_REASONS[t.kind]),
    ].filter(Boolean)
    // One line: two reasons at most.
    const why = [...new Set(reasons)].slice(0, 2).join(', and ') || DEFAULT_REASON
    const heading = tidy(clause.heading)
    const name = heading && !/^paragraph \d+$/i.test(heading) ? `Clause ${clause.clause_id}, ${heading}` : `Clause ${clause.clause_id}`
    return [{ name, before, after, reason: `We ask for this so that ${why}.` }]
  })
}

export function vendorReply(changes: VendorChange[]): string {
  const items = changes.map(
    (c, i) =>
      `${i + 1}. ${c.name}\n\nCurrent wording:\n${c.before}\n\nProposed wording:\n${c.after}\n\nReason: ${c.reason}`,
  )
  return [
    'Hello,',
    `Thank you for sending the agreement. We have read it and would like to propose ${
      changes.length === 1 ? 'one change' : `${changes.length} changes`
    }.`,
    ...items,
    'Please let us know if this works for you, or if you would like to talk it through.',
    'Kind regards,',
  ].join('\n\n')
}
