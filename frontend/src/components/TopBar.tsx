import { useEffect } from 'react'
import { usingMock } from '../api'
import { openStart } from '../App'

export function TopBar({ title }: { title?: string }) {
  useEffect(() => {
    document.title = title ? `${title} - RedlineDesk` : 'RedlineDesk'
  }, [title])

  return (
    <header className="border-b border-line bg-sheet">
      <div className="mx-auto flex h-14 max-w-[1360px] items-center gap-3 px-4 wide:px-6">
        <span className="font-semibold">RedlineDesk</span>
        {title && (
          <span className="min-w-0 flex-1 truncate border-l border-line pl-3 text-ink-soft" title={title}>
            {title}
          </span>
        )}
        {usingMock && (
          <span className="ml-auto shrink-0 rounded border border-line px-2 py-0.5 text-13 text-ink-soft">
            Sample data
          </span>
        )}
        {title && (
          <button type="button" className="link shrink-0 py-2" onClick={openStart}>
            New review
          </button>
        )}
      </div>
    </header>
  )
}
