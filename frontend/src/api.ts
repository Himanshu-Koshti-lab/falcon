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
    registration: {
      id: number
      app: string
      event: string
      topic: string
      version: number
      direction: string
      delivery: 'ERS' | 'DIRECT'
      consumerGroup: string | null
      bootstrapServers: string | null
      fields: Field[]
    } | null
  }
  consumer: {
    state: 'NO_KEY' | 'STARTING' | 'RUNNING' | 'PAUSED' | 'WAITING_DB' | 'REVOKED' | 'ERROR'
    received: number
    /** Last answer from ERS (Falcon asks every minute whether it still may read). */
    lastCheckAt: string | null
    /** Records on the topic Falcon's group has not committed yet. */
    lag: number | null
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

/** Fired when the API says the session is gone; the app then shows the sign-in page. */
export const SIGNED_OUT = 'falcon:signed-out'

/** The double-submit CSRF token: the server sets the XSRF-TOKEN cookie, every change echoes it back. */
async function csrfToken(): Promise<string> {
  const read = () => document.cookie.split('; ').find((c) => c.startsWith('XSRF-TOKEN='))?.slice('XSRF-TOKEN='.length)
  let token = read()
  if (!token) {
    await fetch('/api/auth/csrf', { cache: 'no-store' })
    token = read()
  }
  return decodeURIComponent(token ?? '')
}

/** Calls the API. Changes carry the CSRF header; a 401 outside /api/auth signs the UI out. */
async function request<T>(method: string, path: string, json?: unknown): Promise<T> {
  const headers: Record<string, string> = {}
  if (json !== undefined) headers['Content-Type'] = 'application/json'
  if (method !== 'GET') headers['X-XSRF-TOKEN'] = await csrfToken()
  const res = await fetch(path, { method, headers, cache: 'no-store', body: json === undefined ? undefined : JSON.stringify(json) })
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event(SIGNED_OUT))
    let msg = `${res.status} ${res.statusText}`
    try {
      const body = await res.json()
      if (body?.message) msg = body.message
    } catch {
      /* not JSON */
    }
    throw new Error(msg)
  }
  return (res.status === 204 || res.status === 201 ? null : await res.json()) as T
}

export type Role = 'viewer' | 'admin'

/** The signed-in Heimdall account and its Falcon role. */
export interface Me {
  /** The Heimdall account id ("sub" in its ID token): how Falcon knows the user. */
  sub: string
  /** preferred_username at Heimdall (the sub until the first sign-in tells it). */
  username: string
  name: string | null
  email: string | null
  role: Role
  /** Heimdall's address, for "manage your account". */
  heimdall: string
}

export interface User {
  sub: string
  role: Role
  username: string | null
  name: string | null
  email: string | null
  note: string | null
  createdAt: string
  lastLoginAt: string | null
}

/** Starts sign-in with Heimdall: a full page load, Heimdall sends the browser back to /api/auth/callback. */
export const SIGN_IN_URL = '/api/auth/login'

export const auth = {
  me: () => request<Me>('GET', '/api/auth/me'),
  /** Ends the Falcon session; logoutUrl signs out at Heimdall too (null when Heimdall cannot be reached). */
  logout: () => request<{ logoutUrl: string | null }>('POST', '/api/auth/logout'),
}

export const users = {
  list: () => request<User[]>('GET', '/api/users'),
  add: (sub: string, role: Role, note: string) => request<void>('POST', '/api/users', { sub, role, note }),
  setRole: (sub: string, role: Role) => request<void>('PUT', `/api/users/${encodeURIComponent(sub)}/role`, { role }),
  remove: (sub: string) => request<void>('DELETE', `/api/users/${encodeURIComponent(sub)}`),
}

const call = <T>(path: string, init?: { method: string }) => request<T>(init?.method ?? 'GET', `/api${path}`)

export const api = {
  status: () => call<Status>('/status'),
  stats: (minutes: number) => call<Stats>(`/stats?minutes=${minutes}`),
  events: (q: string, before?: number) => call<EventRow[]>(`/events?limit=50${q ? `&q=${encodeURIComponent(q)}` : ''}${before ? `&before=${before}` : ''}`),
  pause: () => call<{ state: string }>('/consumer/pause', { method: 'POST' }),
  resume: () => call<{ state: string }>('/consumer/resume', { method: 'POST' }),
}
