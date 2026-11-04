import { describe, expect, test } from 'bun:test'
import { weightedChangePercent } from '../shared/heatmap'
import type { HistoryPoint } from '../shared/heatmap'
import { numberFromBrazilianDecimal } from './b3-ibovespa'
import { rangeBaseDate } from './dates'
import { fetchBrapiQuotes } from './brapi-quotes'
import { buildHeatmap } from './heatmap'
import { createHeatmapService } from './heatmap-service'
import type { IndexMember, MarketSource, Quote } from './market'
import { isWithinTradingWindow } from './market-hours'
import { createCloseRecorder } from './close-recorder'
import type { TickerClose } from './close-recorder'
import { rangeBasesFor, stockHistory } from './price-history'
import type { PriceHistory, RangeBases } from './price-history'

const MEMBERS: IndexMember[] = [
  { ticker: 'PETR4', name: 'PETROBRAS', weight: 6 },
  { ticker: 'ITUB4', name: 'ITAUUNIBANCO', weight: 8 },
  { ticker: 'BBAS3', name: 'BRASIL', weight: 2 },
  { ticker: 'SEMQ3', name: 'SEM COTACAO', weight: 1 },
]

function quote(changePercent: number, sector: string, price = 10, company: Partial<Pick<Quote, 'companyName' | 'marketCap' | 'financialVolume'>> = {}): Quote {
  return { companyName: 'EMPRESA', marketCap: null, financialVolume: 0, ...company, price, changePercent, sector, logoUrl: null }
}

const QUOTES = new Map<string, Quote>([
  ['PETR4', quote(-2, 'Petróleo, gás e carvão', 12, { companyName: 'PETROBRAS SA', marketCap: 700, financialVolume: 900 })],
  ['PETR3', quote(-1, 'Petróleo, gás e carvão', 13, { companyName: 'PETROBRAS SA', marketCap: 700, financialVolume: 300 })],
  ['ITUB4', quote(1, 'Financeiro', 10, { companyName: 'ITAU SA', marketCap: 400, financialVolume: 500 })],
  ['BBAS3', quote(3, 'Financeiro')],
  ['TINY3', quote(9, 'Varejo', 1, { companyName: 'TINY SA', marketCap: 1, financialVolume: 1 })],
])

function historyFrom(closesByTicker: Record<string, HistoryPoint[]>): PriceHistory {
  const closesOf = (ticker: string) => closesByTicker[ticker] ?? []
  function pointsBy(tickers: string[], pick: (closes: HistoryPoint[]) => HistoryPoint | undefined): Map<string, HistoryPoint> {
    return new Map(tickers.flatMap((ticker) => {
      const point = pick(closesOf(ticker))
      return point ? [[ticker, point] as const] : []
    }))
  }
  return {
    lastClosesOnOrBefore: async (tickers, date) => pointsBy(tickers, (closes) => closes.findLast((point) => point.date <= date)),
    firstCloses: async (tickers) => pointsBy(tickers, (closes) => closes[0]),
    closesFrom: async (ticker, fromDate) => closesOf(ticker).filter((point) => point.date >= fromDate),
  }
}

const PETR4_CLOSES: HistoryPoint[] = [
  { date: '1998-03-16', close: 2 },
  { date: '2025-12-30', close: 8 },
  { date: '2026-10-02', close: 10 },
  { date: '2026-10-30', close: 11 },
]

function heatmapWith(basesOf: (ticker: string) => RangeBases = () => ({})) {
  return buildHeatmap({ members: MEMBERS, quotes: QUOTES, basesOf, source: 'brapi', historyAvailable: true, fetchedAt: new Date('2026-11-03T15:00:00Z') })
}

describe('buildHeatmap', () => {
  test('groups stocks by sector, heaviest first, and skips members without a quote', () => {
    const snapshot = heatmapWith()
    expect(snapshot.universes.ibov.map((sector) => sector.name)).toEqual(['Financeiro', 'Petróleo, gás e carvão'])
    expect(snapshot.universes.ibov[0]!.stocks.map((stock) => stock.ticker)).toEqual(['ITUB4', 'BBAS3'])
    expect(snapshot.universes.ibov.flatMap((sector) => sector.stocks).some((stock) => stock.ticker === 'SEMQ3')).toBe(false)
  })

  test('measures each period against its base close', () => {
    const snapshot = heatmapWith((ticker: string) => (ticker === 'PETR4' ? { ytd: { date: '2025-12-30', close: 8 } } : {}))
    const petr4 = snapshot.universes.ibov[1]!.stocks[0]!
    expect(petr4.changes['1d']).toEqual({ percent: -2, baseDate: null })
    expect(petr4.changes.ytd).toEqual({ percent: 50, baseDate: '2025-12-30' })
    expect(petr4.changes['30d']).toBeUndefined()
  })

  test('maps the whole B3 by market cap with one ticker per company, the most traded class', () => {
    const b3 = heatmapWith().universes.b3
    const stocks = b3.flatMap((sector) => sector.stocks)
    expect(stocks.map((stock) => stock.ticker).sort()).toEqual(['ITUB4', 'PETR4', 'TINY3'])
    expect(stocks.find((stock) => stock.ticker === 'PETR4')).toMatchObject({ name: 'PETROBRAS', size: 700, indexWeight: 6, marketCap: 700 })
    expect(stocks.find((stock) => stock.ticker === 'TINY3')).toMatchObject({ name: 'TINY SA', size: 1, indexWeight: null })
  })
})

