// Contracts opened in this browser. Only ids and titles are stored. Each status is asked from the server.
export interface Tab {
  id: string
  title: string
}
export interface TabList {
  open: Tab[]
  closed: Tab[]
}

const KEY = 'redlinedesk:tabs'
const MOST_CLOSED = 50
const NONE: TabList = { open: [], closed: [] }

const without = (tabs: Tab[], id: string) => tabs.filter((t) => t.id !== id)

export function withOpened({ open, closed }: TabList, { id, title }: Tab): TabList {
  const tab = { id, title }
  const known = open.some((t) => t.id === id)
  return {
    open: known ? open.map((t) => (t.id === id ? tab : t)) : [...open, tab],
    closed: without(closed, id),
  }
}

export function withClosed({ open, closed }: TabList, id: string): TabList {
  const tab = open.find((t) => t.id === id)
  if (!tab) return { open, closed }
  return { open: without(open, id), closed: [tab, ...without(closed, id)].slice(0, MOST_CLOSED) }
}

function read(): TabList {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return Array.isArray(saved?.open) && Array.isArray(saved?.closed) ? saved : NONE
  } catch {
    return NONE
  }
}

let tabs: TabList | null = null
let statuses: Record<string, string> = {}
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((listener) => listener())

function change(update: (current: TabList) => TabList) {
  // Read again first: another window may have opened or closed something.
  tabs = update(tabs === null || localStorageWorks() ? read() : tabs)
  try {
    localStorage.setItem(KEY, JSON.stringify(tabs))
  } catch {
    // Storage can be blocked. The tabs then last until the page closes.
  }
  tell()
}

function localStorageWorks() {
  try {
    return localStorage.getItem(KEY) !== null
  } catch {
    return false
  }
}

export const openTab = (id: string, title: string) => change((t) => withOpened(t, { id, title }))
export const closeTab = (id: string) => change((t) => withClosed(t, id))

export function setTabStatus(id: string, status: string) {
  if (statuses[id] === status) return
  statuses = { ...statuses, [id]: status }
  tell()
}

export const getTabs = () => (tabs ??= read())
export const getStatuses = () => statuses

export function subscribe(listener: () => void) {
  const fromOtherWindow = (event: StorageEvent) => {
    if (event.key !== KEY) return
    tabs = read()
    tell()
  }
  listeners.add(listener)
  window.addEventListener('storage', fromOtherWindow)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', fromOtherWindow)
  }
}
