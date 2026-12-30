/** What the person has typed for one clause but not saved. A missing field means that form is closed. */
export interface ClauseDraft {
  answer?: string
  edit?: string
  escalate?: string
}
export type Drafts = Record<string, ClauseDraft>

const key = (reviewId: string) => `redlinedesk:drafts:${reviewId}`

export function loadDrafts(reviewId: string): Drafts {
  try {
    return JSON.parse(localStorage.getItem(key(reviewId)) ?? '{}')
  } catch {
    return {}
  }
}

/** Changes one clause's draft in storage and returns all of them. Null removes the draft. */
export function changeDraft(reviewId: string, clauseId: string, patch: ClauseDraft | null): Drafts {
  const { [clauseId]: old, ...rest } = loadDrafts(reviewId)
  // JSON leaves out undefined fields, so closing a form removes it.
  const next: ClauseDraft = patch ? JSON.parse(JSON.stringify({ ...old, ...patch })) : {}
  if (next.answer === '') delete next.answer
  const all = Object.keys(next).length > 0 ? { ...rest, [clauseId]: next } : rest
  try {
    if (Object.keys(all).length > 0) localStorage.setItem(key(reviewId), JSON.stringify(all))
    else localStorage.removeItem(key(reviewId))
  } catch {
    // Storage can be full or blocked. The draft still lives on the screen.
  }
  return all
}

export function clearDrafts(reviewId: string) {
  try {
    localStorage.removeItem(key(reviewId))
  } catch {
    // Nothing to clear when storage is blocked.
  }
}
