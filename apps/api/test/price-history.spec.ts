import type { HeatmapStock } from '@hypeinvest/contracts'
import { describe, expect, it } from 'vitest'
import { lastWeekdayOnOrBefore } from '@/common/time/dates'
import { stockHistory, stockHistoryFromCloses } from '@/modules/markets/shared/price-history'
import type { PriceHistory } from '@/modules/markets/shared/price-history'

const petr4: HeatmapStock = {
  ticker: 'PETR4',
  name: 'Petrobras',
  price: 41.78,
  size: 540_000_000_000,
  indexWeight: 0.08,
  marketCap: 540_000_000_000,
  logoUrl: null,
  changes: { '30d': { percent: -20.74, baseDate: '2026-10-30' } },
}

function historyWith(closes: { date: string; close: number }[]): PriceHistory {
  return {
    lastClosesOnOrBefore: async (tickers, date) => {
      const point = closes.findLast((item) => item.date <= date) ?? closes[0]
      return point ? new Map(tickers.map((ticker) => [ticker, point])) : new Map()
    },
    firstCloses: async (tickers) => {
      const first = closes[0]
      return first ? new Map(tickers.map((ticker) => [ticker, first])) : new Map()
    },
    closesFrom: async (_ticker, fromDate) => closes.filter((item) => item.date >= fromDate),
  }
}

describe('lastWeekdayOnOrBefore', () => {
  it('returns the same date on weekdays and rolls back to Friday on weekends', () => {
    expect(lastWeekdayOnOrBefore('2026-12-04')).toBe('2026-12-04') // Friday
    expect(lastWeekdayOnOrBefore('2026-12-05')).toBe('2026-12-04') // Saturday
    expect(lastWeekdayOnOrBefore('2026-12-06')).toBe('2026-12-04') // Sunday
    expect(lastWeekdayOnOrBefore('2026-12-07')).toBe('2026-12-07') // Monday
  })
})

describe('stockHistory withLivePrice on weekends and weekdays', () => {
  it('appends the latest quote at Friday on Saturday when the last stored close is older', async () => {
    const history = historyWith([{ date: '2026-10-30', close: 52.71 }])

    const result = await stockHistory(history, petr4, '30d', '2026-12-05')

    expect(result).toEqual({
      ticker: 'PETR4',
      range: '30d',
      points: [
        { date: '2026-10-30', close: 52.71 },
        { date: '2026-12-04', close: 41.78 },
      ],
      low: 41.78,
      high: 52.71,
    })
  })

  it('appends the latest quote at Friday on Sunday when the last stored close is Thursday', async () => {
    const history = historyWith([
      { date: '2026-11-05', close: 40.0 },
      { date: '2026-12-03', close: 41.2 },
    ])

    const result = await stockHistory(history, petr4, '30d', '2026-12-06')

    expect(result.points).toEqual([
      { date: '2026-11-05', close: 40.0 },
      { date: '2026-12-03', close: 41.2 },
      { date: '2026-12-04', close: 41.78 },
    ])
  })

  it('does not append a duplicate point on Saturday when Friday close is already stored', () => {
    const result = stockHistoryFromCloses(
      petr4,
      '30d',
      [
        { date: '2026-11-05', close: 40.0 },
        { date: '2026-12-04', close: 41.78 },
      ],
      '2026-12-05',
    )

    expect(result.points).toEqual([
      { date: '2026-11-05', close: 40.0 },
      { date: '2026-12-04', close: 41.78 },
    ])
  })

  it('appends today on a weekday only when today is not yet stored', () => {
    const withoutToday = stockHistoryFromCloses(petr4, '30d', [{ date: '2026-12-03', close: 41.0 }], '2026-12-04')
    expect(withoutToday.points).toEqual([
      { date: '2026-12-03', close: 41.0 },
      { date: '2026-12-04', close: 41.78 },
    ])

    const withToday = stockHistoryFromCloses(
      petr4,
      '30d',
      [
        { date: '2026-12-03', close: 41.0 },
        { date: '2026-12-04', close: 41.78 },
      ],
      '2026-12-04',
    )
    expect(withToday.points).toEqual([
      { date: '2026-12-03', close: 41.0 },
      { date: '2026-12-04', close: 41.78 },
    ])
  })

  it('returns empty points and null bounds when no closes exist', async () => {
    const result = await stockHistory(historyWith([]), petr4, '30d', '2026-12-05')
    expect(result).toEqual({ ticker: 'PETR4', range: '30d', points: [], low: null, high: null })
  })
})
