import 'reflect-metadata'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { Test } from '@nestjs/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { AppModule } from '@/app.module'
import type { Fetcher } from '@/common/http/provider-http'
import { addDays, usMarketDateOf } from '@/common/time/dates'
import { EnvService } from '@/config/env.service'
import type { EventRow } from '@/modules/analytics/analytics.rows'
import { AnalyticsService } from '@/modules/analytics/analytics.service'
import { B3HeatmapService } from '@/modules/markets/b3/b3-heatmap.service'
import { B3HistoryRepository } from '@/modules/markets/b3/b3-history.repository'
import { createFakeMarketSource } from '@/modules/markets/b3/fake-market'
import { GlobalMarketService } from '@/modules/markets/global/global-market.service'
import { UsClosesRepository } from '@/modules/markets/global/us-closes.repository'
import { createMemoryUsCloseStore } from '@/modules/markets/global/us-closes.store'
import type { PriceHistory } from '@/modules/markets/shared/price-history'

const sampleB3History: PriceHistory = {
  lastClosesOnOrBefore: async () => new Map(),
  firstCloses: async (tickers: string[]) => new Map(tickers.map((ticker) => [ticker, { date: '2026-10-01', close: 20 }])),
  closesFrom: async () => [
    { date: '2026-10-01', close: 20 },
    { date: '2026-11-04', close: 22 },
  ],
}

const sampleTradingViewBody = {
  data: [
    {
      s: 'NASDAQ:AAPL',
      d: ['AAPL', 'Apple Inc.', 230.5, 1.4, 3_500_000_000_000, 'Electronic Technology', 4.2, 12.1, 22.0, 500.0, 'apple', 50_000_000, ['common'], 'USD', 'USD', 'NASDAQ'],
    },
  ],
}

function usDate(iso: string): string {
  const [year, month, day] = iso.split('-')
  return `${month}/${day}/${year}`
}

const usToday = usMarketDateOf(new Date())

const sampleNasdaqBody = {
  data: {
    tradesTable: {
      rows: [
        { date: usDate(addDays(usToday, -3)), close: '$227.30' },
        { date: usDate(addDays(usToday, -15)), close: '$220.00' },
      ],
    },
  },
}

describe('Markets module', () => {
  const openApps: NestFastifyApplication[] = []

  afterEach(async () => {
    while (openApps.length > 0) {
      await openApps.pop()?.close()
    }
  })

  async function createMarketsApp(options: { globalFetcher?: Fetcher; b3History?: PriceHistory | null } = {}) {
    const events: EventRow[] = []

    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({
          NODE_ENV: 'test',
          DATABASE_URL: '',
          CLICKHOUSE_URL: '',
          QUOTES_FAKE: 'true',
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
            recordRequest: () => undefined,
          }),
      })
      .overrideProvider(B3HeatmapService)
      .useFactory({
        inject: [EnvService, B3HistoryRepository],
        factory: (env: EnvService, repo: B3HistoryRepository) =>
          new B3HeatmapService(env, repo, createFakeMarketSource(() => 0.5), options.b3History === undefined ? sampleB3History : options.b3History),
      })
      .overrideProvider(GlobalMarketService)
      .useFactory({
        inject: [AnalyticsService, UsClosesRepository],
        factory: (analytics: AnalyticsService, repo: UsClosesRepository) =>
          new GlobalMarketService(analytics, repo, options.globalFetcher, createMemoryUsCloseStore()),
      })
      .compile()

    const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false })
    await app.init()
    await app.getHttpAdapter().getInstance().ready()
    openApps.push(app)

    return { app, events }
  }

  it('serves B3 and Ibovespa heatmaps and B3 stock history', async () => {
    const { app } = await createMarketsApp()

    const b3Res = await app.inject({ method: 'GET', url: '/api/heatmap' })
    expect(b3Res.statusCode).toBe(200)
    const b3Body = b3Res.json()
    expect(b3Body.universe).toBe('b3')
    expect(b3Body.currency).toBe('BRL')
    expect(b3Body.chartAvailable).toBe(true)
    expect(b3Body.sectors.length).toBeGreaterThan(0)

    const ibovRes = await app.inject({ method: 'GET', url: '/api/heatmap?universe=ibov' })
    expect(ibovRes.statusCode).toBe(200)
    const ticker = ibovRes.json().sectors[0].stocks[0].ticker as string

    const historyRes = await app.inject({ method: 'GET', url: `/api/history/${ticker.toLowerCase()}?range=30d&universe=ibov` })
    expect(historyRes.statusCode).toBe(200)
    expect(historyRes.json()).toMatchObject({
      ticker,
      range: '30d',
    })
    expect(historyRes.json().points.length).toBeGreaterThanOrEqual(2)
  })

  it('serves US TradingView heatmap, Nasdaq history, and emits upstream_fetched analytics', async () => {
    const { app, events } = await createMarketsApp({
      globalFetcher: async (url) => {
        if (url.includes('scanner.tradingview.com')) return new Response(JSON.stringify(sampleTradingViewBody), { status: 200 })
        if (url.includes('api.nasdaq.com')) return new Response(JSON.stringify(sampleNasdaqBody), { status: 200 })
        return new Response('not found', { status: 404 })
      },
    })

    const sp500 = await app.inject({ method: 'GET', url: '/api/heatmap?universe=sp500' })
    expect(sp500.statusCode).toBe(200)
    expect(sp500.json()).toMatchObject({
      universe: 'sp500',
      source: 'tradingview',
      currency: 'USD',
      chartAvailable: true,
    })

    const aapl = await app.inject({ method: 'GET', url: '/api/history/aapl?range=30d&universe=sp500' })
    expect(aapl.statusCode).toBe(200)
    expect(aapl.json()).toMatchObject({
      ticker: 'AAPL',
      range: '30d',
    })
    expect(aapl.json().points.length).toBeGreaterThanOrEqual(2)

    expect(events.map((event) => `${event.event}:${event.properties.provider}`)).toEqual([
      'upstream_fetched:tradingview',
      'upstream_fetched:nasdaq',
    ])
  })

  it('validates invalid query params (400), returns 404 for unknown tickers, and sanitizes 503 upstream errors', async () => {
    const { app } = await createMarketsApp({
      globalFetcher: async () => new Response('raw-internal-provider-secret', { status: 403 }),
    })

    const badUniverse = await app.inject({ method: 'GET', url: '/api/heatmap?universe=nope' })
    expect(badUniverse.statusCode).toBe(400)
    expect(badUniverse.json()).toEqual({ error: 'fonte inválida: nope' })

    const badRange = await app.inject({ method: 'GET', url: '/api/history/PETR4?range=5y&universe=ibov' })
    expect(badRange.statusCode).toBe(400)
    expect(badRange.json()).toEqual({ error: 'período inválido: 5y' })

    const missing = await app.inject({ method: 'GET', url: '/api/history/ZZZZ9?range=30d&universe=ibov' })
    expect(missing.statusCode).toBe(404)
    expect(missing.json()).toEqual({ error: 'ação fora do mapa' })

    const failed = await app.inject({ method: 'GET', url: '/api/heatmap?universe=sp500' })
    expect(failed.statusCode).toBe(503)
    expect(failed.json()).toEqual({ error: 'serviço temporariamente indisponível' })
    expect(failed.body).not.toContain('raw-internal-provider-secret')
  })
})
