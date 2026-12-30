import { memo, useMemo } from 'react'
import { diffWords } from '../lib/diff'

export const Redline = memo(function Redline({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => diffWords(before, after), [before, after])
  return parts.map((part, i) =>
    part.kind === 'del' ? (
      <del key={i}>{part.text}</del>
    ) : part.kind === 'ins' ? (
      <ins key={i}>{part.text}</ins>
    ) : (
      part.text
    ),
  )
})
