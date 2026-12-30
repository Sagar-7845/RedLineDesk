import { Fragment, memo, useMemo } from 'react'
import { diffWords, fitsAbove } from '../lib/diff'
import { markParts, type Mark, type Piece } from '../lib/quote'

interface Props {
  before: string
  after: string
  /** Quotes with a hidden meaning, as places in "before". */
  marks: Mark[]
  onOpenMark: (index: number) => void
}

export const Redline = memo(
  function Redline({ before, after, marks, onOpenMark }: Props) {
    const parts = useMemo(() => diffWords(before, after), [before, after])
    const pieces = useMemo(() => markParts(parts, before, marks), [parts, before, marks])

    const quoted = (piece: Piece, key: number) =>
      piece.marks.length > 0 ? (
        <span key={key} className="trap-quote" onClick={() => onOpenMark(piece.marks[0])}>
          {piece.text}
        </span>
      ) : (
        <Fragment key={key}>{piece.text}</Fragment>
      )
    const numbers = (list: Piece[]) =>
      list
        .flatMap((piece) => piece.ends)
        .map((index) => (
          <button
            key={`n${index}`}
            type="button"
            className="trap-number"
            aria-label={`Hidden meaning ${index + 1}. Open the explanation`}
            onClick={() => onOpenMark(index)}
          >
            {index + 1}
          </button>
        ))

    return parts.map((part, i) => {
      if (part.kind === 'same')
        return pieces[i].map((piece, j) => (
          <Fragment key={`${i}-${j}`}>
            {quoted(piece, j)}
            {numbers([piece])}
          </Fragment>
        ))
      if (fitsAbove(part, parts[i + 1]))
        return (
          <Fragment key={i}>
            <span className="pen">
              <ins>{parts[i + 1].text}</ins>
              <del>{pieces[i].map(quoted)}</del>
            </span>
            {numbers(pieces[i])}
          </Fragment>
        )
      // Already written above the words it replaces.
      if (part.kind === 'ins' && i > 0 && fitsAbove(parts[i - 1], part)) return null
      if (part.kind === 'del')
        return (
          <Fragment key={i}>
            <del>{pieces[i].map(quoted)}</del>
            {parts[i + 1]?.kind !== 'ins' && numbers(pieces[i])}
          </Fragment>
        )
      return (
        <Fragment key={i}>
          <ins>{part.text}</ins>
          {parts[i - 1]?.kind === 'del' && numbers(pieces[i - 1])}
        </Fragment>
      )
    })
  },
  (a, b) => a.before === b.before && a.after === b.after && a.marks === b.marks,
)
