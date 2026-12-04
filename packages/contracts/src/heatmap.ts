import type { Currency, Universe } from '@contracts/universes.js'

export type QuoteSourceId = 'brapi' | 'fake' | 'tradingview'

export const PERIODS = ['1d', '30d', 'ytd', '1y', 'all'] as const

export type Period = (typeof PERIODS)[number]

export const HISTORY_RANGES = ['30d', 'ytd', '1y', 'all'] as const

export type HistoryRange = (typeof HISTORY_RANGES)[number]

export type PeriodChange = {
  percent: number
  baseDate: string | null
}

export type HeatmapStock = {
  ticker: string
  name: string
  price: number
  size: number
  indexWeight: number | null
  marketCap: number | null
  logoUrl: string | null
  changes: Partial<Record<Period, PeriodChange>>
  currency?: Currency
  marketCapCurrency?: Currency
}

export type HeatmapSector = {
  name: string
  stocks: HeatmapStock[]
}

export type HeatmapSnapshot = {
  universe: Universe
  source: QuoteSourceId
  currency: Currency
  fetchedAt: string
  historyAvailable: boolean
  chartAvailable: boolean
  sectors: HeatmapSector[]
}

export type HistoryPoint = {
  date: string
  close: number
}

export type StockHistory = {
  ticker: string
  range: HistoryRange
  points: HistoryPoint[]
  low: number | null
  high: number | null
}

function isOneOf<T extends string>(options: readonly T[], value: string): value is T {
  return (options as readonly string[]).includes(value)
}

export function isHistoryRange(value: string): value is HistoryRange {
  return isOneOf(HISTORY_RANGES, value)
}

export function isPeriod(value: string): value is Period {
  return isOneOf(PERIODS, value)
}

export function changeFor(stock: HeatmapStock, period: Period): number | null {
  return stock.changes[period]?.percent ?? null
}

export function totalSize(stocks: HeatmapStock[]): number {
  return stocks.reduce((sum, stock) => sum + stock.size, 0)
}

export function weightedChangePercent(stocks: HeatmapStock[], period: Period): number | null {
  let size = 0
  let weightedSum = 0
  for (const stock of stocks) {
    const change = changeFor(stock, period)
    if (change === null) continue
    size += stock.size
    weightedSum += stock.size * change
  }
  return size > 0 ? weightedSum / size : null
}

export type LocatedStock = { stock: HeatmapStock; sectorName: string }

export function locateStock(sectors: HeatmapSector[], ticker: string): LocatedStock | null {
  for (const sector of sectors) {
    const stock = sector.stocks.find((candidate) => candidate.ticker === ticker)
    if (stock) return { stock, sectorName: sector.name }
  }
  return null
}
