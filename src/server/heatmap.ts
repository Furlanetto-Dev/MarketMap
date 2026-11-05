import { totalSize } from '../shared/heatmap'
import type { HeatmapSector, HeatmapStock, Period, PeriodChange, QuoteSourceId } from '../shared/heatmap'
import { HISTORY_RANGES } from '../shared/heatmap'
import type { B3Universe } from '../shared/universes'
import type { IndexMember, Quote } from './market'
import type { RangeBases } from './price-history'

export type HeatmapInputs = {
  members: IndexMember[]
  quotes: Map<string, Quote>
  basesOf: (ticker: string) => RangeBases
  source: QuoteSourceId
  historyAvailable: boolean
  fetchedAt: Date
}

export type B3Snapshot = {
  source: QuoteSourceId
  fetchedAt: string
  historyAvailable: boolean
  universes: Record<B3Universe, HeatmapSector[]>
}

export type SectorEntry = { sector: string; stock: HeatmapStock }

type StockSizing = { name: string; size: number; indexWeight: number | null }

function bySizeDescending(a: HeatmapStock, b: HeatmapStock): number {
  return b.size - a.size
}

function bySectorSizeDescending(a: HeatmapSector, b: HeatmapSector): number {
  return totalSize(b.stocks) - totalSize(a.stocks)
}

function periodChanges(quote: Quote, bases: RangeBases): Partial<Record<Period, PeriodChange>> {
  const changes: Partial<Record<Period, PeriodChange>> = { '1d': { percent: quote.changePercent, baseDate: null } }
  for (const range of HISTORY_RANGES) {
    const base = bases[range]
    if (base) changes[range] = { percent: (quote.price / base.close - 1) * 100, baseDate: base.date }
  }
  return changes
}

function heatmapStock(ticker: string, quote: Quote, { name, size, indexWeight }: StockSizing, bases: RangeBases): HeatmapStock {
  return {
    ticker,
    name,
    price: quote.price,
    size,
    indexWeight,
    marketCap: quote.marketCap,
    logoUrl: quote.logoUrl,
    changes: periodChanges(quote, bases),
  }
}

export function groupedBySector(entries: SectorEntry[]): HeatmapSector[] {
  const stocksBySector = new Map<string, HeatmapStock[]>()
  for (const { sector, stock } of entries) {
    const sectorStocks = stocksBySector.get(sector) ?? []
    sectorStocks.push(stock)
    stocksBySector.set(sector, sectorStocks)
  }
  return [...stocksBySector]
    .map(([name, stocks]) => ({ name, stocks: stocks.sort(bySizeDescending) }))
    .sort(bySectorSizeDescending)
}

function companyKey(quote: Quote): string {
  return `${quote.companyName}|${quote.marketCap}`
}

export function companyRepresentatives(quotes: Map<string, Quote>): Array<[string, Quote]> {
  const mostTradedByCompany = new Map<string, [string, Quote]>()
  for (const entry of quotes) {
    const quote = entry[1]
    if (quote.marketCap === null) continue
    const current = mostTradedByCompany.get(companyKey(quote))
    if (!current || quote.financialVolume > current[1].financialVolume) mostTradedByCompany.set(companyKey(quote), entry)
  }
  return [...mostTradedByCompany.values()]
}

function ibovespaSectors({ members, quotes, basesOf }: HeatmapInputs): HeatmapSector[] {
  return groupedBySector(
    members.flatMap((member) => {
      const quote = quotes.get(member.ticker)
      if (!quote) return []
      const sizing = { name: member.name, size: member.weight, indexWeight: member.weight }
      return [{ sector: quote.sector, stock: heatmapStock(member.ticker, quote, sizing, basesOf(member.ticker)) }]
    }),
  )
}

function b3Sectors({ members, quotes, basesOf }: HeatmapInputs): HeatmapSector[] {
  const membersByTicker = new Map(members.map((member) => [member.ticker, member]))
  return groupedBySector(
    companyRepresentatives(quotes).map(([ticker, quote]) => {
      const member = membersByTicker.get(ticker)
      const sizing = { name: member?.name ?? quote.companyName, size: quote.marketCap ?? 0, indexWeight: member?.weight ?? null }
      return { sector: quote.sector, stock: heatmapStock(ticker, quote, sizing, basesOf(ticker)) }
    }),
  )
}

export function heatmapTickers(members: IndexMember[], quotes: Map<string, Quote>): string[] {
  return [...new Set([...members.map((member) => member.ticker), ...companyRepresentatives(quotes).map(([ticker]) => ticker)])]
}

export function buildHeatmap(inputs: HeatmapInputs): B3Snapshot {
  return {
    source: inputs.source,
    fetchedAt: inputs.fetchedAt.toISOString(),
    historyAvailable: inputs.historyAvailable,
    universes: { ibov: ibovespaSectors(inputs), b3: b3Sectors(inputs) },
  }
}
