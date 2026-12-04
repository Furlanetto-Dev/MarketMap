import { Module } from '@nestjs/common'
import { B3CloseRecorderService } from './b3/b3-close-recorder.service'
import { B3HeatmapService } from './b3/b3-heatmap.service'
import { B3HistoryRepository } from './b3/b3-history.repository'
import { GlobalMarketService } from './global/global-market.service'
import { UsClosesRepository } from './global/us-closes.repository'
import { MarketsController } from './markets.controller'
import { MarketsService } from './markets.service'

@Module({
  controllers: [MarketsController],
  providers: [
    B3HistoryRepository,
    B3HeatmapService,
    B3CloseRecorderService,
    UsClosesRepository,
    GlobalMarketService,
    MarketsService,
  ],
  exports: [MarketsService],
})
export class MarketsModule {}
