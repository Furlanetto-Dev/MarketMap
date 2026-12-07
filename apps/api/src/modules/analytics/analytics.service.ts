import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common'
import { DEFAULT_UNIVERSE, isUniverse } from '@hypeinvest/contracts'
import { messageOf } from '@/common/http/provider-http'
import { EnvService } from '@/config/env.service'
import type { EventRow, HttpRequestRow, UpstreamReport } from '@/modules/analytics/analytics.rows'
import { upstreamEventRow } from '@/modules/analytics/analytics.rows'
import { createBatchedWriter } from '@/modules/analytics/clickhouse/batched-writer'
import type { BatchedWriter } from '@/modules/analytics/clickhouse/batched-writer'
import { createClickHouseClient } from '@/modules/analytics/clickhouse/clickhouse.client'
import type { ClickHouseClient } from '@/modules/analytics/clickhouse/clickhouse.client'
import { bundledMigrations, migrateAnalytics } from '@/modules/analytics/clickhouse/clickhouse.migrator'

export const ANALYTICS_SINK = Symbol('ANALYTICS_SINK')

export type UniversePopularity = {
  universe: string
  hits: number
}

export type AnalyticsSink = {
  recordRequest(row: HttpRequestRow): void
  recordEvents(rows: EventRow[]): void
  topHeatmapUniverses?(options: { days: number; limit: number }): Promise<UniversePopularity[]>
  stop?(): Promise<void>
}

@Injectable()
export class AnalyticsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AnalyticsService.name)
  private readonly clickhouse: ClickHouseClient | null
  private readonly eventsWriter: BatchedWriter<EventRow> | null
  private readonly requestsWriter: BatchedWriter<HttpRequestRow> | null

  constructor(
    @Inject(EnvService) env: EnvService,
    @Optional() @Inject(ANALYTICS_SINK) private readonly customSink?: AnalyticsSink,
  ) {
    if (customSink || !env.clickhouse) {
      this.clickhouse = null
      this.eventsWriter = null
      this.requestsWriter = null
      return
    }
    this.clickhouse = createClickHouseClient(env.clickhouse)
    this.eventsWriter = createBatchedWriter<EventRow>((rows) => this.clickhouse!.insert('events', rows), {
      label: 'eventos',
      logger: this.logger,
    })
    this.requestsWriter = createBatchedWriter<HttpRequestRow>((rows) => this.clickhouse!.insert('http_requests', rows), {
      label: 'requisições',
      logger: this.logger,
    })
  }

  get isEnabled(): boolean {
    return this.clickhouse !== null || this.customSink !== undefined
  }

  async onModuleInit(): Promise<void> {
    if (!this.clickhouse) return
    try {
      const migrations = await bundledMigrations()
      const applied = await migrateAnalytics(this.clickhouse, migrations)
      if (applied.length > 0) this.logger.log(`Analytics: migrations aplicadas ${applied.join(', ')}`)
    } catch (error) {
      this.logger.error(`Analytics: migrations falharam (${messageOf(error)})`)
    }
  }

  recordRequest(row: HttpRequestRow): void {
    if (this.customSink) {
      this.customSink.recordRequest(row)
      return
    }
    this.requestsWriter?.write(row)
  }

  recordEvents(rows: EventRow[]): void {
    if (rows.length === 0) return
    if (this.customSink) {
      this.customSink.recordEvents(rows)
      return
    }
    if (!this.eventsWriter) return
    for (const row of rows) this.eventsWriter.write(row)
  }

  recordUpstream(report: UpstreamReport, receivedAt: Date = new Date()): void {
    this.recordEvents([upstreamEventRow(report, receivedAt)])
  }

  async topHeatmapUniverses({ days = 7, limit = 20 }: { days?: number; limit?: number } = {}): Promise<UniversePopularity[]> {
    const safeDays = Math.max(1, Math.min(90, Math.trunc(days)))
    const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit)))
    if (this.customSink) {
      return this.customSink.topHeatmapUniverses ? this.customSink.topHeatmapUniverses({ days: safeDays, limit: safeLimit }) : []
    }
    if (!this.clickhouse) return []

    try {
      const rows = await this.clickhouse.query<{ universe: string; hits: number | string }>(`
        SELECT
          coalesce(nullIf(extractURLParameter(concat('http://h/?', query), 'universe'), ''), '${DEFAULT_UNIVERSE}') AS universe,
          count() AS hits
        FROM http_requests
        WHERE received_at >= now() - INTERVAL ${safeDays} DAY
          AND status < 400
          AND path IN ('/api/heatmap', '/api/embed/heatmap', '/api/embed/heatmap.svg', '/api/embed/heatmap.png')
        GROUP BY universe
        ORDER BY hits DESC
        LIMIT ${safeLimit}
      `)
      return rows
        .map((row) => ({ universe: row.universe, hits: Number(row.hits) }))
        .filter((row) => isUniverse(row.universe) && Number.isFinite(row.hits) && row.hits > 0)
    } catch (error) {
      this.logger.warn(`Analytics: falha ao consultar top exchanges (${messageOf(error)})`)
      return []
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.customSink?.stop) {
      await this.customSink.stop()
      return
    }
    await Promise.all([this.eventsWriter?.stop(), this.requestsWriter?.stop()])
  }
}
