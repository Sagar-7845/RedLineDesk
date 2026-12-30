import { useEffect, useState } from 'react'
import { HowItWorks } from './components/HowItWorks'
import { MyReviews } from './components/MyReviews'
import { Playbook } from './components/Playbook'
import { ReviewPage } from './components/ReviewPage'
import { StartScreen } from './components/StartScreen'
import { TopBar } from './components/TopBar'

const reviewIn = (hash: string) => hash.match(/^#\/reviews\/([\w-]+)$/)?.[1] ?? null

export const openReview = (id: string) => {
  window.location.hash = `/reviews/${id}`
}
export const openStart = () => {
  window.location.hash = '/'
}

const PAGES: Record<string, { title: string; page: () => React.ReactNode }> = {
  '#/my-reviews': { title: 'My reviews', page: MyReviews },
  '#/playbook': { title: 'Playbook', page: Playbook },
  '#/how-it-works': { title: 'How it works', page: HowItWorks },
}

export function App() {
  const [hash, setHash] = useState(window.location.hash)

  useEffect(() => {
    const update = () => {
      setHash(window.location.hash)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])

  const id = reviewIn(hash)
  if (id) return <ReviewPage key={id} id={id} />
  const known = PAGES[hash]
  if (!known) return <StartScreen />
  return (
    <>
      <TopBar title={known.title} current={hash} />
      <known.page />
    </>
  )
}
