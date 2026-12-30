import { useEffect } from 'react'
import { usingMock } from '../api'
import { TabBar } from './TabBar'

export function TopBar({ title, reviewId = null }: { title?: string; reviewId?: string | null }) {
  useEffect(() => {
    document.title = title ? `${title} - RedlineDesk` : 'RedlineDesk'
  }, [title])

  return (
    <header className="print:hidden">
      <div className="bg-sheet">
        <div className="mx-auto flex h-14 max-w-[1360px] items-center gap-3 px-4 wide:px-6">
          <span className="font-semibold">RedlineDesk</span>
          {title && (
            <span
              className="hidden min-w-0 flex-1 truncate border-l border-line pl-3 text-ink-soft wide:block"
              title={title}
            >
              {title}
            </span>
          )}
          {usingMock && (
            <span className="ml-auto shrink-0 rounded border border-line px-2 py-0.5 text-13 text-ink-soft">
              Sample data
            </span>
          )}
        </div>
      </div>
      <TabBar activeId={reviewId} />
    </header>
  )
}
