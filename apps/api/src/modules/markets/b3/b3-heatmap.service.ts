import { Inject, Injectable, Logger, Optional } from '@nestjs/common'
import type { CacheReadOptions } from '@/common/cache/refreshing-cache'
import type { Fetcher } from '@/common/http/provider-http'
import { defaultFetcher, messageOf } from '@/common/http/provider-http'
import { brazilMarketDateOf } from '@/common/time/dates'
import { isWithinTradingWindow } from '@/common/time/market-hours'
import { EnvService } from '@/config/env.service'
import { buildHeatmap, heatmapTickers } from '@/modules/markets/shared/heatmap.builder'
import type { B3Snapshot } from '@/modules/markets/shared/heatmap.builder'
import { rangeBasesFor } from '@/modules/markets/shared/price-history'
import type { PriceHistory, RangeBases } from '@/modules/markets/shared/price-history'
import { B3HistoryRepository } from '@/modules/markets/b3/b3-history.repository'
import { fetchIbovespaMembers } from '@/modules/markets/b3/b3-ibovespa.client'
import type { IndexMember, MarketSource, Quote } from '@/modules/markets/b3/b3.types'
import { fetchBrapiQuotes } from '@/modules/markets/b3/brapi-quotes.client'
import { createFakeMarketSource } from '@/modules/markets/b3/fake-market'

export const B3_MARKET_SOURCE = Symbol('B3_MARKET_SOURCE')
export const B3_HISTORY_STORE = Symbol('B3_HISTORY_STORE')

const SNAPSHOT_TTL_IN_SESSION_MS = 50_000
const SNAPSHOT_TTL_OFF_SESSION_MS = 30 * 60_000
const RETRY_AFTER_FAILURE_MS = 30_000
const INDEX_MEMBERS_TTL_MS = 6 * 60 * 60_000
const PERIOD_BASES_TTL_MS = 15 * 60_000

type Timed<T> = { value: T; at: number }

export function createLiveB3Source(brapiToken: string | undefined, fetcher: Fetcher = defaultFetcher()): MarketSource {
  return {
    id: 'brapi',
    fetchIndexMembers: () => fetchIbovespaMembers(fetcher),
    fetchQuotes: () => fetchBrapiQuotes(fetcher, brapiToken),
  }
}

function isYoungerThan(entry: Timed<unknown>, maxAgeMs: number, nowMs: number): boolean {
  return nowMs - entry.at < maxAgeMs
}

function createPeriodBasesCache(history: PriceHistory) {
  let day: string | null = null
  let computedAt = 0
  let byTicker = new Map<string, RangeBases>()
  return async function basesOn(instant: Date, tickers: string[]): Promise<Map<string, RangeBases>> {
    const today = brazilMarketDateOf(instant)
    if (day !== today || instant.getTime() - computedAt >= PERIOD_BASES_TTL_MS) {
      day = today
      computedAt = instant.getTime()
      byTicker = new Map()
    }
    const missing = tickers.filter((ticker) => !byTicker.has(ticker))
    if (missing.length > 0) {
      for (const [ticker, bases] of await rangeBasesFor(history, missing, today)) byTicker.set(ticker, bases)
    }
    return byTicker
  }
}

@Injectable()
export class B3HeatmapService {
  private readonly logger = new Logger(B3HeatmapService.name)
  private readonly source: MarketSource
  private readonly history: PriceHistory | null
  private readonly isTradingWindow: (instant: Date) => boolean
  private readonly now: () => Date
  private readonly basesOn: ((instant: Date, tickers: string[]) => Promise<Map<string, RangeBases>>) | null

  private members: Timed<IndexMember[]> | null = null
  private latest: Timed<B3Snapshot> | null = null
  private lastFailureAt: number | null = null
  private inFlight: Promise<B3Snapshot> | null = null

