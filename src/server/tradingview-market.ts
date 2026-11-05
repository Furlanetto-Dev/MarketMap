import { locateStock } from '../shared/heatmap'
import type { HeatmapSector, HeatmapSnapshot, HistoryPoint, HistoryRange, StockHistory } from '../shared/heatmap'
import { MARKET_INFO, isUsUniverse, universeInfo } from '../shared/universes'
import type { Currency, Universe } from '../shared/universes'
import { addYears, usMarketDateOf } from './dates'
import { defaultFetcher, messageOf } from './http'
import type { Fetcher } from './http'
import { isWithinUsTradingWindow } from './market-hours'
import { NASDAQ_PROVIDER, fetchNasdaqDailyCloses } from './nasdaq-history'
import { stockHistoryFromCloses } from './price-history'
import { createRefreshingCache } from './refreshing-cache'
import { TRADINGVIEW_PROVIDER, fetchTradingViewSectors, scanTargetFor } from './tradingview'
import type { ScanResult, ScanTarget } from './tradingview'
import { createMemoryUsCloseStore } from './us-closes'
import type { UsCloseStore } from './us-closes'

const SNAPSHOT_TTL_IN_SESSION_MS = 50_000
const SNAPSHOT_TTL_OFF_SESSION_MS = 30 * 60_000
const SNAPSHOT_TTL_QUIET_MARKET_MS = 10 * 60_000
const RETRY_AFTER_FAILURE_MS = 30_000
const HISTORY_YEARS = 10
const REWRITTEN_CLOSE_TOLERANCE = 0.005
const DEFAULT_CURRENCY = 'USD'

export type UpstreamReport = { provider: string; universe: Universe; ticker: string | null; ms: number; rows: number; error: string | null }

export type TradingViewMarket = {
  snapshot(universe: Universe): Promise<HeatmapSnapshot>
  history(universe: Universe, ticker: string, range: HistoryRange): Promise<StockHistory | null>
}

export type TradingViewMarketOptions = {
  fetch?: Fetcher
  now?: () => Date
  isTradingWindow?: (instant: Date) => boolean
  onUpstream?: (report: UpstreamReport) => void
  closes?: UsCloseStore
}

function stockCountOf(sectors: HeatmapSector[]): number {
  return sectors.reduce((total, sector) => total + sector.stocks.length, 0)
}

function pricesFingerprintOf(sectors: HeatmapSector[]): number {
  return sectors.reduce((total, sector) => total + sector.stocks.reduce((sum, stock) => sum + stock.price + (stock.changes['1d']?.percent ?? 0), 0), 0)
}

function hasRewrittenPast(lastStored: HistoryPoint, fetched: HistoryPoint[]): boolean {
  const overlap = fetched.find((point) => point.date === lastStored.date)
  return overlap !== undefined && Math.abs(overlap.close / lastStored.close - 1) > REWRITTEN_CLOSE_TOLERANCE
}

function fallbackCurrencyOf(universe: Universe): Currency {
  return MARKET_INFO[universeInfo(universe).market]?.currency || DEFAULT_CURRENCY
}

