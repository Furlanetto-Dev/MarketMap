import { Inject, Injectable, Logger, Optional } from '@nestjs/common'
import { MARKET_INFO, isUsUniverse, locateStock, universeInfo } from '@hypeinvest/contracts'
import type { Currency, HeatmapSector, HeatmapSnapshot, HistoryPoint, HistoryRange, StockHistory, Universe } from '@hypeinvest/contracts'
import { createRefreshingCache } from '@/common/cache/refreshing-cache'
import type { CacheReadOptions } from '@/common/cache/refreshing-cache'
import type { Fetcher } from '@/common/http/provider-http'
import { defaultFetcher, messageOf } from '@/common/http/provider-http'
import { addYears, usMarketDateOf } from '@/common/time/dates'
import { isWithinUsTradingWindow } from '@/common/time/market-hours'
import { AnalyticsService } from '@/modules/analytics/analytics.service'
import { stockHistoryFromCloses } from '@/modules/markets/shared/price-history'
import { NASDAQ_PROVIDER, fetchNasdaqDailyCloses } from '@/modules/markets/global/nasdaq-history.client'
import { TRADINGVIEW_PROVIDER, fetchTradingViewSectors, scanTargetFor } from '@/modules/markets/global/tradingview.client'
import type { ScanResult, ScanTarget } from '@/modules/markets/global/tradingview.client'
import { UsClosesRepository } from '@/modules/markets/global/us-closes.repository'
import { US_CLOSE_STORE, createMemoryUsCloseStore } from '@/modules/markets/global/us-closes.store'
import type { UsCloseStore } from '@/modules/markets/global/us-closes.store'

export const GLOBAL_MARKET_FETCHER = Symbol('GLOBAL_MARKET_FETCHER')

const SNAPSHOT_TTL_IN_SESSION_MS = 50_000
const SNAPSHOT_TTL_OFF_SESSION_MS = 30 * 60_000
const SNAPSHOT_TTL_QUIET_MARKET_MS = 10 * 60_000
const RETRY_AFTER_FAILURE_MS = 30_000
const HISTORY_YEARS = 10
const REWRITTEN_CLOSE_TOLERANCE = 0.005
const DEFAULT_CURRENCY = 'USD'

function stockCountOf(sectors: HeatmapSector[]): number {
  return sectors.reduce((total, sector) => total + sector.stocks.length, 0)
}

function pricesFingerprintOf(sectors: HeatmapSector[]): number {
  return sectors.reduce(
    (total, sector) => total + sector.stocks.reduce((sum, stock) => sum + stock.price + (stock.changes['1d']?.percent ?? 0), 0),
    0,
  )
}

function hasRewrittenPast(lastStored: HistoryPoint, fetched: HistoryPoint[]): boolean {
  const overlap = fetched.find((point) => point.date === lastStored.date)
  return overlap !== undefined && Math.abs(overlap.close / lastStored.close - 1) > REWRITTEN_CLOSE_TOLERANCE
}

function fallbackCurrencyOf(universe: Universe): Currency {
  return MARKET_INFO[universeInfo(universe).market]?.currency || DEFAULT_CURRENCY
}

@Injectable()
export class GlobalMarketService {
  private readonly logger = new Logger(GlobalMarketService.name)
  private readonly fetcher: Fetcher
  private readonly closes: UsCloseStore
  private readonly now: () => Date = () => new Date()
  private readonly isTradingWindow: (instant: Date) => boolean = isWithinUsTradingWindow

  private readonly syncsInFlight = new Map<string, Promise<HistoryPoint[]>>()
  private readonly snapshots = new Map<Universe, (options?: CacheReadOptions) => Promise<HeatmapSnapshot>>()
  private readonly lastFingerprints = new Map<Universe, number>()
  private readonly quietUniverses = new Set<Universe>()

  constructor(
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
    @Inject(UsClosesRepository) repo: UsClosesRepository,
    @Optional() @Inject(GLOBAL_MARKET_FETCHER) customFetcher?: Fetcher,
    @Optional() @Inject(US_CLOSE_STORE) customCloses?: UsCloseStore,
  ) {
    this.fetcher = customFetcher ?? defaultFetcher()
    this.closes = customCloses ?? (repo.isAvailable ? repo : createMemoryUsCloseStore())
  }

  private async measured<T>(
    provider: string,
    universe: Universe,
    ticker: string | null,
    task: () => Promise<T>,
    rowsOf: (value: T) => number,
  ): Promise<T> {
    const startedAt = performance.now()
    const report = (rows: number, error: string | null) =>
      this.analytics.recordUpstream({ provider, universe, ticker, ms: Math.round(performance.now() - startedAt), rows, error }, this.now())
    try {
      const value = await task()
      report(rowsOf(value), null)
      return value
    } catch (error) {
      report(0, messageOf(error))
      throw error
    }
  }

