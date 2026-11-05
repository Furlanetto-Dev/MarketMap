import { z } from 'zod'
import type { HistoryPoint } from '../shared/heatmap'
import { addYears } from './dates'
import { readJson, requestProvider } from './http'
import type { Fetcher } from './http'

export const NASDAQ_PROVIDER = 'nasdaq'

const PROVIDER_LABEL = 'Nasdaq'
const HISTORY_YEARS = 10
const MAX_RECORDS = 9_999
const REQUEST_TIMEOUT_MS = 20_000
const USER_AGENT_ACCEPTED_BY_NASDAQ = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
const US_DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/
const NON_NUMERIC_PRICE_CHARACTERS = /[$,\s]/g

const historyResponse = z.object({
  data: z
    .object({ tradesTable: z.object({ rows: z.array(z.object({ date: z.string(), close: z.string() })).nullable() }) })
    .nullable(),
  status: z.object({ bCodeMessage: z.array(z.object({ errorMessage: z.string() })).nullable().optional() }).optional(),
})

function historyUrl(ticker: string, today: string): string {
  const params = new URLSearchParams({ assetclass: 'stocks', fromdate: addYears(today, -HISTORY_YEARS), todate: today, limit: String(MAX_RECORDS) })
  return `https://api.nasdaq.com/api/quote/${encodeURIComponent(ticker)}/historical?${params}`
}

function isoDateOf(usDate: string): string | null {
  const match = US_DATE.exec(usDate)
  return match ? `${match[3]}-${match[1]}-${match[2]}` : null
}

function priceOf(text: string): number | null {
  const price = Number(text.replace(NON_NUMERIC_PRICE_CHARACTERS, ''))
  return Number.isFinite(price) && price > 0 ? price : null
}

function pointOf(row: { date: string; close: string }): HistoryPoint | null {
  const date = isoDateOf(row.date)
  const close = priceOf(row.close)
  return date && close !== null ? { date, close } : null
}

export function closesFromHistory(body: unknown): HistoryPoint[] {
  const parsed = historyResponse.safeParse(body)
  if (!parsed.success) throw new Error(`${PROVIDER_LABEL}: resposta inesperada do histórico`)
  if (!parsed.data.data) {
    const reason = parsed.data.status?.bCodeMessage?.[0]?.errorMessage ?? 'sem dados'
    throw new Error(`${PROVIDER_LABEL}: ${reason}`)
  }
  return (parsed.data.data.tradesTable.rows ?? [])
    .map(pointOf)
    .filter((point): point is HistoryPoint => point !== null)
    .sort((a, b) => a.date.localeCompare(b.date))
}

export async function fetchNasdaqDailyCloses(fetcher: Fetcher, ticker: string, today: string): Promise<HistoryPoint[]> {
  const response = await requestProvider(fetcher, PROVIDER_LABEL, historyUrl(ticker, today), {
    headers: { 'User-Agent': USER_AGENT_ACCEPTED_BY_NASDAQ, Accept: 'application/json' },
    timeoutMs: REQUEST_TIMEOUT_MS,
  })
  return closesFromHistory(await readJson(response, PROVIDER_LABEL))
}
