import { useEffect } from 'react'
import { usingMock } from '../api'
import { TabBar } from './TabBar'

const MENU = [
  ['#/', 'New review'],
  ['#/my-reviews', 'My reviews'],
  ['#/playbook', 'Playbook'],
  ['#/how-it-works', 'How it works'],
]

interface Props {
  title?: string
  /** The menu page that is open. */
  current?: string
  reviewId?: string | null
}

export function TopBar({ title, current, reviewId = null }: Props) {
  useEffect(() => {
    document.title = title ? `${title} - RedlineDesk` : 'RedlineDesk'
  }, [title])

  return (
    <header className="border-b border-line bg-sheet print:hidden">
      <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-x-8 px-4 wide:h-16 wide:px-6">
        <a href="#/" className="flex h-12 items-center rounded text-17 font-semibold">
          RedlineDesk
        </a>
        <nav aria-label="Main" className="order-last -mx-2 flex basis-full wide:order-none wide:mx-0 wide:basis-auto wide:gap-2">
          {MENU.map(([href, name]) => (
            <a
              key={href}
              href={href}
              aria-current={current === href ? 'page' : undefined}
              className={`flex h-11 items-center border-b-3 px-2 text-13 whitespace-nowrap -outline-offset-2 wide:h-16 wide:px-3 wide:text-15 ${
                current === href
                  ? 'border-action font-semibold'
                  : 'border-transparent text-ink-soft hover:border-line hover:text-ink'
              }`}
            >
              {name}
            </a>
          ))}
        </nav>
        {usingMock && (
          <span className="ml-auto rounded border border-line px-2 py-0.5 text-13 text-ink-soft">Sample data</span>
        )}
      </div>
      {reviewId && <TabBar activeId={reviewId} />}
    </header>
  )
}
