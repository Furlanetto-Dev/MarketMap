import { describe, expect, test } from 'bun:test'
import { createApp } from './app'
import type { HeatmapService } from './heatmap-service'
import type { Fetcher } from './http'
import { createMarkets } from './markets'
import { closesFromHistory } from './nasdaq-history'
import { scanRequestFor, scanTargetFor, scanUrlFor, sectorsFromScan } from './tradingview'
import type { ScanTarget } from './tradingview'
import { createMemoryUsCloseStore } from './us-closes'
import { createTradingViewMarket } from './tradingview-market'
import type { UpstreamReport } from './tradingview-market'

const SCAN_COLUMNS = 16

function scanRow(name: string, description: string, overrides: Partial<Record<number, unknown>> = {}) {
  const values: unknown[] = [name, description, 100, 1.5, 1_000_000_000, 'Electronic Technology', 4, 20, 30, 900, name.toLowerCase(), 1_000, ['common'], 'USD', 'USD', 'NASDAQ']
  for (const [index, value] of Object.entries(overrides)) values[Number(index)] = value
  expect(values).toHaveLength(SCAN_COLUMNS)
  return { s: `NASDAQ:${name}`, d: values }
}

const SCAN = {
  totalCount: 6,
  data: [
    scanRow('GOOGL', 'Alphabet Inc. Class A', { 2: 300, 4: 3_000_000_000_000, 11: 50_000_000 }),
    scanRow('GOOG', 'Alphabet Inc. Class C', { 2: 301, 4: 3_000_000_000_000, 11: 20_000_000 }),
    scanRow('JPM', 'JPMorgan Chase & Co.', { 4: 700_000_000_000, 5: 'Finance', 3: -2 }),
    scanRow('NOCAP', 'No Market Cap Inc.', { 4: null }),
    scanRow('PFD', 'Preferred Shares Corp', { 12: ['preferred'] }),
    scanRow('NEWCO', 'Newco Inc.', { 7: null, 9: null, 10: null }),
  ],
}

const NASDAQ_HISTORY = {
  data: {
    tradesTable: {
      rows: [
        { date: '11/04/2026', close: '$1,200.50' },
        { date: '11/03/2026', close: '$1,100.00' },
        { date: '10/01/2026', close: '$1,000.00' },
        { date: '09/30/2026', close: 'N/A' },
      ],
    },
  },
}

function fakeUpstream() {
  const calls = { scans: [] as unknown[], histories: [] as string[] }
  let failing = false
  const fetch: Fetcher = async (url, init) => {
    if (failing) return new Response('blocked', { status: 403 })
    if (url.startsWith('https://scanner.tradingview.com/')) {
      calls.scans.push(JSON.parse(String(init?.body)))
      return Response.json(SCAN)
    }
    calls.histories.push(url)
    return Response.json(NASDAQ_HISTORY)
  }
  return { fetch, calls, fail: () => (failing = true) }
}

function targetOf(universe: string): ScanTarget {
  const target = scanTargetFor(universe)
  if (!target) throw new Error(`sem alvo para ${universe}`)
  return target
}

