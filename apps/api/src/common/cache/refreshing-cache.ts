import { Logger } from '@nestjs/common'
import { messageOf } from '@/common/http/provider-http'

export type RefreshingCacheOptions<T> = {
  label: string
  load: (instant: Date) => Promise<T>
  ttlMs: (instant: Date) => number
  retryAfterFailureMs: number
  now: () => Date
  logger?: Pick<Logger, 'error'>
}

type Timed<T> = { value: T; at: number }

export function createRefreshingCache<T>({
  label,
  load,
  ttlMs,
  retryAfterFailureMs,
  now,
  logger,
}: RefreshingCacheOptions<T>): () => Promise<T> {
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
      const msg = `${label} não atualizou, segue a versão anterior: ${messageOf(error)}`
      if (logger) logger.error(msg)
      else console.error(msg)
      return latest.value
    }
  }
}
