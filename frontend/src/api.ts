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

/** A month's swipes and spend, per category. `amount` is in `Insights.currency` only. */
export interface MonthStat {
  month: string // YYYY-MM
  count: number
  amount: number
  categories: Record<string, { count: number; amount: number }>
}

export interface Insights {
  months: number
  /** The currency amounts are summed in: the one most swipes used. null without amounts. */
  currency: string | null
  monthly: MonthStat[]
  categories: { name: string; count: number; amount: number }[]
  /** Whether the ERS registration includes merchantCategory; null before ERS answered. */
  categoryField: boolean | null
  /** The filters these numbers are for (last 4 digits; merchant name), null for all. */
  card: string | null
  merchant: string | null
  /** Per card over the range, by spend: filtered by merchant, not by card. The top 50; cardsTotal counts them all. */
  cards: { card: string; count: number; amount: number }[]
  cardsTotal: number
  /** Per merchant (who received the swipe) over the range, by spend: filtered by card, not by merchant. */
  merchants: { name: string; category: string | null; count: number; amount: number }[]
  merchantsTotal: number
}

/** One card (key: last 4 digits) or merchant (key: its name) over the range, for the Cards and Merchants views. */
export interface RankItem {
  key: string
  category: string | null
  count: number
  amount: number
  lastAt: string | null
}

export interface RankList {
  months: number
  currency: string | null
  total: number
  items: RankItem[]
}

export interface SpendFilter {
  card: string | null
  merchant: string | null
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

/**
 * Fetches a fresh single-use nonce and Falcon's RSA public key from /api/auth/challenge and returns an encrypter for
 * `nonce + "\n" + password` (RSA-OAEP, SHA-256). Requests then carry only ciphertext, which only Falcon can decrypt and
 * which can't be replayed. Passwords never leave the browser in plain text.
 */
async function challenge(): Promise<(password: string) => Promise<string>> {
  if (!window.crypto?.subtle) {
    throw new Error('Secure sign-in needs HTTPS (or localhost): the browser disables Web Crypto on plain HTTP.')
  }
  const { publicKey, nonce } = await request<{ publicKey: string; nonce: string }>('GET', '/api/auth/challenge')
  const key = await crypto.subtle.importKey(
    'spki',
    Uint8Array.from(atob(publicKey), (c) => c.charCodeAt(0)),
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  )
  return async (password: string) => {
    const cipher = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, key, new TextEncoder().encode(`${nonce}\n${password}`))
    // Base64 only makes the ciphertext fit in JSON; it hides nothing by itself.
    let bin = ''
    for (const b of new Uint8Array(cipher)) bin += String.fromCharCode(b)
    return btoa(bin)
  }
}

export type Role = 'viewer' | 'admin'
/** password: a Falcon login (username or email + password); heimdall: a Heimdall account, by its sub. */
export type Kind = 'password' | 'heimdall'

/** The signed-in user and its Falcon role. */
export interface Me {
  id: string
  kind: Kind
  /** The login name, or for Heimdall preferred_username (the sub until the first sign-in tells it). */
  username: string
  name: string | null
  email: string | null
  /** Heimdall accounts only: the account id ("sub" in its ID token). */
  sub: string | null
  role: Role
  /** Heimdall's address, for "manage your account". */
  heimdall: string
}

export interface User {
  id: string
  kind: Kind
  role: Role
  username: string | null
  email: string | null
  name: string | null
  sub: string | null
  note: string | null
  createdAt: string
  lastLoginAt: string | null
  locked: boolean
}

export interface SignInOptions {
  password: boolean
  /** Whether "Sign in with Heimdall" is offered. */
  heimdall: boolean
  /** After signing out of Falcon: who was signed in with Heimdall, likely still signed in there. */
  heimdallSession: { username: string } | null
}

/** "Sign out of Heimdall too": a full page load through Heimdall's end-session endpoint, back to Falcon. */
export const HEIMDALL_SIGN_OUT_URL = '/api/auth/heimdall-logout'

/** Starts sign-in with Heimdall: a full page load, Heimdall sends the browser back to /api/auth/callback. */
export const HEIMDALL_SIGN_IN_URL = '/api/auth/heimdall'

export const auth = {
  me: () => request<Me>('GET', '/api/auth/me'),
  options: () => request<SignInOptions>('GET', '/api/auth/options'),
  /** `login`: a username, or the email of a password login. */
  login: async (login: string, password: string) => {
    const encrypt = await challenge()
    return request<Me>('POST', '/api/auth/login', { login, credential: await encrypt(password) })
  },
  /** Ends the Falcon session only; after a Heimdall sign-in it names the account still signed in at Heimdall. */
  logout: () => request<{ heimdallSession: { username: string } | null }>('POST', '/api/auth/logout'),
  /** Both passwords are encrypted under the same single-use nonce; the request holds only ciphertext. */
  changePassword: async (current: string, next: string) => {
    const encrypt = await challenge()
    return request<void>('POST', '/api/auth/password', { current: await encrypt(current), next: await encrypt(next) })
  },
}

export const users = {
  list: () => request<User[]>('GET', '/api/users'),
  addPassword: async (u: { username: string; email: string; name: string; password: string; role: Role }) => {
    const encrypt = await challenge()
    const { password, ...rest } = u
    return request<void>('POST', '/api/users', { kind: 'password', ...rest, credential: await encrypt(password) })
  },
  addHeimdall: (sub: string, role: Role, note: string) => request<void>('POST', '/api/users', { kind: 'heimdall', sub, role, note }),
  setPassword: async (id: string, password: string) => {
    const encrypt = await challenge()
    return request<void>('PUT', `/api/users/${encodeURIComponent(id)}/password`, { credential: await encrypt(password) })
  },
  setRole: (id: string, role: Role) => request<void>('PUT', `/api/users/${encodeURIComponent(id)}/role`, { role }),
  remove: (id: string) => request<void>('DELETE', `/api/users/${encodeURIComponent(id)}`),
}

const call = <T>(path: string, init?: { method: string }) => request<T>(init?.method ?? 'GET', `/api${path}`)

export const api = {
  status: () => call<Status>('/status'),
  stats: (minutes: number) => call<Stats>(`/stats?minutes=${minutes}`),
  insights: (months: number, f: SpendFilter) => {
    const q = new URLSearchParams({ months: String(months) })
    if (f.card) q.set('card', f.card)
    if (f.merchant) q.set('merchant', f.merchant)
    return call<Insights>(`/insights?${q}`)
  },
  events: (q: string, before?: number, f?: Partial<SpendFilter>, limit = 50) => {
    const p = new URLSearchParams({ limit: String(limit) })
    if (q) p.set('q', q)
    if (before) p.set('before', String(before))
    if (f?.card) p.set('card', f.card)
    if (f?.merchant) p.set('merchant', f.merchant)
    return call<EventRow[]>(`/events?${p}`)
  },
  cards: (months: number) => call<RankList>(`/cards?months=${months}`),
  merchants: (months: number) => call<RankList>(`/merchants?months=${months}`),
  pause: () => call<{ state: string }>('/consumer/pause', { method: 'POST' }),
  resume: () => call<{ state: string }>('/consumer/resume', { method: 'POST' }),
}
