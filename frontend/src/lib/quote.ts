import { diffWords, type DiffPart } from './diff.ts'

export interface Range {
  start: number
  end: number
}

const SAME: Record<string, string> = {
  '"': '["“”„]',
  '“': '["“”„]',
  '”': '["“”„]',
  "'": "['‘’]",
  '‘': "['‘’]",
  '’': "['‘’]",
  '-': '[-‐‑–—]',
  '–': '[-‐‑–—]',
  '—': '[-‐‑–—]',
}

/** Where the quote sits in the text, ignoring differences in spacing, case, quote marks and dashes. */
export function findQuote(text: string, quote: string): Range | null {
  const wanted = quote.trim()
  if (!wanted) return null
  const exact = text.indexOf(wanted)
  if (exact >= 0) return { start: exact, end: exact + wanted.length }
  const pattern = wanted
    .split(/\s+/)
    .map((word) => Array.from(word, (c) => SAME[c] ?? c.replace(/[.*+?^${}()|[\]\\/]/, '\\$&')).join(''))
    .join('\\s+')
  const match = new RegExp(pattern, 'iu').exec(text)
  return match && { start: match.index, end: match.index + match[0].length }
}

const isSpace = (char: string) => /\s/.test(char)
const solid = (text: string) => text.replace(/\s/g, '').length

export interface Mark extends Range {
  index: number
}

export interface Piece {
  text: string
  /** Marks that cover this piece, and marks that end with it. */
  marks: number[]
  ends: number[]
}

/**
 * Splits each kept or removed part where a marked quote starts or ends.
 * Kept and removed parts hold the old text's letters in order, so counting
 * the letters finds the place even where the spacing changed.
 */
export function markParts(parts: DiffPart[], before: string, marks: Mark[]): Piece[][] {
  const spans = marks.map((m) => ({
    index: m.index,
    from: solid(before.slice(0, m.start)),
    to: solid(before.slice(0, m.end)),
  }))
  let count = 0
  return parts.map((part) => {
    if (part.kind === 'ins' || spans.length === 0) return [{ text: part.text, marks: [], ends: [] }]
    const pieces: Piece[] = []
    for (const char of part.text.split('')) {
      const space = isSpace(char)
      const covering = spans
        .filter((s) => (space ? s.from < count && count < s.to : s.from <= count && count < s.to))
        .map((s) => s.index)
      let piece = pieces.at(-1)
      if (!piece || piece.ends.length > 0 || piece.marks.join() !== covering.join()) {
        piece = { text: '', marks: covering, ends: [] }
        pieces.push(piece)
      }
      piece.text += char
      if (!space) {
        count++
        piece.ends = spans.filter((s) => s.to === count).map((s) => s.index)
      }
    }
    return pieces
  })
}

/**
 * Replaces a quote from the original clause in a later version of it.
 * If that version already changed the quoted words, their replacement is swapped out.
 */
export function replaceQuote(original: string, version: string, quote: string, words: string) {
  const range = findQuote(original, quote)
  if (!range) return null
  const from = solid(original.slice(0, range.start))
  const to = solid(original.slice(0, range.end))
  const parts = diffWords(original, version)
  let count = 0
  let at = 0
  let start = -1
  let end = -1
  parts.forEach((part, i) => {
    if (part.kind === 'ins') {
      at += part.text.length
      return
    }
    for (const char of part.text.split('')) {
      if (!isSpace(char)) {
        if (count === from) start = at
        count++
      }
      if (part.kind === 'same') at++
      if (!isSpace(char) && count === to) {
        const next = parts[i + 1]
        const replaced = part.kind === 'del' && next?.kind === 'ins'
        end = at + (replaced ? next.text.length : 0)
      }
    }
  })
  return {
    text: version.slice(0, start) + words + version.slice(end),
    start,
    end: start + words.length,
  }
}
