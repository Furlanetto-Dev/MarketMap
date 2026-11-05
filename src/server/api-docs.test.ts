import { describe, expect, test } from 'bun:test'
import { API_DOCS_PATH, OPENAPI_PATH, heatmapSnapshotSchema, stockHistorySchema } from './api-docs'
import { createApp } from './app'
import { createFakeMarketSource } from './fake-market'
import { createHeatmapService } from './heatmap-service'
import { createMarkets } from './markets'
import type { TradingViewMarket } from './tradingview-market'

const NOW = new Date('2026-11-05T16:00:00Z')
const DOCS_ROUTES = [OPENAPI_PATH, API_DOCS_PATH]
const CATCH_ALL = 'ALL'

const unusedTradingView: TradingViewMarket = {
  snapshot: () => Promise.reject(new Error('TradingView não usado')),
  history: () => Promise.reject(new Error('TradingView não usado')),
}

const b3History = {
  lastClosesOnOrBefore: async () => new Map(),
  firstCloses: async (tickers: string[]) => new Map(tickers.map((ticker) => [ticker, { date: '2026-10-01', close: 20 }])),
  closesFrom: async () => [
    { date: '2026-10-01', close: 20 },
    { date: '2026-11-04', close: 22 },
  ],
}

function appWithDocs(apiDocs: boolean) {
  const b3 = createHeatmapService({ source: createFakeMarketSource(() => 0.5), history: b3History, now: () => NOW, isTradingWindow: () => true })
  return createApp({ markets: createMarkets({ b3, b3History, tradingView: unusedTradingView, now: () => NOW }), apiDocs })
}

function openApiPathOf(honoPath: string): string {
  return honoPath.replace(/:([A-Za-z]+)/g, '{$1}')
}

describe('API docs', () => {
  test('stay off unless asked for', async () => {
    const app = appWithDocs(false)
    for (const path of DOCS_ROUTES) expect((await app.request(path)).status).toBe(404)
  })

  test('serve Swagger UI pointing at the OpenAPI document', async () => {
    const response = await appWithDocs(true).request(API_DOCS_PATH)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    expect(await response.text()).toContain(OPENAPI_PATH)
  })

  test('document every API route', async () => {
    const app = appWithDocs(true)
    const document = await (await app.request(OPENAPI_PATH)).json()
    const apiRoutes = app.routes.filter((route) => route.path.startsWith('/api/') && route.method !== CATCH_ALL && !DOCS_ROUTES.includes(route.path))
    expect(apiRoutes.length).toBeGreaterThan(0)
    for (const route of apiRoutes) expect(document.paths[openApiPathOf(route.path)]?.[route.method.toLowerCase()]).toBeDefined()
  })

  test('describe the heatmap and history the API really serves', async () => {
    const app = appWithDocs(true)
    const snapshot = heatmapSnapshotSchema.parse(await (await app.request('/api/heatmap?universe=ibov')).json())
    const ticker = snapshot.sectors[0]?.stocks[0]?.ticker
    expect(ticker).toBeDefined()
    const history = await (await app.request(`/api/history/${ticker}?range=30d&universe=ibov`)).json()
    expect(stockHistorySchema.parse(history).points.length).toBeGreaterThan(0)
  })
})