describe('sectorsFromScan', () => {
  const { sectors, currency } = sectorsFromScan(SCAN, { fallbackCurrency: 'USD', excludesPreferred: true })
  const stocks = sectors.flatMap((sector) => sector.stocks)

  test('groups by translated sector, sized by market cap, in the most common currency', () => {
    expect(currency).toBe('USD')
    expect(sectors.map((sector) => sector.name)).toEqual(['Tecnologia eletrônica', 'Financeiro'])
    expect(stocks.find((stock) => stock.ticker === 'JPM')).toMatchObject({ size: 700_000_000_000, marketCap: 700_000_000_000, indexWeight: null })
  })

  test('keeps only the most traded share class of each company', () => {
    expect(stocks.filter((stock) => stock.name.startsWith('Alphabet')).map((stock) => stock.ticker)).toEqual(['GOOGL'])
  })

  test('skips stocks without market cap and preferred shares', () => {
    expect(stocks.map((stock) => stock.ticker).sort()).toEqual(['GOOGL', 'JPM', 'NEWCO'])
  })

  test('maps every period and the logo, leaving out missing ones', () => {
    const googl = stocks.find((stock) => stock.ticker === 'GOOGL')
    expect(googl?.changes).toEqual({
      '1d': { percent: 1.5, baseDate: null },
      '30d': { percent: 4, baseDate: null },
      ytd: { percent: 20, baseDate: null },
      '1y': { percent: 30, baseDate: null },
      all: { percent: 900, baseDate: null },
    })
    expect(googl?.logoUrl).toBe('https://s3-symbol-logo.tradingview.com/googl.svg')
    const newco = stocks.find((stock) => stock.ticker === 'NEWCO')
    expect(Object.keys(newco?.changes ?? {})).toEqual(['1d', '30d', '1y'])
    expect(newco?.logoUrl).toBeNull()
  })

  test('asks for the index members, or every listed primary stock for all US companies', () => {
    expect(scanRequestFor(targetOf('sp500'))).toMatchObject({ symbols: { symbolset: ['SYML:SP;SPX'] } })
    expect(scanRequestFor(targetOf('us-all'))).toMatchObject({ filter: expect.arrayContaining([{ left: 'is_primary', operation: 'equal', right: true }]) })
  })

  test('scans the country market, or every European market converted to dollars', () => {
    expect(scanUrlFor(targetOf('jp-ni225'))).toBe('https://scanner.tradingview.com/japan/scan')
    expect(scanRequestFor(targetOf('jp-all'))).toMatchObject({ markets: ['japan'], filter: expect.arrayContaining([{ left: 'is_primary', operation: 'equal', right: true }]) })
    expect(scanUrlFor(targetOf('eu-sx5e'))).toBe('https://scanner.tradingview.com/global/scan')
    expect(scanRequestFor(targetOf('eu-sx5e'))).toMatchObject({ symbols: { symbolset: ['SYML:TVC;SX5E'] }, price_conversion: { to_currency: 'USD' } })
    expect(scanTargetFor('lua')).toBeNull()
  })

  test('keeps preferred shares outside the US, once per company', () => {
    const brazil = sectorsFromScan(
      {
        data: [
          scanRow('PETR4', 'Petroleo Brasileiro SA Pfd', { 4: 600_000_000_000, 11: 50_000_000, 12: ['preferred'], 13: 'BRL', 14: 'BRL' }),
          scanRow('PETR3', 'Petroleo Brasileiro SA', { 4: 600_000_000_000, 11: 10_000_000, 13: 'BRL', 14: 'BRL' }),
          scanRow('VALE3', 'Vale SA', { 4: 300_000_000_000, 13: 'BRL', 14: 'BRL' }),
        ],
      },
      { fallbackCurrency: 'BRL', excludesPreferred: false },
    )
    expect(brazil.sectors.flatMap((sector) => sector.stocks.map((stock) => stock.ticker)).sort()).toEqual(['PETR4', 'VALE3'])
  })

  test('keeps each stock currency when it differs, and tells apart equal tickers from different exchanges', () => {
    const european = sectorsFromScan(
      {
        data: [
          scanRow('SAN', 'Banco Santander', { 13: 'EUR', 15: 'BME' }),
          scanRow('SAN', 'Sanofi', { 13: 'EUR', 15: 'EURONEXT', 4: 2_000_000_000 }),
          scanRow('SHEL', 'Shell plc', { 13: 'GBX', 15: 'LSE', 4: 3_000_000_000 }),
        ],
      },
      { fallbackCurrency: 'USD', excludesPreferred: false },
    )
    const stocks = european.sectors.flatMap((sector) => sector.stocks)
    expect(european.currency).toBe('EUR')
    expect(stocks.map((stock) => stock.ticker).sort()).toEqual(['BME:SAN', 'EURONEXT:SAN', 'SHEL'])
    expect(stocks.find((stock) => stock.ticker === 'SHEL')).toMatchObject({ currency: 'GBX', marketCapCurrency: 'USD' })
    expect(stocks.find((stock) => stock.ticker === 'BME:SAN')?.currency).toBeUndefined()
  })
})

describe('closesFromHistory', () => {
  test('parses dollar prices into ascending ISO dates, dropping unreadable rows', () => {
    expect(closesFromHistory(NASDAQ_HISTORY)).toEqual([
      { date: '2026-10-01', close: 1000 },
      { date: '2026-11-03', close: 1100 },
      { date: '2026-11-04', close: 1200.5 },
    ])
  })

  test('reports the provider message when the symbol is unknown', () => {
    expect(() => closesFromHistory({ data: null, status: { bCodeMessage: [{ errorMessage: 'Symbol not exists' }] } })).toThrow('Nasdaq: Symbol not exists')
  })
})