  private rememberWhetherPricesMoved(universe: Universe, sectors: HeatmapSector[]) {
    const fingerprint = pricesFingerprintOf(sectors)
    if (this.lastFingerprints.get(universe) === fingerprint) this.quietUniverses.add(universe)
    else this.quietUniverses.delete(universe)
    this.lastFingerprints.set(universe, fingerprint)
  }

  private async loadSnapshot(universe: Universe, target: ScanTarget, instant: Date): Promise<HeatmapSnapshot> {
    const fetchScan = () => fetchTradingViewSectors(this.fetcher, target, fallbackCurrencyOf(universe))
    const { sectors, currency } = await this.measured(
      TRADINGVIEW_PROVIDER,
      universe,
      null,
      fetchScan,
      (result: ScanResult) => stockCountOf(result.sectors),
    )
    if (sectors.length === 0) throw new Error(`${universe}: nenhuma ação veio com cotação`)
    this.rememberWhetherPricesMoved(universe, sectors)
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

  private snapshotTtl(universe: Universe, instant: Date): number {
    if (isUsUniverse(universe)) return this.isTradingWindow(instant) ? SNAPSHOT_TTL_IN_SESSION_MS : SNAPSHOT_TTL_OFF_SESSION_MS
    return this.quietUniverses.has(universe) ? SNAPSHOT_TTL_QUIET_MARKET_MS : SNAPSHOT_TTL_IN_SESSION_MS
  }

  snapshot(universe: Universe, options?: CacheReadOptions): Promise<HeatmapSnapshot> {
    const cached = this.snapshots.get(universe)
    if (cached) return cached(options)
    const target = scanTargetFor(universe)
    if (!target) return Promise.reject(new Error(`fonte desconhecida: ${universe}`))
    const current = createRefreshingCache({
      label: `Cotações de ${universe}`,
      load: (instant) => this.loadSnapshot(universe, target, instant),
      ttlMs: (instant) => this.snapshotTtl(universe, instant),
      retryAfterFailureMs: RETRY_AFTER_FAILURE_MS,
      now: this.now,
      logger: this.logger,
    })
    this.snapshots.set(universe, current)
    return current(options)
  }

  private async syncCloses(universe: Universe, ticker: string, today: string): Promise<HistoryPoint[]> {
    const stored = await this.closes.closes(ticker)
    const fetchSince = (from: string) =>
      this.measured(
        NASDAQ_PROVIDER,
        universe,
        ticker,
        () => fetchNasdaqDailyCloses(this.fetcher, ticker, { from, to: today }),
        (points) => points.length,
      )
    const replaceAll = async () => {
      const everything = await fetchSince(addYears(today, -HISTORY_YEARS))
      await this.closes.save(ticker, everything, { syncedOn: today, replaceAll: true })
      return everything
    }
    const lastStored = stored.at(-1)
    try {
      if (!lastStored) return await replaceAll()
      const recent = await fetchSince(lastStored.date)
      if (hasRewrittenPast(lastStored, recent)) return await replaceAll()
      const newDays = recent.filter((point) => point.date > lastStored.date)
      await this.closes.save(ticker, newDays, { syncedOn: today, replaceAll: false })
      return [...stored, ...newDays]
    } catch (error) {
      if (!lastStored) throw error
      this.logger.error(`Histórico de ${ticker} não atualizou, segue o salvo: ${messageOf(error)}`)
      return stored
    }
  }

  private async dailyCloses(universe: Universe, ticker: string, today: string): Promise<HistoryPoint[]> {
    if ((await this.closes.lastSyncedOn(ticker)) === today) return this.closes.closes(ticker)
    const inFlight = this.syncsInFlight.get(ticker)
    if (inFlight) return inFlight
    const sync = this.syncCloses(universe, ticker, today).finally(() => this.syncsInFlight.delete(ticker))
    this.syncsInFlight.set(ticker, sync)
    return sync
  }

  async history(universe: Universe, ticker: string, range: HistoryRange): Promise<StockHistory | null> {
    if (!isUsUniverse(universe)) throw new Error('gráfico ainda indisponível para esta bolsa')
    const located = locateStock((await this.snapshot(universe)).sectors, ticker)
    if (!located) return null
    const today = usMarketDateOf(this.now())
    return stockHistoryFromCloses(located.stock, range, await this.dailyCloses(universe, ticker, today), today)
  }
}
