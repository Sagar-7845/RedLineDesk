export interface DiffPart {
  kind: 'same' | 'del' | 'ins'
  text: string
}

const PEN_LIMIT = 24

/** True when a replacement is short enough to write above the old words. */
export const fitsAbove = (removed: DiffPart, added: DiffPart | undefined) =>
  removed.kind === 'del' &&
  added?.kind === 'ins' &&
  [removed, added].every(({ text }) => text.length <= PEN_LIMIT && !text.includes('\n'))

interface Token {
  word: string
  space: string
}

const TOKEN = /([\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*|[^\s\p{L}\p{N}])(\s*)/gu
const LARGEST_TABLE = 25_000_000

const tokenize = (text: string): Token[] =>
  Array.from(text.matchAll(TOKEN), (m) => ({ word: m[1], space: m[2] }))

const join = (tokens: Token[]) => tokens.map((t) => t.word + t.space).join('')

/**
 * Word-by-word difference (longest common subsequence).
 * Spacing changes alone are not marked. Joining "same" and "ins" gives the new text.
 */
export function diffWords(before: string, after: string): DiffPart[] {
  const parts: DiffPart[] = []
  const push = (kind: DiffPart['kind'], text: string) => {
    if (!text) return
    const last = parts.at(-1)
    if (last?.kind === kind) last.text += text
    else parts.push({ kind, text })
  }

  push('same', after.match(/^\s*/)![0])
  const a = tokenize(before)
  const b = tokenize(after)

  let start = 0
  while (start < a.length && start < b.length && a[start].word === b[start].word) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a[endA - 1].word === b[endB - 1].word) {
    endA--
    endB--
  }

  push('same', join(b.slice(0, start)))

  let lead = start > 0 && a[start - 1].space !== ''
  let removed: Token[] = []
  let added: Token[] = []
  const flush = () => {
    if (removed.length) {
      // The space after a mark stays outside it, so the line does not run past the word.
      // A pure deletion carries one lost space with it: "this gone." to "this.",
      // or "Vendor, who may" to "Vendor may".
      const touching = lead && !/\s$/.test(parts.at(-1)?.text ?? ' ')
      const text = join(removed)
      push('del', (touching ? ' ' : '') + (touching || added.length ? text.trimEnd() : text))
    }
    if (added.length) {
      const text = join(added)
      const word = text.trimEnd()
      push('ins', word)
      push('same', text.slice(word.length))
    }
    removed = []
    added = []
  }

  const midA = a.slice(start, endA)
  const midB = b.slice(start, endB)
  const width = midB.length + 1
  if (midA.length * midB.length > LARGEST_TABLE) {
    removed = midA
    added = midB
  } else {
    const table = new Uint32Array((midA.length + 1) * width)
    for (let i = midA.length - 1; i >= 0; i--) {
      for (let j = midB.length - 1; j >= 0; j--) {
        table[i * width + j] =
          midA[i].word === midB[j].word
            ? table[(i + 1) * width + j + 1] + 1
            : Math.max(table[(i + 1) * width + j], table[i * width + j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < midA.length || j < midB.length) {
      if (i < midA.length && j < midB.length && midA[i].word === midB[j].word) {
        flush()
        push('same', midB[j].word + midB[j].space)
        lead = midA[i].space !== ''
        i++
        j++
      } else if (
        j >= midB.length ||
        (i < midA.length && table[(i + 1) * width + j] >= table[i * width + j + 1])
      ) {
        removed.push(midA[i++])
      } else {
        added.push(midB[j++])
      }
    }
  }
  flush()
  push('same', join(b.slice(endB)))
  return parts
}