describe('createTradingViewMarket', () => {
  test('caches each index separately inside the session TTL', async () => {
    let nowMs = Date.parse('2026-11-05T16:00:00Z')
    const upstream = fakeUpstream()
    const market = createTradingViewMarket({ fetch: upstream.fetch, now: () => new Date(nowMs), isTradingWindow: () => true })
    await market.snapshot('sp500')
    await market.snapshot('sp500')
    await market.snapshot('nasdaq100')
    expect(upstream.calls.scans).toHaveLength(2)
    nowMs += 60_000
    const refreshed = await market.snapshot('sp500')
    expect(upstream.calls.scans).toHaveLength(3)
    expect(refreshed).toMatchObject({ universe: 'sp500', source: 'tradingview', currency: 'USD', historyAvailable: true })
  })

  test('keeps the last snapshot when TradingView refuses a refresh', async () => {
    let nowMs = Date.parse('2026-11-05T16:00:00Z')
    const upstream = fakeUpstream()
    const market = createTradingViewMarket({ fetch: upstream.fetch, now: () => new Date(nowMs), isTradingWindow: () => true })
    const first = await market.snapshot('sp500')
    upstream.fail()
    nowMs += 120_000
    expect(await market.snapshot('sp500')).toBe(first)
  })

  test('builds history from cached daily closes plus the live price', async () => {
    const upstream = fakeUpstream()
    const market = createTradingViewMarket({ fetch: upstream.fetch, now: () => new Date('2026-11-05T16:00:00Z'), isTradingWindow: () => true })
    const history = await market.history('sp500', 'JPM', '30d')
    expect(history?.points).toEqual([
      { date: '2026-10-01', close: 1000 },
      { date: '2026-11-03', close: 1100 },
      { date: '2026-11-04', close: 1200.5 },
      { date: '2026-11-05', close: 100 },
    ])
    expect(history).toMatchObject({ low: 100, high: 1200.5 })
    await market.history('sp500', 'JPM', 'all')
    expect(upstream.calls.histories).toHaveLength(1)
    expect(await market.history('sp500', 'AAPL', '30d')).toBeNull()
  })

  test('reports every upstream call with its timing and size', async () => {
    const reports: UpstreamReport[] = []
    const upstream = fakeUpstream()
    const market = createTradingViewMarket({ fetch: upstream.fetch, now: () => new Date('2026-11-05T16:00:00Z'), onUpstream: (report) => reports.push(report) })
    await market.history('dj-industrial', 'JPM', '1y')
    expect(reports.map(({ provider, universe, ticker, rows, error }) => ({ provider, universe, ticker, rows, error }))).toEqual([
      { provider: 'tradingview', universe: 'dj-industrial', ticker: null, rows: 3, error: null },
      { provider: 'nasdaq', universe: 'dj-industrial', ticker: 'JPM', rows: 3, error: null },
    ])
  })
})

describe('markets outside the US', () => {
  test('serve the country currency without a chart', async () => {
    const upstream = fakeUpstream()
    const market = createTradingViewMarket({ fetch: upstream.fetch, now: () => new Date('2026-11-05T16:00:00Z') })
    expect(await market.snapshot('jp-ni225')).toMatchObject({ universe: 'jp-ni225', chartAvailable: false })
    await expect(market.history('jp-ni225', 'JPM', '30d')).rejects.toThrow('gráfico ainda indisponível')
  })

  test('slow down to every ten minutes while prices stand still', async () => {
    let nowMs = Date.parse('2026-11-05T16:00:00Z')
    const upstream = fakeUpstream()
    const market = createTradingViewMarket({ fetch: upstream.fetch, now: () => new Date(nowMs) })
    await market.snapshot('de-dax')
    nowMs += 60_000
    await market.snapshot('de-dax')
    nowMs += 60_000
    await market.snapshot('de-dax')
    expect(upstream.calls.scans).toHaveLength(2)
    nowMs += 10 * 60_000
    await market.snapshot('de-dax')
    expect(upstream.calls.scans).toHaveLength(3)
  })
})

