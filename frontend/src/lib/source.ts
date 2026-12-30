// The API does not return the submitted text, so this tab keeps it.
// It lets the contract show at once after a reload, and "Run again" resend the exact text.
export interface Source {
  title: string
  text: string
}

const key = (id: string) => `redlinedesk:source:${id}`

export function saveSource(id: string, source: Source) {
  try {
    sessionStorage.setItem(key(id), JSON.stringify(source))
  } catch {
    // Storage can be full or blocked. The review still works without it.
  }
}

export function loadSource(id: string): Source | null {
  try {
    return JSON.parse(sessionStorage.getItem(key(id)) ?? 'null')
  } catch {
    return null
  }
}

export function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
