import { useEffect, useState } from 'react'
import { ReviewPage } from './components/ReviewPage'
import { StartScreen } from './components/StartScreen'

const reviewInUrl = () => window.location.hash.match(/^#\/reviews\/([\w-]+)$/)?.[1] ?? null

export const openReview = (id: string) => {
  window.location.hash = `/reviews/${id}`
}
export const openStart = () => {
  window.location.hash = '/'
}

export function App() {
  const [id, setId] = useState(reviewInUrl)

  useEffect(() => {
    const update = () => {
      setId(reviewInUrl())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])

  return id ? <ReviewPage key={id} id={id} /> : <StartScreen />
}
