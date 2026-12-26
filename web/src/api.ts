export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
  /** The server was not reached, or it is still waking up. */
  get offline() {
    return this.status === 0 || this.status === 502 || this.status === 503 || this.status === 504
  }
}
let csrf = ''
export const setCsrf = (t: string) => (csrf = t)
let onSignedOut = () => {}
export const whenSignedOut = (f: () => void) => (onSignedOut = f)

export async function api<T = any>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(method === 'GET' ? {} : { 'x-csrf-token': csrf }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      // The free server can take about a minute to wake up.
      signal: AbortSignal.timeout(90_000),
    })
  } catch {
    throw new ApiError(0, 'offline', navigator.onLine === false ? 'You are offline right now.' : 'We could not reach the server.')
  }
  const text = await res.text()
  let json: any = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {}
  if (!res.ok) {
    if (res.status === 401 && json?.error === 'signed_out') onSignedOut()
    throw new ApiError(res.status, json?.error ?? 'server_error', json?.message ?? 'Something broke on our side. Please try again.')
  }
  // A page from a proxy instead of our data means the server is still starting.
  if (json === null) throw new ApiError(503, 'waking', 'The server is waking up.')
  return json as T
}
export const get = <T = any>(url: string) => api<T>('GET', url)
export const post = <T = any>(url: string, body: unknown = {}) => api<T>('POST', url, body)
export const put = <T = any>(url: string, body: unknown = {}) => api<T>('PUT', url, body)
export const patch = <T = any>(url: string, body: unknown = {}) => api<T>('PATCH', url, body)
export const del = <T = any>(url: string) => api<T>('DELETE', url)
export const errorText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.')
/** randomUUID needs https, so there is a backup for testing on a home network. */
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6]! & 15) | 64
  b[8] = (b[8]! & 63) | 128
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}
