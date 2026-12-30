// These names are shared with the backend. Do not rename them.

export type ReviewStatus = 'queued' | 'running' | 'done' | 'failed'
export type StepStatus = 'waiting' | 'running' | 'done' | 'failed'
export type ClauseStatus = 'suggested' | 'needs_you' | 'compliant' | 'not_covered'
export type Severity = 'negotiate' | 'escalate'
export type Verdict = 'pass' | 'deviation' | 'unclear'
export type DecisionAction = 'accept' | 'edit' | 'reject' | 'escalate'

export interface Step {
  name: string
  status: StepStatus
  duration_ms: number | null
  batch: number | null
  batch_count: number | null
}

export interface Check {
  name: string
  passed: boolean
  detail: string
}

export type FactValue = string | number | boolean | null
export type Facts = Record<string, FactValue>

export interface Finding {
  rule_id: string
  rule_text: string
  verdict: Verdict
  status: ClauseStatus
  severity: Severity
  reason: string
  quote: string
  checks: Check[]
  reader_a: Facts | null
  reader_b: Facts | null
}

export interface UncoveredTerm {
  quote: string
  why_it_matters: string
}

export type TrapKind =
  | 'hidden_exception'
  | 'one_sided_control'
  | 'weak_promise'
  | 'silence_as_consent'
  | 'override'
  | 'blocked_right'
  | 'narrowed_definition'

/** Wording that means something other than it seems to. */
export interface Trap {
  kind: TrapKind
  quote: string
  looks_like: string
  really_means: string
  harm: string
  example: string
  who_benefits: 'vendor' | 'customer' | 'unclear'
  safer_words: string | null
  rule_id: string | null
}

export interface Decision {
  action: DecisionAction
  final_text: string | null
  answer: string | null
}

export interface ClauseResult {
  clause_id: string
  heading: string
  original_text: string
  proposed_text: string | null
  status: ClauseStatus
  severity: Severity | null
  question: string | null
  findings: Finding[]
  uncovered_terms: UncoveredTerm[]
  /** A missing list means none were found. */
  traps?: Trap[]
  decision: Decision | null
}

export interface RuleNotFound {
  rule_id: string
  rule_text: string
}

export interface Review {
  id: string
  title: string
  status: ReviewStatus
  error: string | null
  cached: boolean
  steps: Step[]
  clauses: ClauseResult[]
  finished_at: string | null
  // In the pipeline output (docs/SPEC.md, "Output shape"). Shown when the API sends them.
  preamble?: string | null
  /** The submitted text. With it, the contract still shows after a reload while the review runs. */
  source_text?: string | null
  rules_not_found?: RuleNotFound[]
}

export interface PlaybookRule {
  id: string
  rule: string
  why: string
  severity: Severity
  needs_human_decision: boolean
}

export interface Sample {
  id: string
  title: string
  text: string
}

export interface NewReview {
  title: string
  text: string
  /** Skip the saved result and run the review again. */
  fresh?: boolean
}

/** What the decision endpoint is sent. "undo" clears the current decision. */
export interface DecisionRequest {
  action: DecisionAction | 'undo'
  final_text: string | null
  answer: string | null
}

export interface Api {
  extract(file: File): Promise<string>
  startReview(review: NewReview, idempotencyKey: string): Promise<string>
  getReview(id: string): Promise<Review>
  getSamples(): Promise<Sample[]>
  getPlaybook(): Promise<PlaybookRule[]>
  decide(reviewId: string, clauseId: string, decision: DecisionRequest): Promise<void>
  finish(reviewId: string): Promise<void>
}
