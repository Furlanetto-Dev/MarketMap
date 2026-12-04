import { describe, expect, it } from 'vitest'
import { isWithinTradingWindow } from '../src/common/time/market-hours'
import { numberFromBrazilianDecimal } from '../src/modules/markets/b3/b3-ibovespa.client'
import { fetchBrapiQuotes } from '../src/modules/markets/b3/brapi-quotes.client'
import { closesFromHistory } from '../src/modules/markets/global/nasdaq-history.client'
import { sectorsFromScan } from '../src/modules/markets/global/tradingview.client'
import { buildHeatmap } from '../src/modules/markets/shared/heatmap.builder'

describe('B3 & Global domain helpers', () => {
  it('groups B3 stocks by sector and keeps most traded class per company', () => {
    const snapshot = buildHeatmap({
      members: [
        { ticker: 'PETR4', name: 'PETROBRAS', weight: 10 },
        { ticker: 'ITUB4', name: 'ITAU', weight: 8 },
      ],
      quotes: new Map([
        ['PETR3', { companyName: 'PETROBRAS', price: 42, changePercent: 1, sector: 'Petróleo, gás e carvão', logoUrl: null, marketCap: 500, financialVolume: 100 }],
        ['PETR4', { companyName: 'PETROBRAS', price: 40, changePercent: 2, sector: 'Petróleo, gás e carvão', logoUrl: null, marketCap: 500, financialVolume: 900 }],
        ['ITUB4', { companyName: 'ITAU', price: 35, changePercent: -1, sector: 'Financeiro', logoUrl: null, marketCap: 300, financialVolume: 400 }],
      ]),
      basesOf: () => ({}),
      source: 'brapi',
      historyAvailable: false,
      fetchedAt: new Date('2026-11-05T15:00:00Z'),
    })

    expect(snapshot.universes.b3.map((s) => s.name)).toEqual(['Petróleo, gás e carvão', 'Financeiro'])
    expect(snapshot.universes.b3[0]?.stocks.map((s) => s.ticker)).toEqual(['PETR4'])
  })

  it('drops fractional tickers when reading Brapi quotes and parses Brazilian decimals', async () => {
    const quotes = await fetchBrapiQuotes(async () => {
      return new Response(
        JSON.stringify({
          stocks: [
            { stock: 'PETR4', name: 'Petrobras', close: 38.5, change: 1.2, volume: 1000, market_cap: 500000, sector: 'Energy Minerals' },
            { stock: 'PETR4F', name: 'Petrobras Frac', close: 38.5, change: 1.2, volume: 10, market_cap: 500000, sector: 'Energy Minerals' },
          ],
        }),
        { status: 200 },
      )
    }, undefined)

    expect([...quotes.keys()]).toEqual(['PETR4'])
    expect(numberFromBrazilianDecimal('1.234,56')).toBeCloseTo(1234.56)
    expect(isWithinTradingWindow(new Date('2026-11-05T15:00:00Z'))).toBe(true)
    expect(isWithinTradingWindow(new Date('2026-11-08T15:00:00Z'))).toBe(false)
  })

  it('filters preferred US shares in TradingView scan and parses Nasdaq historical closes', () => {
    const scan = sectorsFromScan(
      {
        data: [
          { s: 'NASDAQ:AAPL', d: ['AAPL', 'Apple', 220, 1.5, 3_000_000_000_000, 'Electronic Technology', 5, 10, 20, 100, 'apple', 1000, ['common'], 'USD', 'USD', 'NASDAQ'] },
          { s: 'NYSE:PREF', d: ['PREF', 'Pref Co', 25, 0.2, 100_000_000, 'Finance', null, null, null, null, null, 100, ['preferred'], 'USD', 'USD', 'NYSE'] },
        ],
      },
      { fallbackCurrency: 'USD', excludesPreferred: true },
    )
    expect(scan.currency).toBe('USD')
    expect(scan.sectors.flatMap((s) => s.stocks.map((x) => x.ticker))).toEqual(['AAPL'])

    const closes = closesFromHistory({
      data: {
        tradesTable: {
          rows: [
            { date: '11/04/2026', close: '$227.30' },
            { date: '10/01/2026', close: '$220.00' },
          ],
        },
      },
    })
    expect(closes).toEqual([
      { date: '2026-10-01', close: 220 },
      { date: '2026-11-04', close: 227.3 },
    ])
  })
})