describe('saved US history', () => {
  type Row = { date: string; close: string }

  function nasdaqServing(rowsFor: (from: string) => Row[] | 'down') {
    const requestedFrom: string[] = []
    const fetch: Fetcher = async (url) => {
      if (url.startsWith('https://scanner.tradingview.com/')) return Response.json(SCAN)
      const from = new URL(url).searchParams.get('fromdate') ?? ''
      requestedFrom.push(from)
      const rows = rowsFor(from)
      return rows === 'down' ? new Response('busy', { status: 503 }) : Response.json({ data: { tradesTable: { rows } } })
    }
    return { fetch, requestedFrom }
  }

  const TEN_YEARS: Row[] = [
    { date: '11/03/2026', close: '$110.00' },
    { date: '11/04/2026', close: '$120.00' },
  ]

  function marketOn(isoInstant: string, fetch: Fetcher, closes = createMemoryUsCloseStore()) {
    return { market: createTradingViewMarket({ fetch, closes, now: () => new Date(isoInstant), isTradingWindow: () => true }), closes }
  }

  test('saves ten years on the first open and reuses them after a restart on the same day', async () => {
    const nasdaq = nasdaqServing(() => TEN_YEARS)
    const { closes } = marketOn('2026-11-05T16:00:00Z', nasdaq.fetch)
    await marketOn('2026-11-05T16:00:00Z', nasdaq.fetch, closes).market.history('sp500', 'JPM', 'all')
    await marketOn('2026-11-05T18:00:00Z', nasdaq.fetch, closes).market.history('sp500', 'JPM', '1y')
    expect(nasdaq.requestedFrom).toEqual(['2016-11-05'])
    expect(await closes.closes('JPM')).toEqual([
      { date: '2026-11-03', close: 110 },
      { date: '2026-11-04', close: 120 },
    ])
  })

  test('on a new day asks only for the days after the last saved close', async () => {
    const nasdaq = nasdaqServing((from) => (from === '2026-11-04' ? [{ date: '11/05/2026', close: '$125.00' }, { date: '11/04/2026', close: '$120.00' }] : TEN_YEARS))
    const { closes } = marketOn('2026-11-05T16:00:00Z', nasdaq.fetch)
    await marketOn('2026-11-05T16:00:00Z', nasdaq.fetch, closes).market.history('sp500', 'JPM', 'all')
    await marketOn('2026-11-06T16:00:00Z', nasdaq.fetch, closes).market.history('sp500', 'JPM', 'all')
    expect(nasdaq.requestedFrom).toEqual(['2016-11-05', '2026-11-04'])
    expect((await closes.closes('JPM')).at(-1)).toEqual({ date: '2026-11-05', close: 125 })
  })

  test('redoes the whole history when the provider rewrote the past after a split', async () => {
    let split = false
    const nasdaq = nasdaqServing(() =>
      split
        ? [
            { date: '11/03/2026', close: '$11.00' },
            { date: '11/04/2026', close: '$12.00' },
            { date: '11/05/2026', close: '$12.50' },
          ]
        : TEN_YEARS,
    )
    const { closes } = marketOn('2026-11-05T16:00:00Z', nasdaq.fetch)
    await marketOn('2026-11-05T16:00:00Z', nasdaq.fetch, closes).market.history('sp500', 'JPM', 'all')
    split = true
    await marketOn('2026-11-06T16:00:00Z', nasdaq.fetch, closes).market.history('sp500', 'JPM', 'all')
    expect(nasdaq.requestedFrom).toEqual(['2016-11-05', '2026-11-04', '2016-11-06'])
    expect((await closes.closes('JPM')).map((point) => point.close)).toEqual([11, 12, 12.5])
  })

  test('serves the saved history when Nasdaq is down', async () => {
    let down = false
    const nasdaq = nasdaqServing(() => (down ? 'down' : TEN_YEARS))
    const { closes } = marketOn('2026-11-05T16:00:00Z', nasdaq.fetch)
    await marketOn('2026-11-05T16:00:00Z', nasdaq.fetch, closes).market.history('sp500', 'JPM', 'all')
    down = true
    const history = await marketOn('2026-11-06T16:00:00Z', nasdaq.fetch, closes).market.history('sp500', 'JPM', 'all')
    expect(history?.points.slice(0, 2)).toEqual([
      { date: '2026-11-03', close: 110 },
      { date: '2026-11-04', close: 120 },
    ])
  })
})

describe('GET /api/heatmap', () => {
  const unusedB3: HeatmapService = { snapshot: () => Promise.reject(new Error('B3 não usada')) }

  function appWithUs() {
    const us = createTradingViewMarket({ fetch: fakeUpstream().fetch, now: () => new Date('2026-11-05T16:00:00Z') })
    return createApp({ markets: createMarkets({ b3: unusedB3, b3History: null, tradingView: us }) })
  }

  test('serves the requested US index', async () => {
    const response = await appWithUs().request('/api/heatmap?universe=nasdaq100')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ universe: 'nasdaq100', currency: 'USD' })
  })

  test('charts Brazilian TradingView indexes from our B3 history', async () => {
    const us = createTradingViewMarket({ fetch: fakeUpstream().fetch, now: () => new Date('2026-11-05T16:00:00Z') })
    const b3History = {
      lastClosesOnOrBefore: async () => new Map(),
      firstCloses: async (tickers: string[]) => new Map(tickers.map((ticker) => [ticker, { date: '2026-10-01', close: 80 }])),
      closesFrom: async () => [{ date: '2026-10-01', close: 80 }],
    }
    const app = createApp({ markets: createMarkets({ b3: unusedB3, b3History, tradingView: us, now: () => new Date('2026-11-05T16:00:00Z') }) })
    expect(await (await app.request('/api/heatmap?universe=br-ibxl')).json()).toMatchObject({ chartAvailable: true })
    const history = await (await app.request('/api/history/JPM?range=30d&universe=br-ibxl')).json()
    expect(history.points[0]).toEqual({ date: '2026-10-01', close: 80 })
  })

  test('rejects an unknown source', async () => {
    expect((await appWithUs().request('/api/heatmap?universe=lua')).status).toBe(400)
  })

  test('answers 404 for a stock outside the chosen index', async () => {
    expect((await appWithUs().request('/api/history/AAPL?range=30d&universe=sp500')).status).toBe(404)
  })
})
