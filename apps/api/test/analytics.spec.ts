import 'reflect-metadata'
import { EVENTS_PATH, SESSION_HEADER, SURFACE_HEADER } from '@hypeinvest/contracts'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { Test } from '@nestjs/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module'
import { EnvService } from '../src/config/env.service'
import type { EventRow, HttpRequestRow } from '../src/modules/analytics/analytics.rows'
import { ANALYTICS_SINK, AnalyticsService } from '../src/modules/analytics/analytics.service'
import { createBatchedWriter } from '../src/modules/analytics/clickhouse/batched-writer'
import { createClickHouseClient } from '../src/modules/analytics/clickhouse/clickhouse.client'
import { bundledMigrations, migrateAnalytics } from '../src/modules/analytics/clickhouse/clickhouse.migrator'
import { MAX_EVENT_BATCH_BYTES } from '../src/modules/analytics/dto/event-batch.schema'
import { registerHttpAnalyticsHook } from '../src/modules/analytics/http-analytics.hook'

const VALID_SESSION_ID = '11111111-1111-4111-8111-111111111111'

describe('Analytics module', () => {
  const openApps: NestFastifyApplication[] = []

  afterEach(async () => {
    while (openApps.length > 0) {
      await openApps.pop()?.close()
    }
  })

  async function createAnalyticsApp() {
    const events: EventRow[] = []
    const requests: HttpRequestRow[] = []

    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({
          DATABASE_URL: '',
          CLICKHOUSE_URL: '',
          TRUSTED_PROXY_HOPS: '1',
          API_DOCS: 'false',
        }),
      ],
    })
      .overrideProvider(AnalyticsService)
      .useFactory({
        inject: [EnvService],
        factory: (env: EnvService) =>
          new AnalyticsService(env, {
            recordEvents: (rows) => events.push(...rows),
            recordRequest: (row) => requests.push(row),
          }),
      })
      .compile()

    const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false })
    registerHttpAnalyticsHook(app.getHttpAdapter().getInstance(), app.get(AnalyticsService), app.get(EnvService))
    await app.init()
    await app.getHttpAdapter().getInstance().ready()
    openApps.push(app)

    return { app, events, requests }
  }

  it('POST /api/events stores valid batches with request origin and rejects invalid/oversized batches', async () => {
    const { app, events } = await createAnalyticsApp()

    const ok = await app.inject({
      method: 'POST',
      url: EVENTS_PATH,
      headers: { 'x-forwarded-for': '203.0.113.42', 'user-agent': 'vitest-agent' },
      payload: {
        sessionId: VALID_SESSION_ID,
        surface: 'web',
        appBuild: '2026-12-04T18:00',
        discord: null,
        events: [
          {
            name: 'heatmap_loaded',
            at: 1762358400000,
            context: { universe: 'b3', period: '1d', zoom: 1 },
            properties: { stocks: 80, ok: true },
          },
        ],
      },
    })
    expect(ok.statusCode).toBe(204)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      event: 'heatmap_loaded',
      session_id: VALID_SESSION_ID,
      surface: 'web',
      ip: '203.0.113.42',
      user_agent: 'vitest-agent',
      universe: 'b3',
      properties: { stocks: '80', ok: 'true' },
    })

    const forged = await app.inject({
      method: 'POST',
      url: EVENTS_PATH,
      payload: {
        sessionId: VALID_SESSION_ID,
        surface: 'web',
        appBuild: 'build',
        discord: null,
        events: [{ name: 'discord_signed_in', at: 1762358400000, context: { universe: 'b3', period: '1d', zoom: 1 }, properties: {} }],
      },
    })
    expect(forged.statusCode).toBe(400)
    expect(forged.json()).toEqual({ error: 'lote inválido' })

    const oversized = await app.inject({
      method: 'POST',
      url: EVENTS_PATH,
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({
        sessionId: VALID_SESSION_ID,
        surface: 'web',
        appBuild: 'build',
        discord: null,
        events: Array.from({ length: 100 }, () => ({
          name: 'heartbeat',
          at: 1762358400000,
          context: { universe: 'b3', period: '1d', zoom: 1 },
          properties: { pad: 'x'.repeat(Math.ceil(MAX_EVENT_BATCH_BYTES / 50)) },
        })),
      }),
    })
    expect(oversized.statusCode).toBe(413)
    expect(oversized.json()).toEqual({ error: 'lote grande demais' })
  })

  it('logs HTTP requests with valid session/surface headers and skips /api/events', async () => {
    const { app, requests } = await createAnalyticsApp()

    await app.inject({
      method: 'GET',
      url: '/api/health?probe=1',
      headers: {
        'x-forwarded-for': '198.51.100.8',
        [SESSION_HEADER]: VALID_SESSION_ID.toUpperCase(),
        [SURFACE_HEADER]: 'discord',
      },
    })

    await app.inject({
      method: 'GET',
      url: '/api/missing',
      headers: {
        [SESSION_HEADER]: 'not-a-uuid',
        [SURFACE_HEADER]: 'mobile',
      },
    })

    expect(requests).toHaveLength(2)
    expect(requests[0]).toMatchObject({
      method: 'GET',
      path: '/api/health',
      query: 'probe=1',
      status: 200,
      ip: '198.51.100.8',
      session_id: VALID_SESSION_ID,
      surface: 'discord',
    })
    expect(requests[1]).toMatchObject({
      method: 'GET',
      path: '/api/missing',
      status: 404,
      session_id: '',
      surface: '',
    })
  })

  it('loads bundled SQL migrations via node:fs and applies only pending ones', async () => {
    const migrations = await bundledMigrations()
    expect(migrations.map((m) => m.name)).toEqual(['0001_events.sql', '0002_http_requests.sql'])

    const commands: string[] = []
    const inserted: Array<{ table: string; rows: object[] }> = []
    const fakeClickHouse = {
      command: async (sql: string) => {
        commands.push(sql)
      },
      query: async <T>() => [{ name: '0001_events.sql' }] as T[],
      insert: async (table: string, rows: object[]) => {
        inserted.push({ table, rows })
      },
    }

    const applied = await migrateAnalytics(fakeClickHouse, migrations)
    expect(applied).toEqual(['0002_http_requests.sql'])
    expect(commands).toHaveLength(2)
    expect(inserted).toEqual([{ table: '_migrations', rows: [{ name: '0002_http_requests.sql' }] }])
  })

  it('formats ClickHouse JSONEachRow inserts and drops failed batches without piling up', async () => {
    const calls: Array<{ url: string; body: string }> = []
    const ch = createClickHouseClient(
      { url: 'http://clickhouse.internal:8123', user: 'hypeinvest', password: 'pw', database: 'hypeinvest' },
      async (url, init) => {
        calls.push({ url, body: String(init?.body ?? '') })
        return new Response('', { status: 200 })
      },
    )

    await ch.insert('events', [{ event: 'heartbeat' }, { event: 'session_started' }])
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url).toContain('database=hypeinvest')
    expect(calls[0]?.url).toContain('INSERT+INTO+events+FORMAT+JSONEachRow')
    expect(calls[0]?.body).toBe('{"event":"heartbeat"}\n{"event":"session_started"}')

    const flushed: number[][] = []
    const writer = createBatchedWriter<number>(
      async (rows) => {
        if (rows[0] === 1) throw new Error('offline')
        flushed.push(rows)
      },
      { label: 'test', maxRows: 2, flushIntervalMs: 60_000, logger: { error: () => undefined } },
    )
    writer.write(1)
    writer.write(2)
    await new Promise((resolve) => setTimeout(resolve, 10))
    writer.write(3)
    await writer.stop()
    expect(flushed).toEqual([[3]])
  })

  it('exports ANALYTICS_SINK token cleanly', () => {
    expect(typeof ANALYTICS_SINK).toBe('symbol')
  })
})
