import type { Fetcher } from '../../../common/http/provider-http'
import { defaultFetcher, requestProvider } from '../../../common/http/provider-http'

const PROVIDER_LABEL = 'ClickHouse'
const REQUEST_TIMEOUT_MS = 10_000

export type ClickHouseConfig = { url: string; user: string; password: string; database: string }

export type ClickHouseClient = {
  command(sql: string): Promise<void>
  query<T>(sql: string): Promise<T[]>
  insert(table: string, rows: object[], options?: { waitForCompletion?: boolean }): Promise<void>
}

function jsonEachRow(rows: object[]): string {
  return rows.map((row) => JSON.stringify(row)).join('\n')
}

function parsedJsonEachRow<T>(text: string): T[] {
  return text
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line) as T)
}

export function createClickHouseClient(
  { url, user, password, database }: ClickHouseConfig,
  fetcher: Fetcher = defaultFetcher(),
): ClickHouseClient {
  const authorization = `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`

  function post(settings: Record<string, string>, body: string): Promise<Response> {
    const endpoint = new URL(url)
    endpoint.searchParams.set('database', database)
    for (const [name, value] of Object.entries(settings)) endpoint.searchParams.set(name, value)
    return requestProvider(fetcher, PROVIDER_LABEL, endpoint.toString(), {
      method: 'POST',
      headers: { Authorization: authorization },
      body,
      timeoutMs: REQUEST_TIMEOUT_MS,
    })
  }

  return {
    async command(sql) {
      await post({}, sql)
    },
    async query<T>(sql: string) {
      const response = await post({ default_format: 'JSONEachRow' }, sql)
      return parsedJsonEachRow<T>(await response.text())
    },
    async insert(table, rows, { waitForCompletion = false } = {}) {
      if (rows.length === 0) return
      await post(
        {
          query: `INSERT INTO ${table} FORMAT JSONEachRow`,
          async_insert: '1',
          wait_for_async_insert: waitForCompletion ? '1' : '0',
          date_time_input_format: 'best_effort',
        },
        jsonEachRow(rows),
      )
    },
  }
}
