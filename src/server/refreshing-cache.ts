import { messageOf } from './http'

export type RefreshingCacheOptions<T> = {
  label: string
  load: (instant: Date) => Promise<T>
  ttlMs: (instant: Date) => number
  retryAfterFailureMs: number
  now: () => Date
}

type Timed<T> = { value: T; at: number }

export function createRefreshingCache<T>({ label, load, ttlMs, retryAfterFailureMs, now }: RefreshingCacheOptions<T>): () => Promise<T> {
  let latest: Timed<T> | null = null
  let lastFailureAt: number | null = null
  let inFlight: Promise<T> | null = null

  function refreshOnce(instant: Date): Promise<T> {
    inFlight ??= load(instant)
      .then((value) => {
        latest = { value, at: instant.getTime() }
        return value
      })
      .finally(() => {
        inFlight = null
      })
    return inFlight
  }

  function failedRecently(nowMs: number): boolean {
    return lastFailureAt !== null && nowMs - lastFailureAt < retryAfterFailureMs
  }

  return async function current(): Promise<T> {
    const instant = now()
    const nowMs = instant.getTime()
    if (latest && nowMs - latest.at < ttlMs(instant)) return latest.value
    if (latest && failedRecently(nowMs)) return latest.value
    try {
      return await refreshOnce(instant)
    } catch (error) {
      lastFailureAt = nowMs
      if (!latest) throw error
      console.error(`${label} não atualizou, segue a versão anterior: ${messageOf(error)}`)
      return latest.value
    }
  }
}