export function createTradingViewMarket({
  fetch: fetcher = defaultFetcher(),
  now = () => new Date(),
  isTradingWindow = isWithinUsTradingWindow,
  onUpstream = () => undefined,
  closes = createMemoryUsCloseStore(),
}: TradingViewMarketOptions = {}): TradingViewMarket {
  const syncsInFlight = new Map<string, Promise<HistoryPoint[]>>()
  const snapshots = new Map<Universe, () => Promise<HeatmapSnapshot>>()
  const lastFingerprints = new Map<Universe, number>()
  const quietUniverses = new Set<Universe>()

  async function measured<T>(provider: string, universe: Universe, ticker: string | null, task: () => Promise<T>, rowsOf: (value: T) => number): Promise<T> {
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

  function rememberWhetherPricesMoved(universe: Universe, sectors: HeatmapSector[]) {
    const fingerprint = pricesFingerprintOf(sectors)
    if (lastFingerprints.get(universe) === fingerprint) quietUniverses.add(universe)
    else quietUniverses.delete(universe)
    lastFingerprints.set(universe, fingerprint)
  }

  async function loadSnapshot(universe: Universe, target: ScanTarget, instant: Date): Promise<HeatmapSnapshot> {
    const fetchScan = () => fetchTradingViewSectors(fetcher, target, fallbackCurrencyOf(universe))
    const { sectors, currency } = await measured(TRADINGVIEW_PROVIDER, universe, null, fetchScan, (result: ScanResult) => stockCountOf(result.sectors))
    if (sectors.length === 0) throw new Error(`${universe}: nenhuma ação veio com cotação`)
    rememberWhetherPricesMoved(universe, sectors)
    return {
      universe,
      source: 'tradingview',
      currency,
      fetchedAt: instant.toISOString(),
      historyAvailable: true,
      chartAvailable: isUsUniverse(universe),
      sectors,
    }
  }

  function snapshotTtl(universe: Universe, instant: Date): number {
    if (isUsUniverse(universe)) return isTradingWindow(instant) ? SNAPSHOT_TTL_IN_SESSION_MS : SNAPSHOT_TTL_OFF_SESSION_MS
    return quietUniverses.has(universe) ? SNAPSHOT_TTL_QUIET_MARKET_MS : SNAPSHOT_TTL_IN_SESSION_MS
  }

  function snapshot(universe: Universe): Promise<HeatmapSnapshot> {
    const cached = snapshots.get(universe)
    if (cached) return cached()
    const target = scanTargetFor(universe)
    if (!target) return Promise.reject(new Error(`fonte desconhecida: ${universe}`))
    const current = createRefreshingCache({
      label: `Cotações de ${universe}`,
      load: (instant) => loadSnapshot(universe, target, instant),
      ttlMs: (instant) => snapshotTtl(universe, instant),
      retryAfterFailureMs: RETRY_AFTER_FAILURE_MS,
      now,
    })
    snapshots.set(universe, current)
    return current()
  }

  async function syncCloses(universe: Universe, ticker: string, today: string): Promise<HistoryPoint[]> {
    const stored = await closes.closes(ticker)
    const fetchSince = (from: string) =>
      measured(NASDAQ_PROVIDER, universe, ticker, () => fetchNasdaqDailyCloses(fetcher, ticker, { from, to: today }), (points) => points.length)
    const replaceAll = async () => {
      const everything = await fetchSince(addYears(today, -HISTORY_YEARS))
      await closes.save(ticker, everything, { syncedOn: today, replaceAll: true })
      return everything
    }
    const lastStored = stored.at(-1)
    try {
      if (!lastStored) return await replaceAll()
      const recent = await fetchSince(lastStored.date)
      if (hasRewrittenPast(lastStored, recent)) return await replaceAll()
      const newDays = recent.filter((point) => point.date > lastStored.date)
      await closes.save(ticker, newDays, { syncedOn: today, replaceAll: false })
      return [...stored, ...newDays]
    } catch (error) {
      if (!lastStored) throw error
      console.error(`Histórico de ${ticker} não atualizou, segue o salvo: ${messageOf(error)}`)
      return stored
    }
  }

  async function dailyCloses(universe: Universe, ticker: string, today: string): Promise<HistoryPoint[]> {
    if ((await closes.lastSyncedOn(ticker)) === today) return closes.closes(ticker)
    const inFlight = syncsInFlight.get(ticker)
    if (inFlight) return inFlight
    const sync = syncCloses(universe, ticker, today).finally(() => syncsInFlight.delete(ticker))
    syncsInFlight.set(ticker, sync)
    return sync
  }

  return {
    snapshot,
    async history(universe, ticker, range) {
      if (!isUsUniverse(universe)) throw new Error('gráfico ainda indisponível para esta bolsa')
      const located = locateStock((await snapshot(universe)).sectors, ticker)
      if (!located) return null
      const today = usMarketDateOf(now())
      return stockHistoryFromCloses(located.stock, range, await dailyCloses(universe, ticker, today), today)
    },
  }
}
