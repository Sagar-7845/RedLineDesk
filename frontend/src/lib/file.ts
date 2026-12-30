export const MAX_CHARS = 40_000
export const MAX_BYTES = 5 * 1024 * 1024

export const FILE_ERRORS = {
  type: 'Upload a .pdf, .docx or .txt file. Save yours in one of these formats first, or paste the text.',
  size: 'This file is over 5 MB. Upload a smaller one, or paste the text.',
  scan: 'This PDF is a scan, so it has no text we can read. Upload a text PDF or paste the text.',
  password: 'This file is password-protected. Remove the password and try again.',
  damaged: 'We could not open this file. It may be damaged. Try saving it again.',
  empty: 'This file has no text in it. Choose another file or paste the text.',
  long: 'This contract is over 40,000 characters. Upload a shorter one or paste the part you need.',
}

/** Problems the browser can see before the upload. The server checks the content itself. */
export function fileProblem(file: { name: string; size: number }): string | null {
  if (!/\.(pdf|docx|txt)$/i.test(file.name)) return FILE_ERRORS.type
  if (file.size > MAX_BYTES) return FILE_ERRORS.size
  if (file.size === 0) return FILE_ERRORS.empty
  return null
}

/** Counted the way Python counts, so both sides agree on the limit. */
export function countChars(text: string): number {
  let count = 0
  for (const _ of text) count++
  return count
}
