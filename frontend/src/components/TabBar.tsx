import { useEffect, useState, useSyncExternalStore } from 'react'
import { api } from '../api'
import { openReview, openStart } from '../App'
import { ApiError } from '../lib/errors'
import { tabStatus } from '../lib/review'
import { savesDone } from '../lib/saving'
import { closeTab, getStatuses, getTabs, openTab, setTabStatus, subscribe, type Tab } from '../lib/tabs'

export function TabBar({ activeId }: { activeId: string | null }) {
  const { open, closed } = useSyncExternalStore(subscribe, getTabs)
  const statuses = useSyncExternalStore(subscribe, getStatuses)
  const [history, setHistory] = useState(false)

  function close(tab: Tab) {
    const index = open.findIndex((t) => t.id === tab.id)
    const neighbour = open[index + 1] ?? open[index - 1]
    closeTab(tab.id)
    if (tab.id !== activeId) return
    if (neighbour) openReview(neighbour.id)
    else openStart()
  }

  return (
    <nav aria-label="Contracts" className="border-b border-line bg-sheet">
      <div className="mx-auto flex max-w-[1360px] flex-wrap items-center gap-2 px-4 pb-3 wide:px-6">
        {open.map((tab) => {
          const active = tab.id === activeId
          return (
            <div
              key={tab.id}
              className={`flex max-w-full min-w-0 items-center rounded border ${
                active ? 'border-action bg-picked' : 'border-line'
              }`}
            >
              {!active && <StatusCheck id={tab.id} />}
              <a
                href={`#/reviews/${tab.id}`}
                aria-current={active ? 'page' : undefined}
                title={tab.title}
                className="flex min-h-10 min-w-0 items-center gap-2 rounded pl-3 hover:underline"
              >
                <span className={`max-w-32 truncate wide:max-w-48 ${active ? 'font-semibold' : ''}`}>{tab.title}</span>
                <span className="shrink-0 text-13 text-ink-soft">{statuses[tab.id] ?? 'Loading'}</span>
              </a>
              <button
                type="button"
                aria-label={`Close ${tab.title}`}
                className="flex size-10 shrink-0 items-center justify-center rounded text-ink-soft hover:text-ink"
                onClick={() => close(tab)}
              >
                <svg viewBox="0 0 16 16" className="size-3" aria-hidden="true">
                  <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" />
                </svg>
              </button>
            </div>
          )
        })}
        <button
          type="button"
          aria-current={activeId === null ? 'page' : undefined}
          className={`btn px-3 ${activeId === null ? 'border-action bg-picked font-semibold' : ''}`}
          onClick={openStart}
        >
          New review
        </button>
        {closed.length > 0 && (
          <button type="button" className="btn px-3" aria-expanded={history} onClick={() => setHistory(!history)}>
            History
          </button>
        )}
      </div>
      {history && closed.length > 0 && (
        <div className="border-t border-line">
          <ul
            aria-label="Closed contracts"
            className="mx-auto flex max-h-60 max-w-[1360px] flex-col items-start gap-1 overflow-y-auto px-4 py-3 wide:px-6"
          >
            {closed.map((tab) => (
              <li key={tab.id} className="max-w-full">
                <button
                  type="button"
                  aria-label={`Reopen ${tab.title}`}
                  className="link block max-w-full truncate py-2 text-left -outline-offset-2"
                  onClick={() => {
                    openTab(tab.id, tab.title)
                    setHistory(false)
                    openReview(tab.id)
                  }}
                >
                  {tab.title}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </nav>
  )
}

/** Keeps the status of a contract in the background up to date. The open one reports its own. */
function StatusCheck({ id }: { id: string }) {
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
