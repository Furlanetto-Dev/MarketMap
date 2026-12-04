import { Global, Module } from '@nestjs/common'
import { AnalyticsController } from '@/modules/analytics/analytics.controller'
import { AnalyticsService } from '@/modules/analytics/analytics.service'

@Global()
@Module({
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
  exports: [AnalyticsService],
})
export class AnalyticsModule {}
