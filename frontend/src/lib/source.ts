// The submitted text, so the contract shows at once and "Run again" can resend it.
// It is kept in memory only. The browser stores nothing but review ids, titles and drafts.
export interface Source {
  title: string
  text: string
}

const sources = new Map<string, Source>()

export const saveSource = (id: string, source: Source) => void sources.set(id, source)
export const loadSource = (id: string): Source | null => sources.get(id) ?? null

export function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
