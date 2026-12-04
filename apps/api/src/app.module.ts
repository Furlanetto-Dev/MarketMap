import { Module } from '@nestjs/common'
import type { DynamicModule } from '@nestjs/common'
import { APP_FILTER, APP_GUARD } from '@nestjs/core'
import { ScheduleModule } from '@nestjs/schedule'
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler'
import { ApiExceptionFilter } from './common/filters/api-exception.filter'
import { EnvModule } from './config/env.module'
import { EnvService } from './config/env.service'
import { DatabaseModule } from './database/database.module'
import { AnalyticsModule } from './modules/analytics/analytics.module'
import { DiscordModule } from './modules/discord/discord.module'
import { HealthModule } from './modules/health/health.module'
import { MarketsModule } from './modules/markets/markets.module'
import { VisitorsModule } from './modules/visitors/visitors.module'

@Module({})
export class AppModule {
  static forRoot(envOverrides?: Partial<Record<string, string | undefined>>): DynamicModule {
    return {
      module: AppModule,
      imports: [
        EnvModule.forRoot(envOverrides),
        ScheduleModule.forRoot(),
        ThrottlerModule.forRootAsync({
          inject: [EnvService],
          useFactory: (env: EnvService) => [
            {
              ttl: env.throttle.ttlMs,
              limit: env.throttle.limit,
            },
          ],
        }),
        DatabaseModule,
        AnalyticsModule,
        VisitorsModule,
        DiscordModule,
        MarketsModule,
        HealthModule,
      ],
      providers: [
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_FILTER, useClass: ApiExceptionFilter },
      ],
    }
  }
}
