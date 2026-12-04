import { Inject, Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common'
import { Interval } from '@nestjs/schedule'
import { messageOf } from '@/common/http/provider-http'
import { brazilMarketDateOf } from '@/common/time/dates'
import { isAfterDailyClose } from '@/common/time/market-hours'
import { EnvService } from '@/config/env.service'
import { B3HeatmapService } from '@/modules/markets/b3/b3-heatmap.service'
import { B3HistoryRepository } from '@/modules/markets/b3/b3-history.repository'

const CHECK_INTERVAL_MS = 15 * 60_000

@Injectable()
export class B3CloseRecorderService implements OnApplicationBootstrap {
  private readonly logger = new Logger(B3CloseRecorderService.name)
  private recordedDay: string | null = null

  constructor(
    @Inject(EnvService) private readonly env: EnvService,
    @Inject(B3HeatmapService) private readonly heatmap: B3HeatmapService,
    @Inject(B3HistoryRepository) private readonly writer: B3HistoryRepository,
  ) {}

  private get isActive(): boolean {
    return this.env.nodeEnv !== 'test' && !this.env.fakeQuotes && this.writer.isAvailable
  }

  onApplicationBootstrap(): void {
    if (!this.isActive) return
    void this.tick()
  }

  @Interval('b3-close-recorder', CHECK_INTERVAL_MS)
  async tick(): Promise<void> {
    if (!this.isActive) return
    try {
      await this.recordIfDue(new Date())
    } catch (error) {
      this.logger.error(`Fechamento do dia não foi gravado: ${messageOf(error)}`)
    }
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
    )
    this.recordedDay = today
    const readjusted = await this.writer.readjustRecentJumps(today)
    this.logger.log(
      `Fechamento de ${today} gravado para ${quotes.size} ações${readjusted > 0 ? `; histórico reajustado em ${readjusted} por desdobramento ou grupamento` : ''}`,
    )
    return true
  }
}
