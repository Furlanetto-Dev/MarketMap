import { createBatchedWriter } from './batched-writer'
import type { ClickHouse } from './clickhouse'
import type { EventRow, HttpRequestRow } from './rows'

export type Analytics = {
  recordRequest(row: HttpRequestRow): void
  recordEvents(rows: EventRow[]): void
  stop(): Promise<void>
}

export const disabledAnalytics: Analytics = {
  recordRequest: () => undefined,
  recordEvents: () => undefined,
  stop: async () => undefined,
}

export function createAnalytics(clickhouse: ClickHouse): Analytics {
  const events = createBatchedWriter<EventRow>((rows) => clickhouse.insert('events', rows), { label: 'eventos' })
  const requests = createBatchedWriter<HttpRequestRow>((rows) => clickhouse.insert('http_requests', rows), { label: 'requisições' })
  return {
    recordRequest: (row) => requests.write(row),
    recordEvents: (rows) => {
      for (const row of rows) events.write(row)
    },
    stop: async () => {
      await Promise.all([events.stop(), requests.stop()])
    },
  }
}
