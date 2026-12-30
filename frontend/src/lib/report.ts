import { headingLength, isDecidable, isUnchecked, plural } from './review.ts'
import type { ClauseResult, Review } from '../types'

const SENTENCE_END = /(?<=[.!?;]["”’)]?)\s+(?=["“‘(]?\p{Lu})/u
const ABBREVIATION = /(?:^|\s)(?:Ltd|Inc|Pvt|Co|Corp|No|Nos|Art|Sec|vs|e\.g|i\.e|\d{1,3}|\p{L})\.$/u

export function sentences(text: string): string[] {
  const list: string[] = []
  for (const part of text.trim().split(new RegExp(SENTENCE_END, 'u'))) {
    const last = list.at(-1)
    if (last && ABBREVIATION.test(last)) list[list.length - 1] = `${last} ${part}`
    else if (part) list.push(part)
  }
  return list
}

export interface SentenceChange {
  before: string
  after: string
}

const plain = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Only the sentences that differ. An added sentence has an empty "before", a removed one an empty "after". */
export function changedSentences(before: string, after: string): SentenceChange[] {
  const a = sentences(before).map(plain)
  const b = sentences(after).map(plain)
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])

  const changes: SentenceChange[] = []
  let removed: string[] = []
  let added: string[] = []
  const flush = () => {
    if (removed.length || added.length) changes.push({ before: removed.join(' '), after: added.join(' ') })
    removed = []
    added = []
  }
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush()
      i++
      j++
    } else if (j >= b.length || (i < a.length && table[i + 1][j] >= table[i][j + 1])) removed.push(a[i++])
    else added.push(b[j++])
  }
  flush()
  return changes
}

/** The wording that stands after the review. Undecided and escalated clauses keep the original. */
export function finalText(clause: ClauseResult): string {
  const { decision } = clause
  if (decision?.action !== 'accept' && decision?.action !== 'edit') return clause.original_text
  return decision.final_text ?? clause.proposed_text ?? clause.original_text
}

export const isChanged = (clause: ClauseResult) => plain(finalText(clause)) !== plain(clause.original_text)

/** Clause text without its heading, when old and new share the same one. */
export function bodies(clause: ClauseResult) {
  const before = clause.original_text
  const after = finalText(clause)
  const cut = headingLength(before, clause.heading)
  const same = cut > 0 && after.slice(0, cut) === before.slice(0, cut)
  return { before: before.slice(same ? cut : 0).trim(), after: after.slice(same ? cut : 0).trim() }
}

export const clauseName = (clause: ClauseResult) => {
  const heading = plain(clause.heading)
  return heading && !/^paragraph \d+$/i.test(heading) ? `${clause.clause_id}. ${heading}` : `Clause ${clause.clause_id}`
}

export interface ReportGroups {
  changes: ClauseResult[]
  escalated: ClauseResult[]
  kept: ClauseResult[]
  undecided: ClauseResult[]
  unchecked: ClauseResult[]
}

export function reportGroups(review: Review): ReportGroups {
  const decided = review.clauses.filter((c) => c.decision && c.decision.action !== 'escalate')
  return {
    changes: decided.filter(isChanged),
    escalated: review.clauses.filter((c) => c.decision?.action === 'escalate'),
    kept: decided.filter((c) => !isChanged(c)),
    undecided: review.clauses.filter((c) => isDecidable(c) && !c.decision),
    unchecked: review.clauses.filter(isUnchecked),
  }
}

export function reportSentence({ changes, escalated, kept, undecided }: ReportGroups): string {
  const parts = [plural(changes.length, 'change to send', 'changes to send')]
  if (escalated.length) parts.push(`${escalated.length} escalated`)
  if (kept.length) parts.push(`${kept.length} kept as written`)
  if (undecided.length) parts.push(`${undecided.length} without a decision`)
  return `${parts.join(', ')}.`
}

/** The one-line reason a change was made, for the reviewer. */
export function changeReason(clause: ClauseResult): string {
  return (
    clause.findings.find((f) => f.verdict !== 'pass')?.reason ??
    clause.traps?.[0]?.harm ??
    clause.findings[0]?.reason ??
    'Changed by the reviewer.'
  )
}
