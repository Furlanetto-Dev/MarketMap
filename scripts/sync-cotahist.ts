import { createWriteStream } from 'node:fs'
import { rename } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { createGzip } from 'node:zlib'
import { defaultFetcher, messageOf } from '@/common/http/provider-http'
import { addDays, brazilMarketDateOf, isWeekday, lastWeekdayOnOrBefore } from '@/common/time/dates'
import { CLOSES_SEED_FILE, CLOSES_SEED_HEADER, closeSeedLine, closeSeedRowOf, seedRows } from '@/database/seed-file'
import { fetchCotahistDaily } from '@/modules/markets/b3/b3-cotahist.client'
import type { CotahistClose } from '@/modules/markets/b3/b3-cotahist.client'

const CONCURRENT_DOWNLOADS = 4

function formatDecimal(value: number): string {
  return String(Number(value.toFixed(6)))
}

function formatVolume(value: number | null): string | null {
  return value === null ? null : String(Math.round(value))
}

async function currentMaxSeedDate(): Promise<string> {
  let maxDate = ''
  for await (const row of seedRows(CLOSES_SEED_FILE, CLOSES_SEED_HEADER, closeSeedRowOf)) {
    if (row && row.date > maxDate) maxDate = row.date
  }
  if (!maxDate) throw new Error(`nenhum fechamento válido encontrado em ${CLOSES_SEED_FILE}`)
  return maxDate
}

function weekdaysBetween(afterIsoDate: string, upToIsoDate: string): string[] {
  const days: string[] = []
  for (let day = addDays(afterIsoDate, 1); day <= upToIsoDate; day = addDays(day, 1)) {
    if (isWeekday(day)) days.push(day)
  }
  return days
}

async function fetchMissingCloses(days: string[]): Promise<{ byTicker: Map<string, CotahistClose[]>; sessions: number; rows: number; lastDate: string }> {
  const fetcher = defaultFetcher()
  const byTicker = new Map<string, CotahistClose[]>()
  let sessions = 0
  let rows = 0
  let lastDate = ''

  for (let start = 0; start < days.length; start += CONCURRENT_DOWNLOADS) {
    const batch = days.slice(start, start + CONCURRENT_DOWNLOADS)
    const results = await Promise.all(
      batch.map(async (day) => {
        try {
          return { day, closes: await fetchCotahistDaily(fetcher, day) }
        } catch (error) {
          throw new Error(`falha ao baixar COTAHIST de ${day}: ${messageOf(error)}`)
        }
      }),
    )

    for (const { day, closes } of results) {
      if (!closes || closes.length === 0) continue
      sessions++
      if (day > lastDate) lastDate = day
      for (const close of closes) {
        rows++
        const list = byTicker.get(close.ticker)
        if (list) list.push(close)
        else byTicker.set(close.ticker, [close])
      }
    }
  }

  for (const list of byTicker.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date))
  }
  return { byTicker, sessions, rows, lastDate }
}

async function* mergedSeedLines(additions: Map<string, CotahistClose[]>): AsyncGenerator<string> {
  yield `${CLOSES_SEED_HEADER}\n`

  const pendingNewTickers = [...additions.keys()].sort()
  let pendingIndex = 0
  const emitted = new Set<string>()

  const emitTickerAdditions = function* (ticker: string): Generator<string> {
    if (emitted.has(ticker)) return
    emitted.add(ticker)
    const rows = additions.get(ticker)
    if (!rows) return
    for (const row of rows) {
      yield `${closeSeedLine(row.ticker, row.date, formatDecimal(row.close), formatVolume(row.financialVolume))}\n`
    }
  }

  let currentTicker: string | null = null
  for await (const row of seedRows(CLOSES_SEED_FILE, CLOSES_SEED_HEADER, closeSeedRowOf)) {
    if (!row) continue
    if (currentTicker !== null && row.ticker !== currentTicker) {
      yield* emitTickerAdditions(currentTicker)
    }
    if (row.ticker !== currentTicker) {
      while (pendingIndex < pendingNewTickers.length && pendingNewTickers[pendingIndex]! < row.ticker) {
        yield* emitTickerAdditions(pendingNewTickers[pendingIndex]!)
        pendingIndex++
      }
      currentTicker = row.ticker
    }
    yield `${closeSeedLine(row.ticker, row.date, formatDecimal(row.close), formatVolume(row.financialVolume))}\n`
  }

  if (currentTicker !== null) {
    yield* emitTickerAdditions(currentTicker)
  }
  while (pendingIndex < pendingNewTickers.length) {
    yield* emitTickerAdditions(pendingNewTickers[pendingIndex]!)
    pendingIndex++
  }
}

async function main(): Promise<void> {
  const today = brazilMarketDateOf(new Date())
  const targetDate = isWeekday(today) ? lastWeekdayOnOrBefore(addDays(today, -1)) : lastWeekdayOnOrBefore(today)
  const maxDate = await currentMaxSeedDate()
  const missingDays = weekdaysBetween(maxDate, targetDate)

  if (missingDays.length === 0) {
    console.log(`Seed já está atualizada até ${maxDate}`)
    return
  }

  console.log(`Buscando COTAHIST da B3 para ${missingDays.length} dias úteis (${missingDays[0]} até ${missingDays.at(-1)})...`)
  const fetched = await fetchMissingCloses(missingDays)
  if (fetched.rows === 0) {
    console.log(`Nenhum pregão novo encontrado após ${maxDate}`)
    return
  }

  const tempFile = `${CLOSES_SEED_FILE}.tmp`
  await pipeline(mergedSeedLines(fetched.byTicker), createGzip({ level: 9 }), createWriteStream(tempFile))
  await rename(tempFile, CLOSES_SEED_FILE)
  console.log(
    `Seed atualizada em ${CLOSES_SEED_FILE}: +${fetched.rows} fechamentos (${fetched.sessions} pregões, ${fetched.byTicker.size} ações) até ${fetched.lastDate}`,
  )
}

void main().catch((error: unknown) => {
  console.error('Falha ao sincronizar COTAHIST na seed:', error instanceof Error ? error.message : String(error))
  process.exit(1)
})