describe('fetchBrapiQuotes', () => {
  test('keeps company data and drops fractional market tickers', async () => {
    const listing = {
      stocks: [
        { stock: 'PETR4', name: 'PETROBRAS SA', close: 50, change: -4, volume: 1000, market_cap: 700, sector: 'Energy Minerals', logo: 'x.svg' },
        { stock: 'PETR4F', name: 'PETROBRAS SA', close: 50, change: -4, volume: 10, market_cap: 700, sector: 'Energy Minerals', logo: null },
        { stock: 'NOPE3', name: 'SEM PRECO', close: null, change: 1, volume: 0, market_cap: 1, sector: null, logo: null },
      ],
    }
    const quotes = await fetchBrapiQuotes(async () => Response.json(listing), undefined)
    expect([...quotes.keys()]).toEqual(['PETR4'])
    expect(quotes.get('PETR4')).toMatchObject({ companyName: 'PETROBRAS SA', marketCap: 700, financialVolume: 50_000, sector: 'Petróleo, gás e carvão' })
  })
})

describe('weightedChangePercent', () => {
  test('weights each stock by its index weight and ignores missing periods', () => {
    const stocks = heatmapWith().universes.ibov.flatMap((sector) => sector.stocks)
    expect(weightedChangePercent(stocks, '1d')).toBeCloseTo((6 * -2 + 8 * 1 + 2 * 3) / 16)
    expect(weightedChangePercent(stocks, 'all')).toBeNull()
  })
})

describe('price history', () => {
  const history = historyFrom({ PETR4: PETR4_CLOSES })

  test('takes the last close on or before the range start, or the first close when the stock is newer', async () => {
    expect(rangeBaseDate('30d', '2026-11-03')).toBe('2026-10-04')
    const bases = await rangeBasesFor(historyFrom({ PETR4: PETR4_CLOSES, NEW3: [{ date: '2026-10-20', close: 5 }] }), ['PETR4', 'NEW3', 'NONE3'], '2026-11-03')
    expect(bases.get('PETR4')).toEqual({
      '30d': { date: '2026-10-02', close: 10 },
      ytd: { date: '2025-12-30', close: 8 },
      '1y': { date: '1998-03-16', close: 2 },
      all: { date: '1998-03-16', close: 2 },
    })
    expect(bases.get('NEW3')?.['1y']).toEqual({ date: '2026-10-20', close: 5 })
    expect(bases.get('NONE3')).toEqual({})
  })

  test('ends the series with the live price on a weekday after the last stored close', async () => {
    const petr4 = heatmapWith().universes.ibov[1]!.stocks[0]!
    expect((await stockHistory(history, petr4, '30d', '2026-11-03')).points).toEqual([
      { date: '2026-10-02', close: 10 },
      { date: '2026-10-30', close: 11 },
      { date: '2026-11-03', close: 12 },
    ])
    expect((await stockHistory(history, petr4, '30d', '2026-11-07')).points.at(-1)).toEqual({ date: '2026-10-30', close: 11 })
  })

  test('reports the low and high of the whole range, not of the thinned chart points', async () => {
    const closes = Array.from({ length: 2_000 }, (_, day) => ({ date: `2020-01-01+${String(day).padStart(4, '0')}`, close: day === 1_001 ? 999 : 10 }))
    const petr4 = heatmapWith().universes.ibov[1]!.stocks[0]!
    const result = await stockHistory(historyFrom({ PETR4: closes }), petr4, 'all', '2026-11-07')
    expect(result.points.length).toBeLessThan(closes.length)
    expect(result.points.some((point) => point.close === 999)).toBe(false)
    expect(result.high).toBe(999)
    expect(result.low).toBe(10)
  })
})

