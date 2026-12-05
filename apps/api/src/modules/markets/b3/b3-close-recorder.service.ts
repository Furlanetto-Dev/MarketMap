import { Inject, Injectable, Logger, OnApplicationBootstrap, Optional } from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import type { Fetcher } from '@/common/http/provider-http'
import { defaultFetcher, messageOf } from '@/common/http/provider-http'
import { addDays, brazilMarketDateOf, isWeekday, lastWeekdayOnOrBefore } from '@/common/time/dates'
import { isAfterDailyClose } from '@/common/time/market-hours'
import { EnvService } from '@/config/env.service'
import { fetchCotahistDaily } from '@/modules/markets/b3/b3-cotahist.client'
import { B3HeatmapService } from '@/modules/markets/b3/b3-heatmap.service'
import { B3HistoryRepository } from '@/modules/markets/b3/b3-history.repository'
import type { DailyCloseWriter } from '@/modules/markets/b3/b3.types'

export const B3_COTAHIST_FETCHER = Symbol('B3_COTAHIST_FETCHER')

const CHECK_INTERVAL_MS = 15 * 60_000
const MAX_BACKFILL_WEEKDAYS = 45

function latestCompletedTradingDay(today: string): string {
  return isWeekday(today) ? lastWeekdayOnOrBefore(addDays(today, -1)) : lastWeekdayOnOrBefore(today)
}

function missingWeekdays(afterIsoDate: string, upToIsoDate: string): string[] {
  const days: string[] = []
  for (let day = addDays(afterIsoDate, 1); day <= upToIsoDate; day = addDays(day, 1)) {
    if (isWeekday(day)) days.push(day)
  }
  return days.length > MAX_BACKFILL_WEEKDAYS ? days.slice(-MAX_BACKFILL_WEEKDAYS) : days
}

@Injectable()
export class B3CloseRecorderService implements OnApplicationBootstrap {
  private readonly logger = new Logger(B3CloseRecorderService.name)
  private readonly cotahistFetcher: Fetcher
  private recordedDay: string | null = null
  private backfilledUpToDay: string | null = null
  private inFlight = false

  constructor(
    @Inject(EnvService) private readonly env: EnvService,
    @Inject(B3HeatmapService) private readonly heatmap: B3HeatmapService,
    @Inject(B3HistoryRepository) private readonly writer: B3HistoryRepository | DailyCloseWriter,
    @Optional() @Inject(B3_COTAHIST_FETCHER) cotahistFetcher?: Fetcher,
  ) {
    this.cotahistFetcher = cotahistFetcher ?? defaultFetcher()
  }

  private get isActive(): boolean {
    const writerAvailable = 'isAvailable' in this.writer ? this.writer.isAvailable : true
    return this.env.nodeEnv !== 'test' && !this.env.fakeQuotes && writerAvailable
  }

  onApplicationBootstrap(): void {
    if (!this.isActive) return
    void this.tick()
  }

  @Interval('b3-close-recorder', CHECK_INTERVAL_MS)
  async tick(): Promise<void> {
    if (!this.isActive || this.inFlight) return
    this.inFlight = true
    const now = new Date()
    try {
      try {
        await this.backfillMissingSessions(now)
      } catch (error) {
        this.logger.error(`Backfill COTAHIST falhou: ${messageOf(error)}`)
      }
      try {
        await this.recordIfDue(now)
      } catch (error) {
        this.logger.error(`Fechamento do dia não foi gravado: ${messageOf(error)}`)
      }
    } finally {
      this.inFlight = false
    }
  }

  async backfillMissingSessions(instant: Date): Promise<number> {
    const expectedLatest = latestCompletedTradingDay(brazilMarketDateOf(instant))
    if (this.backfilledUpToDay === expectedLatest) return 0

    const latestRecorded = await this.writer.latestRecordedDate()
    if (!latestRecorded) return 0
    if (latestRecorded >= expectedLatest) {
      this.backfilledUpToDay = expectedLatest
      return 0
    }

    const days = missingWeekdays(latestRecorded, expectedLatest)
    let recordedSessions = 0
    let firstRecorded: string | null = null
    let lastRecorded: string | null = null
    let hadFailure = false

    for (const day of days) {
      try {
        const closes = await fetchCotahistDaily(this.cotahistFetcher, day)
        if (!closes || closes.length === 0) continue
        await this.writer.recordCloses(day, closes, 'cotahist')
        recordedSessions++
        firstRecorded ??= day
        lastRecorded = day
      } catch (error) {
        hadFailure = true
        this.logger.warn(`Backfill COTAHIST pulou ${day}: ${messageOf(error)}`)
      }
    }

    if (recordedSessions > 0) {
      const readjusted = await this.writer.readjustRecentJumps(expectedLatest)
      this.logger.log(
        `Backfill COTAHIST: ${recordedSessions} pregões preenchidos (${firstRecorded}..${lastRecorded})${readjusted > 0 ? `; histórico reajustado em ${readjusted} ações` : ''}`,
      )
    }

    if (!hadFailure) this.backfilledUpToDay = expectedLatest
    return recordedSessions
  }

  async recordIfDue(instant: Date): Promise<boolean> {
    const today = brazilMarketDateOf(instant)
    if (this.recordedDay === today || !isAfterDailyClose(instant)) return false
    const quotes = await this.heatmap.marketSource.fetchQuotes()
    await this.writer.recordCloses(
      today,
      [...quotes].map(([ticker, quote]) => ({
        ticker,
        close: quote.price,
        financialVolume: quote.financialVolume > 0 ? quote.financialVolume : null,
      })),
      'brapi',
    )
    this.recordedDay = today
    const readjusted = await this.writer.readjustRecentJumps(today)
    this.logger.log(
      `Fechamento de ${today} gravado para ${quotes.size} ações${readjusted > 0 ? `; histórico reajustado em ${readjusted} por desdobramento ou grupamento` : ''}`,
    )
    return true
  }
}
