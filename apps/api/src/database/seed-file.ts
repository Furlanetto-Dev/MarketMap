import { createReadStream } from 'node:fs'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'
import { SHARE_EVENT_KINDS } from '@/modules/markets/b3/b3-share-events.client'
import type { ShareEventKind, TickerShareEvent } from '@/modules/markets/b3/b3-share-events.client'
import type { B3ShareEventRow, DailyCloseRow } from '@/database/database.schema'

const SEED_DIRECTORY = resolve(__dirname, '../../../../seed')

export const CLOSES_SEED_FILE = resolve(SEED_DIRECTORY, 'daily-closes.csv.gz')
export const CLOSES_SEED_HEADER = 'ticker,date,close,financial_volume'
export const SHARE_EVENTS_SEED_FILE = resolve(SEED_DIRECTORY, 'b3-share-events.csv')
export const SHARE_EVENTS_SEED_HEADER = 'ticker,last_date_with,kind,shares_multiplier'

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function positiveNumber(raw: string | undefined): number | null {
  const value = Number(raw)
  return raw && Number.isFinite(value) && value > 0 ? value : null
}

function isShareEventKind(value: string | undefined): value is ShareEventKind {
  return (SHARE_EVENT_KINDS as readonly string[]).includes(value ?? '')
}

export function closeSeedLine(ticker: string, date: string, close: string, financialVolume: string | null): string {
  return `${ticker},${date},${close},${financialVolume ?? ''}`
}

export function closeSeedRowOf(line: string): DailyCloseRow | null {
  const [ticker, date, rawClose, rawFinancialVolume] = line.split(',')
  const close = positiveNumber(rawClose)
  if (!ticker || !date || !ISO_DATE.test(date) || close === null) return null
  return { ticker, date, close, adjustedClose: close, financialVolume: positiveNumber(rawFinancialVolume), source: 'seed' }
}

export function shareEventSeedLine({ ticker, lastDateWith, kind, sharesMultiplier }: TickerShareEvent): string {
  return `${ticker},${lastDateWith},${kind},${sharesMultiplier}`
}

export function shareEventSeedRowOf(line: string): B3ShareEventRow | null {
  const [ticker, lastDateWith, kind, rawMultiplier] = line.split(',')
  const sharesMultiplier = positiveNumber(rawMultiplier)
  if (!ticker || !lastDateWith || !ISO_DATE.test(lastDateWith) || !isShareEventKind(kind) || sharesMultiplier === null) return null
  return { ticker, lastDateWith, kind, sharesMultiplier }
}

export async function* seedLines(path: string): AsyncGenerator<string> {
  const fileStream = createReadStream(path)
  const input = path.endsWith('.gz') ? fileStream.pipe(createGunzip()) : fileStream
  const lines = createInterface({ input, crlfDelay: Infinity })
  for await (const line of lines) {
    yield line
  }
}

export async function* seedRows<T>(path: string, header: string, rowOf: (line: string) => T | null): AsyncGenerator<T | null> {
  let headerSeen = false
  for await (const line of seedLines(path)) {
    if (!headerSeen) {
      if (line !== header) throw new Error(`cabeçalho inesperado em ${path}: ${line}`)
      headerSeen = true
      continue
    }
    if (line !== '') yield rowOf(line)
  }
}
