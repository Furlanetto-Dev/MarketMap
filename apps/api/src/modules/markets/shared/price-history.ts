import { HISTORY_RANGES } from '@hypeinvest/contracts'
import type { HeatmapStock, HistoryPoint, HistoryRange, StockHistory } from '@hypeinvest/contracts'
import { lastWeekdayOnOrBefore, rangeBaseDate } from '@/common/time/dates'

export type PriceHistory = {
  lastClosesOnOrBefore(tickers: string[], date: string): Promise<Map<string, HistoryPoint>>
  firstCloses(tickers: string[]): Promise<Map<string, HistoryPoint>>
  closesFrom(ticker: string, fromDate: string): Promise<HistoryPoint[]>
}

export type RangeBases = Partial<Record<HistoryRange, HistoryPoint>>

const MAX_HISTORY_POINTS = 600

async function closesOnRangeStart(history: PriceHistory, tickers: string[], range: HistoryRange, today: string): Promise<Map<string, HistoryPoint>> {
  const baseDate = rangeBaseDate(range, today)
  return baseDate === null ? new Map() : history.lastClosesOnOrBefore(tickers, baseDate)
}

export async function rangeBasesFor(history: PriceHistory, tickers: string[], today: string): Promise<Map<string, RangeBases>> {
  const [firstCloses, ...closesByRange] = await Promise.all([
    history.firstCloses(tickers),
    ...HISTORY_RANGES.map((range) => closesOnRangeStart(history, tickers, range, today)),
  ])
  const basesByTicker = new Map<string, RangeBases>()
  for (const ticker of tickers) {
    const bases: RangeBases = {}
    HISTORY_RANGES.forEach((range, index) => {
      const base = closesByRange[index]?.get(ticker) ?? firstCloses.get(ticker)
      if (base) bases[range] = base
    })
    basesByTicker.set(ticker, bases)
  }
  return basesByTicker
}

function withLivePrice(points: HistoryPoint[], price: number, today: string): HistoryPoint[] {
  const last = points.at(-1)
  const effectiveDate = lastWeekdayOnOrBefore(today)
  if (!last || last.date >= effectiveDate) return points
  return [...points, { date: effectiveDate, close: price }]
}

function thinned(points: HistoryPoint[], maxPoints: number): HistoryPoint[] {
  if (points.length <= maxPoints) return points
  const step = Math.ceil(points.length / maxPoints)
  const lastIndex = points.length - 1
  return points.filter((_, index) => index % step === 0 || index === lastIndex)
}

function closeOf(point: HistoryPoint): number {
  return point.close
}

function historyOf(stock: HeatmapStock, range: HistoryRange, closes: HistoryPoint[], today: string): StockHistory {
  const points = withLivePrice(closes, stock.price, today)
  const prices = points.map(closeOf)
  return {
    ticker: stock.ticker,
    range,
    points: thinned(points, MAX_HISTORY_POINTS),
    low: prices.length > 0 ? Math.min(...prices) : null,
    high: prices.length > 0 ? Math.max(...prices) : null,
  }
}

export async function stockHistory(history: PriceHistory, stock: HeatmapStock, range: HistoryRange, today: string): Promise<StockHistory> {
  const base = (await rangeBasesFor(history, [stock.ticker], today)).get(stock.ticker)?.[range]
  const closes = base ? await history.closesFrom(stock.ticker, base.date) : []
  return historyOf(stock, range, closes, today)
}

export function stockHistoryFromCloses(
  stock: HeatmapStock,
  range: HistoryRange,
  ascendingCloses: HistoryPoint[],
  today: string,
): StockHistory {
  const baseDate = rangeBaseDate(range, today)
  const baseIndex = baseDate === null ? 0 : Math.max(0, ascendingCloses.findLastIndex((point) => point.date <= baseDate))
  return historyOf(stock, range, ascendingCloses.slice(baseIndex), today)
}