describe('numberFromBrazilianDecimal', () => {
  test('reads B3 formatted numbers', () => {
    expect(numberFromBrazilianDecimal('0,479')).toBe(0.479)
    expect(numberFromBrazilianDecimal('13.998.953,64')).toBe(13998953.64)
    expect(numberFromBrazilianDecimal('')).toBeNull()
  })
})

describe('isWithinTradingWindow', () => {
  test('is open on weekday trading hours in São Paulo only', () => {
    expect(isWithinTradingWindow(new Date('2026-11-03T14:00:00Z'))).toBe(true)
    expect(isWithinTradingWindow(new Date('2026-11-03T22:00:00Z'))).toBe(false)
    expect(isWithinTradingWindow(new Date('2026-11-07T14:00:00Z'))).toBe(false)
  })
})

describe('createHeatmapService', () => {
  function countingSource(fetchQuotes: () => Promise<Map<string, Quote>>) {
    const calls = { quotes: 0 }
    const source: MarketSource = {
      id: 'fake',
      fetchIndexMembers: async () => MEMBERS,
      fetchQuotes: () => {
        calls.quotes++
        return fetchQuotes()
      },
    }
    return { source, calls }
  }

  test('reuses the snapshot inside the session TTL and refreshes after it', async () => {
    let nowMs = Date.parse('2026-11-03T14:00:00Z')
    const { source, calls } = countingSource(async () => QUOTES)
    const service = createHeatmapService({ source, now: () => new Date(nowMs), isTradingWindow: () => true })
    await service.snapshot()
    nowMs += 10_000
    await service.snapshot()
    expect(calls.quotes).toBe(1)
    nowMs += 60_000
    await service.snapshot()
    expect(calls.quotes).toBe(2)
  })

  test('keeps serving the last snapshot when a refresh fails', async () => {
    let nowMs = Date.parse('2026-11-03T14:00:00Z')
    let failing = false
    const { source } = countingSource(async () => {
      if (failing) throw new Error('brapi fora do ar')
      return QUOTES
    })
    const service = createHeatmapService({ source, now: () => new Date(nowMs), isTradingWindow: () => true })
    const first = await service.snapshot()
    failing = true
    nowMs += 120_000
    expect(await service.snapshot()).toBe(first)
  })

  test('picks up history loaded after the first snapshot once the period bases expire', async () => {
    let nowMs = Date.parse('2026-11-03T14:00:00Z')
    const closesByTicker: Record<string, HistoryPoint[]> = {}
    const { source } = countingSource(async () => QUOTES)
    const service = createHeatmapService({ source, history: historyFrom(closesByTicker), now: () => new Date(nowMs), isTradingWindow: () => true })
    expect((await service.snapshot()).universes.ibov[1]!.stocks[0]!.changes.all).toBeUndefined()
    closesByTicker.PETR4 = PETR4_CLOSES
    nowMs += 16 * 60_000
    expect((await service.snapshot()).universes.ibov[1]!.stocks[0]!.changes.all).toEqual({ percent: 500, baseDate: '1998-03-16' })
  })

  test('fills period changes from the price history', async () => {
    const { source } = countingSource(async () => QUOTES)
    const history = historyFrom({ PETR4: PETR4_CLOSES })
    const service = createHeatmapService({ source, history, now: () => new Date('2026-11-03T14:00:00Z'), isTradingWindow: () => true })
    const snapshot = await service.snapshot()
    expect(snapshot.historyAvailable).toBe(true)
    expect(snapshot.universes.ibov[1]!.stocks[0]!.changes.all).toEqual({ percent: 500, baseDate: '1998-03-16' })
  })
})

describe('createCloseRecorder', () => {
  test('records every quoted close once per day, only after the session settles', async () => {
    let instant = new Date('2026-11-03T20:30:00Z')
    const recorded: Array<{ date: string; closes: TickerClose[] }> = []
    const source: MarketSource = { id: 'brapi', fetchIndexMembers: async () => MEMBERS, fetchQuotes: async () => QUOTES }
    const writer = { recordCloses: async (date: string, closes: TickerClose[]) => void recorded.push({ date, closes }), readjustRecentJumps: async () => 0 }
    const recorder = createCloseRecorder({ source, writer, now: () => instant })
    expect(await recorder.recordIfDue()).toBe(false)
    instant = new Date('2026-11-03T22:10:00Z')
    expect(await recorder.recordIfDue()).toBe(true)
    expect(await recorder.recordIfDue()).toBe(false)
    expect(recorded.map(({ date, closes }) => ({ date, tickers: closes.map((close) => close.ticker) }))).toEqual([{ date: '2026-11-03', tickers: ['PETR4', 'PETR3', 'ITUB4', 'BBAS3', 'TINY3'] }])
  })
})
