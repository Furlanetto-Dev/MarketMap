import { analyticsHeaders } from '@/shared/api/analytics'

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function serverErrorOf(body: unknown): string | null {
  if (typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string') return body.error
  return null
}

async function jsonOf<T>(response: Response): Promise<T> {
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new Error(serverErrorOf(body) ?? `HTTP ${response.status}`)
  return body as T
}

export async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  return jsonOf<T>(await fetch(url, { signal, headers: analyticsHeaders() }))
}

export async function postJson<T>(url: string, body: unknown): Promise<T> {
  return jsonOf<T>(await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...analyticsHeaders() }, body: JSON.stringify(body) }))
}
