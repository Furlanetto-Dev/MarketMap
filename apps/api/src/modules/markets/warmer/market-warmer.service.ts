import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy, Optional } from '@nestjs/common'
import { setTimeout as delay } from 'node:timers/promises'
import type { Universe } from '@hypeinvest/contracts'
import { messageOf } from '@/common/http/provider-http'
import { EnvService } from '@/config/env.service'
import { AnalyticsService } from '@/modules/analytics/analytics.service'
import { MarketsService } from '@/modules/markets/markets.service'
import { UniversePopularityTracker } from '@/modules/markets/warmer/universe-popularity'

export const MARKET_WARMER_OPTIONS = Symbol('MARKET_WARMER_OPTIONS')

const POPULARITY_SYNC_INTERVAL_MS = 15 * 60_000
const POPULARITY_LOOKBACK_DAYS = 7
const DEFAULT_STAGGER_MS = 400

export type MarketWarmerOptions = {
  staggerMs?: number
  popularitySyncIntervalMs?: number
  now?: () => number
}

export type WarmCycleReport = {
  targets: Universe[]
  warmed: Universe[]
  failed: Universe[]
}

@Injectable()
export class MarketWarmerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MarketWarmerService.name)
  private readonly staggerMs: number
  private readonly popularitySyncIntervalMs: number
  private readonly now: () => number

  private timer: ReturnType<typeof setInterval> | null = null
  private inFlight = false
  private stopped = false
  private lastPopularitySyncAt: number | null = null
  private hasLoggedInitialWarm = false

  constructor(
    @Inject(EnvService) private readonly env: EnvService,
    @Inject(MarketsService) private readonly markets: MarketsService,
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
    @Inject(UniversePopularityTracker) private readonly popularity: UniversePopularityTracker,
    @Optional() @Inject(MARKET_WARMER_OPTIONS) options?: MarketWarmerOptions,
  ) {
    this.staggerMs = options?.staggerMs ?? DEFAULT_STAGGER_MS
    this.popularitySyncIntervalMs = options?.popularitySyncIntervalMs ?? POPULARITY_SYNC_INTERVAL_MS
    this.now = options?.now ?? (() => Date.now())
  }

  private get isActive(): boolean {
    return this.env.nodeEnv !== 'test' && !this.env.fakeQuotes && this.env.warmer.topUniverses > 0
  }

  onApplicationBootstrap(): void {
    if (!this.isActive) return
    void this.runCycle()
    this.timer = setInterval(() => {
      void this.runCycle()
    }, this.env.warmer.intervalMs)
    this.timer.unref?.()
  }

  onModuleDestroy(): void {
    this.stopped = true
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private async syncPopularityIfDue(): Promise<void> {
    const currentMs = this.now()
    if (this.lastPopularitySyncAt !== null && currentMs - this.lastPopularitySyncAt < this.popularitySyncIntervalMs) {
      return
    }
    this.lastPopularitySyncAt = currentMs
    const rows = await this.analytics.topHeatmapUniverses({
      days: POPULARITY_LOOKBACK_DAYS,
      limit: Math.max(20, this.env.warmer.topUniverses * 3),
    })
    if (rows.length > 0) this.popularity.setHistoricalCounts(rows)
  }

  async runCycle(): Promise<WarmCycleReport> {
    if (this.inFlight || this.stopped || this.env.warmer.topUniverses <= 0) {
      return { targets: [], warmed: [], failed: [] }
    }

    this.inFlight = true
    const warmed: Universe[] = []
    const failed: Universe[] = []
    let targets: Universe[] = []

    try {
      await this.syncPopularityIfDue()
      targets = this.popularity.top(this.env.warmer.topUniverses)

      for (let index = 0; index < targets.length; index++) {
        if (this.stopped) break
        const universe = targets[index]!
        try {
          await this.markets.warmHeatmap(universe)
          warmed.push(universe)
        } catch (error) {
          failed.push(universe)
          this.logger.warn(`Warmer falhou ao atualizar ${universe}: ${messageOf(error)}`)
        }
        if (this.staggerMs > 0 && index + 1 < targets.length && !this.stopped) {
          await delay(this.staggerMs)
        }
      }

      if (!this.hasLoggedInitialWarm && targets.length > 0) {
        this.hasLoggedInitialWarm = true
        this.logger.log(
          `Warmer inicial: ${warmed.length}/${targets.length} mercados prontos (${targets.join(', ')})`,
        )
      }
    } finally {
      this.inFlight = false
    }

    return { targets, warmed, failed }
  }
}
