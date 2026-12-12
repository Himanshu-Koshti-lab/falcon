export interface Field {
  name: string
  type: string
  required: boolean
  sensitive: boolean
  description?: string
}

export interface Status {
  version: string
  ers: {
    url: string
    keyConfigured: boolean
    registration: { id: number; app: string; event: string; topic: string; version: number; direction: string; fields: Field[] } | null
  }
  consumer: {
    state: 'NO_KEY' | 'STARTING' | 'RUNNING' | 'PAUSED' | 'ERROR'
    received: number
    lastPollAt: string | null
    lastEventAt: string | null
    error: string | null
    errorAt: string | null
    masking: boolean
  }
  database: { ok: boolean; error: string | null }
}

export interface Stats {
  minutes: number
  bucketMinutes: number
  total: number
  malformed: number
  cards: number
  lastAt: string | null
  timeline: { at: string; count: number }[]
  merchants: { name: string; count: number }[]
  currencies: { currency: string; count: number; amount: number | null }[]
  producers: { name: string; count: number }[]
}

export interface EventRow {
  id: number
  event: string
  version: number | null
  producer: string | null
  partition: number
  offset: number
  eventTime: string | null
  receivedAt: string
  malformed: boolean
  data: Record<string, unknown> | null
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, { ...init, headers: { Accept: 'application/json', 'X-Falcon': '1', ...init?.headers } })
  const text = await res.text()
  let body: unknown = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    // not JSON (a proxy error page): use the status line below
  }
  if (!res.ok) throw new Error((body as { message?: string } | null)?.message ?? `${res.status} ${res.statusText}`)
  return body as T
}

export const api = {
  status: () => call<Status>('/status'),
  stats: (minutes: number) => call<Stats>(`/stats?minutes=${minutes}`),
  events: (q: string, before?: number) => call<EventRow[]>(`/events?limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}${before ? `&before=${before}` : ''}`),
  pause: () => call<{ state: string }>('/consumer/pause', { method: 'POST' }),
  resume: () => call<{ state: string }>('/consumer/resume', { method: 'POST' }),
}
