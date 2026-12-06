import { Module } from '@nestjs/common'
import { B3CloseRecorderService } from '@/modules/markets/b3/b3-close-recorder.service'
import { B3HeatmapService } from '@/modules/markets/b3/b3-heatmap.service'
import { B3HistoryRepository } from '@/modules/markets/b3/b3-history.repository'
import { HeatmapEmbedService } from '@/modules/markets/embed/heatmap-embed.service'
import { GlobalMarketService } from '@/modules/markets/global/global-market.service'
import { UsClosesRepository } from '@/modules/markets/global/us-closes.repository'
import { MarketsController } from '@/modules/markets/markets.controller'
import { MarketsService } from '@/modules/markets/markets.service'
import { MarketWarmerService } from '@/modules/markets/warmer/market-warmer.service'
import { UniversePopularityTracker } from '@/modules/markets/warmer/universe-popularity'

@Module({
  controllers: [MarketsController],
  providers: [
    B3HistoryRepository,
    B3HeatmapService,
    B3CloseRecorderService,
    UsClosesRepository,
    GlobalMarketService,
    UniversePopularityTracker,
    MarketsService,
    HeatmapEmbedService,
    MarketWarmerService,
  ],
  exports: [MarketsService],
})
export class MarketsModule {}
