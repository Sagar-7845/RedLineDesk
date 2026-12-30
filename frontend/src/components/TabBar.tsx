import { useEffect, useSyncExternalStore } from 'react'
import { api } from '../api'
import { openReview, openStart } from '../App'
import { ApiError } from '../lib/errors'
import { tabStatus } from '../lib/review'
import { savesDone } from '../lib/saving'
import { closeTab, getStatuses, getTabs, setTabStatus, subscribe, type Tab } from '../lib/tabs'

const MOST_SHOWN = 4

/** One slim row of open contracts. The open one and the newest show, the rest are under My reviews. */
export function TabBar({ activeId }: { activeId: string }) {
  const { open } = useSyncExternalStore(subscribe, getTabs)
  const statuses = useSyncExternalStore(subscribe, getStatuses)
  const newest = open.filter((t) => t.id !== activeId).slice(1 - MOST_SHOWN)
  const shown = open.filter((t) => t.id === activeId || newest.includes(t))
  const phone = new Set([activeId, newest.at(-1)?.id])

  function close(tab: Tab) {
    const index = open.findIndex((t) => t.id === tab.id)
    const neighbour = open[index + 1] ?? open[index - 1]
    closeTab(tab.id)
    if (tab.id !== activeId) return
    if (neighbour) openReview(neighbour.id)
    else openStart()
  }

  if (open.length === 0) return null
  return (
    <nav aria-label="Open contracts" className="border-t border-line bg-desk">
      <div className="mx-auto flex max-w-[1360px] px-4 wide:px-6">
        {shown.map((tab) => {
          const active = tab.id === activeId
          return (
            <div
              key={tab.id}
              className={`min-w-0 flex-1 items-center border-r border-line first:border-l wide:max-w-72 wide:flex ${
                active ? 'bg-sheet' : ''
              } ${phone.has(tab.id) ? 'flex' : 'hidden'}`}
            >
              {!active && <StatusCheck id={tab.id} />}
              <a
                href={`#/reviews/${tab.id}`}
                aria-current={active ? 'page' : undefined}
                title={tab.title}
                className="flex h-9 min-w-0 flex-1 items-center gap-2 pl-3 text-13 -outline-offset-2 hover:underline"
              >
                <span className={`min-w-0 truncate ${active ? 'font-semibold' : ''}`}>{tab.title}</span>
                <span className="ml-auto shrink-0 text-ink-soft">{statuses[tab.id] ?? 'Loading'}</span>
              </a>
              <button
                type="button"
                aria-label={`Close ${tab.title}`}
                className="flex size-9 shrink-0 items-center justify-center text-ink-soft -outline-offset-2 hover:text-ink"
                onClick={() => close(tab)}
              >
                <svg viewBox="0 0 16 16" className="size-2.5" aria-hidden="true">
                  <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" />
                </svg>
              </button>
            </div>
          )
        })}
      </div>
    </nav>
  )
}

/** Keeps the status of a contract in the background up to date. The open one reports its own. */
export function StatusCheck({ id }: { id: string }) {
  useEffect(() => {
    let stopped = false
    let timer: number | undefined
    async function check() {
      let wait = 3000
      try {
        await savesDone(id)
        const review = await api.getReview(id)
        if (stopped) return
        setTabStatus(id, tabStatus(review))
        if (review.status === 'done' || review.status === 'failed') return
      } catch (e) {
        if (stopped) return
        if (e instanceof ApiError && e.status === 404) return setTabStatus(id, 'Not found')
        wait = 6000
      }
      timer = window.setTimeout(check, wait)
    }
    void check()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [id])
  return null
}
