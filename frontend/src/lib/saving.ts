// Choices still on their way to the server, by review.
// A review is read again only after they land, so switching tabs never shows an old answer.
const running = new Map<string, Promise<unknown>>()

export function trackSave<T>(reviewId: string, save: Promise<T>): Promise<T> {
  const all = Promise.allSettled([running.get(reviewId), save])
  running.set(reviewId, all)
  return save
}

export const savesDone = (reviewId: string) => running.get(reviewId) ?? Promise.resolve()
