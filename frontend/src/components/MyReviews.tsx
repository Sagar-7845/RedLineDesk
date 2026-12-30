import { useSyncExternalStore } from 'react'
import { openReview, openStart } from '../App'
import { getStatuses, getTabs, openTab, subscribe, type Tab } from '../lib/tabs'
import { StatusCheck } from './TabBar'

export function MyReviews() {
  const { open, closed } = useSyncExternalStore(subscribe, getTabs)
  const statuses = useSyncExternalStore(subscribe, getStatuses)
  const all = [...open, ...closed]
  const finished = all.filter((t) => statuses[t.id] === 'Finished')
  const active = all.filter((t) => statuses[t.id] !== 'Finished')

  return (
    <main className="mx-auto max-w-[880px] px-4 py-8 wide:py-12">
      <h1 className="text-30 font-semibold">My reviews</h1>
      <p className="mt-2 text-ink-soft">Contracts opened in this browser. Closing a tab keeps its review here.</p>
      {all.map((tab) => (
        <StatusCheck key={tab.id} id={tab.id} />
      ))}
      {all.length === 0 ? (
        <div className="card mt-8 flex flex-col items-start gap-3 p-6">
          <h2 className="text-17 font-semibold">No reviews yet</h2>
          <p>Upload a contract, paste its text or try a sample. It will show here so you can come back to it.</p>
          <button type="button" className="btn btn-main" onClick={openStart}>
            Start a review
          </button>
        </div>
      ) : (
        <>
          <Group title="In progress" tabs={active} statuses={statuses} />
          <Group title="Finished" tabs={finished} statuses={statuses} />
        </>
      )}
    </main>
  )
}

function Group({ title, tabs, statuses }: { title: string; tabs: Tab[]; statuses: Record<string, string> }) {
  if (tabs.length === 0) return null
  return (
    <section className="mt-8">
      <h2 className="text-22 font-semibold">{title}</h2>
      <ul className="mt-3 flex flex-col gap-3">
        {tabs.map((tab) => (
          <li key={tab.id} className="card flex items-center gap-4 p-4">
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-17 font-semibold" title={tab.title}>
                {tab.title}
              </h3>
              <p className="text-ink-soft">{describe(statuses[tab.id])}</p>
            </div>
            <button
              type="button"
              className="btn"
              aria-label={`Open ${tab.title}`}
              onClick={() => {
                openTab(tab.id, tab.title)
                openReview(tab.id)
              }}
            >
              Open
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function describe(status: string | undefined): string {
  if (!status) return 'Loading'
  if (status === 'Not found') return 'The server no longer has this review'
  if (status === 'Finished') return 'Finished. The report is ready.'
  const left = status.match(/^(\d+) pending$/)?.[1]
  if (!left) return status
  if (left === '0') return 'Ready to finish'
  return `In review, ${left} ${left === '1' ? 'clause' : 'clauses'} left`
}
