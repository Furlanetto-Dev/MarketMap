import { z } from 'zod'
import type { HeatmapSector, HeatmapStock, Period, PeriodChange } from '../shared/heatmap'
import type { UsUniverse } from '../shared/universes'
import { groupedBySector } from './heatmap'
import { readJson, requestProvider } from './http'
import type { Fetcher } from './http'
import { sectorName } from './sector-names'

export const TRADINGVIEW_PROVIDER = 'tradingview'

const PROVIDER_LABEL = 'TradingView'
const SCAN_URL = 'https://scanner.tradingview.com/america/scan'
const LOGO_BASE_URL = 'https://s3-symbol-logo.tradingview.com'
const REQUEST_TIMEOUT_MS = 20_000
const MAX_ROWS = 10_000
const LISTED_EXCHANGES = ['NYSE', 'NASDAQ', 'AMEX']
const COMMON_SHARE = 'common'
const SHARE_CLASS_SUFFIX = /\s+(class|series)\s+[a-z0-9]+\b.*$/i

const COLUMNS = [
  'name',
  'description',
  'close',
  'change',
  'market_cap_basic',
  'sector',
  'Perf.1M',
  'Perf.YTD',
  'Perf.Y',
  'Perf.All',
  'logoid',
  'volume',
  'typespecs',
] as const

const PERIOD_COLUMNS: Record<Exclude<Period, '1d'>, (typeof COLUMNS)[number]> = {
  '30d': 'Perf.1M',
  ytd: 'Perf.YTD',
  '1y': 'Perf.Y',
  all: 'Perf.All',
}

const INDEX_SYMBOLSETS: Record<Exclude<UsUniverse, 'us-all'>, string> = {
  sp500: 'SYML:SP;SPX',
  nasdaq100: 'SYML:NASDAQ;NDX',
  'nasdaq-composite': 'SYML:NASDAQ;IXIC',
  'dj-industrial': 'SYML:DJ;DJI',
  'dj-composite': 'SYML:DJ;DJA',
  'dj-transportation': 'SYML:DJ;DJT',
  'dj-utility': 'SYML:DJ;DJU',
  'kbw-bank': 'SYML:NASDAQ;BKX',
  russell1000: 'SYML:TVC;RUI',
  russell2000: 'SYML:TVC;RUT',
  russell3000: 'SYML:TVC;RUA',
}

const LISTED_PRIMARY_STOCKS = [
  { left: 'type', operation: 'equal', right: 'stock' },
  { left: 'exchange', operation: 'in_range', right: LISTED_EXCHANGES },
  { left: 'is_primary', operation: 'equal', right: true },
]

const optionalNumber = z.number().finite().nullish()

const scannedRow = z.object({
  name: z.string().trim().min(1),
  description: z.string().nullish(),
  close: z.number().finite().positive(),
  change: z.number().finite(),
  market_cap_basic: z.number().finite().positive(),
  sector: z.string().nullish(),
  'Perf.1M': optionalNumber,
  'Perf.YTD': optionalNumber,
  'Perf.Y': optionalNumber,
  'Perf.All': optionalNumber,
  logoid: z.string().nullish(),
  volume: optionalNumber,
  typespecs: z.array(z.string()).nullish(),
})

type ScannedRow = z.infer<typeof scannedRow>

const scanResponse = z.object({ data: z.array(z.object({ s: z.string(), d: z.array(z.unknown()) })).nullable() })

type ScannedStock = { companyKey: string; sector: string; tradedValue: number; stock: HeatmapStock }

export function scanRequestFor(universe: UsUniverse): object {
  const base = { columns: COLUMNS, range: [0, MAX_ROWS], sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' } }
  if (universe === 'us-all') return { ...base, filter: LISTED_PRIMARY_STOCKS }
  return { ...base, symbols: { symbolset: [INDEX_SYMBOLSETS[universe]] } }
}

function rowOf(values: unknown[]): ScannedRow | null {
  const parsed = scannedRow.safeParse(Object.fromEntries(COLUMNS.map((column, index) => [column, values[index]])))
  return parsed.success ? parsed.data : null
}

function isPreferredShare(row: ScannedRow): boolean {
  return row.typespecs != null && row.typespecs.length > 0 && !row.typespecs.includes(COMMON_SHARE)
}

function companyKeyOf(row: ScannedRow): string {
  const description = row.description?.trim() || row.name
  return description.replace(SHARE_CLASS_SUFFIX, '').toLowerCase()
}

function periodChanges(row: ScannedRow): Partial<Record<Period, PeriodChange>> {
  const changes: Partial<Record<Period, PeriodChange>> = { '1d': { percent: row.change, baseDate: null } }
  for (const [period, column] of Object.entries(PERIOD_COLUMNS) as Array<[Exclude<Period, '1d'>, keyof ScannedRow]>) {
    const percent = row[column]
    if (typeof percent === 'number') changes[period] = { percent, baseDate: null }
  }
  return changes
}

function scannedStock(row: ScannedRow): ScannedStock {
  const ticker = row.name.toUpperCase()
  return {
    companyKey: companyKeyOf(row),
    sector: sectorName(row.sector),
    tradedValue: (row.volume ?? 0) * row.close,
    stock: {
      ticker,
      name: row.description?.trim() || ticker,
      price: row.close,
      size: row.market_cap_basic,
      indexWeight: null,
      marketCap: row.market_cap_basic,
      logoUrl: row.logoid ? `${LOGO_BASE_URL}/${row.logoid}.svg` : null,
      changes: periodChanges(row),
    },
  }
}

function mostTradedShareClassPerCompany(stocks: ScannedStock[]): ScannedStock[] {
  const byCompany = new Map<string, ScannedStock>()
  for (const candidate of stocks) {
    const current = byCompany.get(candidate.companyKey)
    if (!current || candidate.tradedValue > current.tradedValue) byCompany.set(candidate.companyKey, candidate)
  }
  return [...byCompany.values()]
}

export function sectorsFromScan(body: unknown): HeatmapSector[] {
  const parsed = scanResponse.safeParse(body)
  if (!parsed.success) throw new Error(`${PROVIDER_LABEL}: resposta inesperada da lista de ações`)
  const rows = (parsed.data.data ?? []).map((item) => rowOf(item.d)).filter((row): row is ScannedRow => row !== null && !isPreferredShare(row))
  return groupedBySector(mostTradedShareClassPerCompany(rows.map(scannedStock)).map(({ sector, stock }) => ({ sector, stock })))
}

export async function fetchTradingViewSectors(fetcher: Fetcher, universe: UsUniverse): Promise<HeatmapSector[]> {
  const response = await requestProvider(fetcher, PROVIDER_LABEL, SCAN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(scanRequestFor(universe)),
    timeoutMs: REQUEST_TIMEOUT_MS,
  })
  return sectorsFromScan(await readJson(response, PROVIDER_LABEL))
}
