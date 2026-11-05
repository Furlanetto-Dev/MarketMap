import { locateStock } from '../shared/heatmap'
import type { HeatmapSector, HeatmapSnapshot, HistoryPoint, HistoryRange, StockHistory } from '../shared/heatmap'
import { US_UNIVERSES } from '../shared/universes'
import type { UsUniverse } from '../shared/universes'
import { usMarketDateOf } from './dates'
import { defaultFetcher, messageOf } from './http'
import type { Fetcher } from './http'
import { isWithinUsTradingWindow } from './market-hours'
import { NASDAQ_PROVIDER, fetchNasdaqDailyCloses } from './nasdaq-history'
import { stockHistoryFromCloses } from './price-history'
import { createRefreshingCache } from './refreshing-cache'
import { TRADINGVIEW_PROVIDER, fetchTradingViewSectors } from './tradingview'

const SNAPSHOT_TTL_IN_SESSION_MS = 50_000
const SNAPSHOT_TTL_OFF_SESSION_MS = 30 * 60_000
const RETRY_AFTER_FAILURE_MS = 30_000
const HISTORY_TTL_MS = 6 * 60 * 60_000
const MAX_CACHED_HISTORIES = 400

export type UpstreamReport = { provider: string; universe: UsUniverse; ticker: string | null; ms: number; rows: number; error: string | null }

export type UsMarket = {
  snapshot(universe: UsUniverse): Promise<HeatmapSnapshot>
  history(universe: UsUniverse, ticker: string, range: HistoryRange): Promise<StockHistory | null>
}

export type UsMarketOptions = {
  fetch?: Fetcher
  now?: () => Date
  isTradingWindow?: (instant: Date) => boolean
  onUpstream?: (report: UpstreamReport) => void
}

type CachedCloses = { day: string; at: number; closes: Promise<HistoryPoint[]> }

function stockCountOf(sectors: HeatmapSector[]): number {
  return sectors.reduce((total, sector) => total + sector.stocks.length, 0)
}

export function createUsMarket({
  fetch: fetcher = defaultFetcher(),
  now = () => new Date(),
  isTradingWindow = isWithinUsTradingWindow,
  onUpstream = () => undefined,
}: UsMarketOptions = {}): UsMarket {
  const histories = new Map<string, CachedCloses>()

  async function measured<T>(provider: string, universe: UsUniverse, ticker: string | null, task: () => Promise<T>, rowsOf: (value: T) => number): Promise<T> {
    const startedAt = performance.now()
    const report = (rows: number, error: string | null) => onUpstream({ provider, universe, ticker, ms: Math.round(performance.now() - startedAt), rows, error })
    try {
      const value = await task()
      report(rowsOf(value), null)
      return value
    } catch (error) {
      report(0, messageOf(error))
      throw error
    }
  }

  async function loadSnapshot(universe: UsUniverse, instant: Date): Promise<HeatmapSnapshot> {
    const sectors = await measured(TRADINGVIEW_PROVIDER, universe, null, () => fetchTradingViewSectors(fetcher, universe), stockCountOf)
    if (sectors.length === 0) throw new Error(`${universe}: nenhuma ação veio com cotação`)
    return { universe, source: 'tradingview', currency: 'USD', fetchedAt: instant.toISOString(), historyAvailable: true, sectors }
  }

  const snapshots = new Map(
    US_UNIVERSES.map((universe) => [
      universe,
      createRefreshingCache({
        label: `Cotações de ${universe}`,
        load: (instant) => loadSnapshot(universe, instant),
        ttlMs: (instant) => (isTradingWindow(instant) ? SNAPSHOT_TTL_IN_SESSION_MS : SNAPSHOT_TTL_OFF_SESSION_MS),
        retryAfterFailureMs: RETRY_AFTER_FAILURE_MS,
        now,
      }),
    ]),
  )

  function snapshot(universe: UsUniverse): Promise<HeatmapSnapshot> {
    const current = snapshots.get(universe)
    if (!current) return Promise.reject(new Error(`fonte desconhecida: ${universe}`))
    return current()
  }

  function forgetOldestHistories() {
    for (const ticker of histories.keys()) {
      if (histories.size <= MAX_CACHED_HISTORIES) return
      histories.delete(ticker)
    }
  }

  function dailyCloses(universe: UsUniverse, ticker: string, instant: Date): Promise<HistoryPoint[]> {
    const day = usMarketDateOf(instant)
    const cached = histories.get(ticker)
    if (cached && cached.day === day && instant.getTime() - cached.at < HISTORY_TTL_MS) return cached.closes
    const closes = measured(NASDAQ_PROVIDER, universe, ticker, () => fetchNasdaqDailyCloses(fetcher, ticker, day), (points) => points.length)
    histories.delete(ticker)
    histories.set(ticker, { day, at: instant.getTime(), closes })
    closes.catch(() => {
      if (histories.get(ticker)?.closes === closes) histories.delete(ticker)
    })
    forgetOldestHistories()
    return closes
  }

  return {
    snapshot,
    async history(universe, ticker, range) {
      const located = locateStock((await snapshot(universe)).sectors, ticker)
      if (!located) return null
      const instant = now()
      return stockHistoryFromCloses(located.stock, range, await dailyCloses(universe, ticker, instant), usMarketDateOf(instant))
    },
  }
}
