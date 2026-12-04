import { Logger } from '@nestjs/common'
import { messageOf } from '../../../common/http/provider-http'

const DEFAULT_MAX_ROWS = 500
const DEFAULT_FLUSH_INTERVAL_MS = 3_000
const FAILURE_LOG_INTERVAL_MS = 60_000

export type BatchedWriter<T> = {
  write(row: T): void
  flush(): Promise<void>
  stop(): Promise<void>
}

export type BatchedWriterOptions = {
  label: string
  maxRows?: number
  flushIntervalMs?: number
  now?: () => number
  logger?: Pick<Logger, 'error'>
}

export function createBatchedWriter<T>(
  persist: (rows: T[]) => Promise<void>,
  { label, maxRows = DEFAULT_MAX_ROWS, flushIntervalMs = DEFAULT_FLUSH_INTERVAL_MS, now = Date.now, logger }: BatchedWriterOptions,
): BatchedWriter<T> {
  let buffer: T[] = []
  let lastFailureLogAt = Number.NEGATIVE_INFINITY
  let droppedSinceLog = 0

  function reportDropped(count: number, error: unknown) {
    droppedSinceLog += count
    if (now() - lastFailureLogAt < FAILURE_LOG_INTERVAL_MS) return
    const msg = `Analytics: ${droppedSinceLog} ${label} descartados (${messageOf(error)})`
    if (logger) logger.error(msg)
    else console.error(msg)
    lastFailureLogAt = now()
    droppedSinceLog = 0
  }

  async function flush() {
    if (buffer.length === 0) return
    const rows = buffer
    buffer = []
    try {
      await persist(rows)
    } catch (error) {
      reportDropped(rows.length, error)
    }
  }

  const timer = setInterval(() => void flush(), flushIntervalMs)
  timer.unref()

  return {
    write(row) {
      buffer.push(row)
      if (buffer.length >= maxRows) void flush()
    },
    flush,
    async stop() {
      clearInterval(timer)
      await flush()
    },
  }
}