  constructor(
    @Inject(EnvService) env: EnvService,
    @Inject(B3HistoryRepository) historyRepo: B3HistoryRepository,
    @Optional() @Inject(B3_MARKET_SOURCE) customSource?: MarketSource,
    @Optional() @Inject(B3_HISTORY_STORE) customHistory?: PriceHistory | null,
  ) {
    this.source = customSource ?? (env.fakeQuotes ? createFakeMarketSource() : createLiveB3Source(env.brapiToken))
    this.history = customHistory !== undefined ? customHistory : historyRepo.isAvailable ? historyRepo : null
    this.isTradingWindow = env.fakeQuotes ? () => true : isWithinTradingWindow
    this.now = () => new Date()
    this.basesOn = this.history ? createPeriodBasesCache(this.history) : null
  }

  get priceHistory(): PriceHistory | null {
    return this.history
  }

  get marketSource(): MarketSource {
    return this.source
  }

  private async periodBases(instant: Date, indexMembers: IndexMember[], quotes: Map<string, Quote>): Promise<Map<string, RangeBases> | null> {
    if (!this.basesOn) return null
    try {
      return await this.basesOn(instant, heatmapTickers(indexMembers, quotes))
    } catch (error) {
      this.logger.error(`Histórico indisponível nesta atualização: ${messageOf(error)}`)
      return null
    }
  }

  private async currentMembers(instant: Date): Promise<IndexMember[]> {
    if (this.members && isYoungerThan(this.members, INDEX_MEMBERS_TTL_MS, instant.getTime())) return this.members.value
    try {
      this.members = { value: await this.source.fetchIndexMembers(), at: instant.getTime() }
      return this.members.value
    } catch (error) {
      if (!this.members) throw error
      this.logger.error(`Carteira do Ibovespa não atualizou, segue a anterior: ${messageOf(error)}`)
      return this.members.value
    }
  }

  private async refresh(instant: Date): Promise<B3Snapshot> {
    const [indexMembers, quotes] = await Promise.all([this.currentMembers(instant), this.source.fetchQuotes()])
    const bases = await this.periodBases(instant, indexMembers, quotes)
    const snapshot = buildHeatmap({
      members: indexMembers,
      quotes,
      basesOf: (ticker) => bases?.get(ticker) ?? {},
      source: this.source.id,
      historyAvailable: bases !== null,
      fetchedAt: instant,
    })
    if (snapshot.universes.ibov.length === 0) throw new Error('nenhuma ação do Ibovespa veio com cotação')
    this.latest = { value: snapshot, at: instant.getTime() }
    return snapshot
  }

  private refreshOnce(instant: Date): Promise<B3Snapshot> {
    this.inFlight ??= this.refresh(instant).finally(() => {
      this.inFlight = null
    })
    return this.inFlight
  }

  private snapshotTtl(instant: Date): number {
    return this.isTradingWindow(instant) ? SNAPSHOT_TTL_IN_SESSION_MS : SNAPSHOT_TTL_OFF_SESSION_MS
  }

  private failedRecently(nowMs: number): boolean {
    return this.lastFailureAt !== null && nowMs - this.lastFailureAt < RETRY_AFTER_FAILURE_MS
  }

  async snapshot(options?: CacheReadOptions): Promise<B3Snapshot> {
    const instant = this.now()
    const nowMs = instant.getTime()
    if (this.latest && isYoungerThan(this.latest, this.snapshotTtl(instant), nowMs)) return this.latest.value
    if (this.latest && this.failedRecently(nowMs)) return this.latest.value

    if (this.latest && !options?.awaitRefresh) {
      void this.refreshOnce(instant).catch((error: unknown) => {
        this.lastFailureAt = this.now().getTime()
        this.logger.error(`Cotações não atualizaram, seguem as de ${this.latest?.value.fetchedAt ?? 'cache'}: ${messageOf(error)}`)
      })
      return this.latest.value
    }

    try {
      return await this.refreshOnce(instant)
    } catch (error) {
      this.lastFailureAt = nowMs
      if (!this.latest) throw error
      this.logger.error(`Cotações não atualizaram, seguem as de ${this.latest.value.fetchedAt}: ${messageOf(error)}`)
      return this.latest.value
    }
  }
}
