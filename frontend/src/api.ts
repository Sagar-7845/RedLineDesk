import { ApiError } from './lib/errors'
import { FILE_ERRORS } from './lib/file'
import type { Api, PlaybookRule, Review, Sample } from './types'

export const usingMock = import.meta.env.VITE_USE_MOCK === 'true'

const OFFLINE = 'We could not reach the server. Check your connection and try again.'
const SERVER = 'The server had a problem. Wait a moment, then try again.'
const TOO_MANY = 'Too many reviews were started in the last minute. Wait a minute, then try again.'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(path, init)
  } catch {
    throw new ApiError(0, OFFLINE)
  }
  const body = await response.json().catch(() => null)
  if (response.ok) return body as T
  if (response.status === 429) throw new ApiError(429, TOO_MANY)
  if (response.status >= 500) throw new ApiError(response.status, SERVER)
  const detail = body?.detail?.message ?? body?.detail
  throw new ApiError(
    response.status,
    typeof detail === 'string' ? detail : 'The server could not accept that. Try again.',
  )
}

const postJson = <T>(path: string, body: unknown, headers: Record<string, string> = {}) =>
  request<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })

const httpApi: Api = {
  async extract(file) {
    const form = new FormData()
    form.append('file', file)
    const { text } = await request<{ text: string }>('/api/extract', { method: 'POST', body: form })
    if (!text?.trim()) throw new ApiError(422, FILE_ERRORS.empty)
    return text
  },
  async startReview(review, idempotencyKey) {
    const { id } = await postJson<{ id: string }>('/api/reviews', review, {
      'Idempotency-Key': idempotencyKey,
    })
    return id
  },
  getReview: (id) => request<Review>(`/api/reviews/${encodeURIComponent(id)}`),
  getPlaybook: () => request<PlaybookRule[]>('/api/playbook'),
  getSamples: () => request<Sample[]>('/api/samples'),
  async decide(reviewId, clauseId, decision) {
    await postJson(
      `/api/reviews/${encodeURIComponent(reviewId)}/clauses/${encodeURIComponent(clauseId)}/decision`,
      decision,
    )
  },
  async finish(reviewId) {
    await postJson(`/api/reviews/${encodeURIComponent(reviewId)}/finish`, {})
  },
}

// The mock is loaded only when VITE_USE_MOCK=true, so a normal build leaves it out.
export const api: Api =
  import.meta.env.VITE_USE_MOCK === 'true' ? (await import('./mocks/mockApi')).mockApi : httpApi
