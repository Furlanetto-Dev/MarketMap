import { Inject, Injectable, Logger, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common'
import { isB3Universe, locateStock, universeInfo } from '@hypeinvest/contracts'
import type { B3Universe, HeatmapSnapshot, HistoryRange, StockHistory, Universe } from '@hypeinvest/contracts'
import type { CacheReadOptions } from '@/common/cache/refreshing-cache'
import { messageOf } from '@/common/http/provider-http'
import { brazilMarketDateOf } from '@/common/time/dates'
import { B3HeatmapService } from '@/modules/markets/b3/b3-heatmap.service'
import { GlobalMarketService } from '@/modules/markets/global/global-market.service'
import { stockHistory } from '@/modules/markets/shared/price-history'
import { UniversePopularityTracker } from '@/modules/markets/warmer/universe-popularity'

function isBrazilian(universe: Universe): boolean {
  return universeInfo(universe).market === 'br'
}

@Injectable()
export class MarketsService {
  private readonly logger = new Logger(MarketsService.name)

  constructor(
    @Inject(B3HeatmapService) private readonly b3: B3HeatmapService,
    @Inject(GlobalMarketService) private readonly globalMarket: GlobalMarketService,
    @Optional() @Inject(UniversePopularityTracker) private readonly popularity?: UniversePopularityTracker,
  ) {}

  private async b3Heatmap(universe: B3Universe, options?: CacheReadOptions): Promise<HeatmapSnapshot> {
    const snapshot = await this.b3.snapshot(options)
    return {
      universe,
      source: snapshot.source,
      currency: 'BRL',
      fetchedAt: snapshot.fetchedAt,
      historyAvailable: snapshot.historyAvailable,
      chartAvailable: this.b3.priceHistory !== null,
      sectors: snapshot.universes[universe],
    }
  }

  private async globalHeatmap(universe: Universe, options?: CacheReadOptions): Promise<HeatmapSnapshot> {
    const snapshot = await this.globalMarket.snapshot(universe, options)
    return isBrazilian(universe) ? { ...snapshot, chartAvailable: this.b3.priceHistory !== null } : snapshot
  }

  private fetchHeatmap(universe: Universe, options?: CacheReadOptions): Promise<HeatmapSnapshot> {
    return isB3Universe(universe) ? this.b3Heatmap(universe, options) : this.globalHeatmap(universe, options)
  }

  private async b3StockHistory(snapshot: HeatmapSnapshot, ticker: string, range: HistoryRange): Promise<StockHistory | null> {
    const history = this.b3.priceHistory
    if (!history) throw new Error('histórico indisponível: configure DATABASE_URL')
    const located = locateStock(snapshot.sectors, ticker)
    if (!located) return null
    return stockHistory(history, located.stock, range, brazilMarketDateOf(new Date()))
  }

  async heatmap(universe: Universe): Promise<HeatmapSnapshot> {
    this.popularity?.recordAccess(universe)
    try {
      return await this.fetchHeatmap(universe)
    } catch (error) {
      this.logger.error(`Mapa de calor indisponível (${universe}): ${messageOf(error)}`)
      throw new ServiceUnavailableException('mapa de calor indisponível')
    }
  }

  async warmHeatmap(universe: Universe): Promise<HeatmapSnapshot> {
    return this.fetchHeatmap(universe, { awaitRefresh: true })
  }

  async history(universe: Universe, ticker: string, range: HistoryRange): Promise<StockHistory> {
    const normalizedTicker = ticker.toUpperCase()
    try {
      let result: StockHistory | null
      if (isB3Universe(universe)) {
        result = await this.b3StockHistory(await this.b3Heatmap(universe), normalizedTicker, range)
      } else if (isBrazilian(universe)) {
        result = await this.b3StockHistory(await this.globalMarket.snapshot(universe), normalizedTicker, range)
      } else {
        result = await this.globalMarket.history(universe, normalizedTicker, range)
      }
      if (!result) throw new NotFoundException('ação fora do mapa')
      return result
    } catch (error) {
      if (error instanceof NotFoundException) throw error
      this.logger.error(`Histórico indisponível (${universe}/${normalizedTicker}): ${messageOf(error)}`)
      throw new ServiceUnavailableException('histórico indisponível')
    }
  }
}
