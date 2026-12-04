import { WORLD_SOURCES, isUsUniverse } from '@hypeinvest/contracts'
import type { Currency, HeatmapSector, HeatmapStock, Period, PeriodChange, Universe, UsUniverse } from '@hypeinvest/contracts'
import { z } from 'zod'
import type { Fetcher } from '../../../common/http/provider-http'
import { readJson, requestProvider } from '../../../common/http/provider-http'
import { sectorName } from '../../../common/market/sector-names'
import { groupedBySector } from '../shared/heatmap.builder'

export const TRADINGVIEW_PROVIDER = 'tradingview'

const PROVIDER_LABEL = 'TradingView'
const SCANNER_BASE_URL = 'https://scanner.tradingview.com'
const MULTI_MARKET_SCAN = 'global'
const LOGO_BASE_URL = 'https://s3-symbol-logo.tradingview.com'
const REQUEST_TIMEOUT_MS = 20_000
const MAX_ROWS = 10_000
const US_LISTED_EXCHANGES = ['NYSE', 'NASDAQ', 'AMEX']
const COMMON_SHARE = 'common'
const SHARE_CLASS_SUFFIX = /\s+((class|series)\s+[a-z0-9]+|pfd|pref|preferred|non-cum|units?)\b.*$/i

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
  'currency',
  'fundamental_currency_code',
  'exchange',
] as const

const PERIOD_COLUMNS: Record<Exclude<Period, '1d'>, (typeof COLUMNS)[number]> = {
  '30d': 'Perf.1M',
  ytd: 'Perf.YTD',
  '1y': 'Perf.Y',
  all: 'Perf.All',
}

const US_SYMBOLSETS: Record<UsUniverse, string | null> = {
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
  'us-all': null,
}

export type ScanTarget = {
  markets: string[]
  symbolset: string | null
  toCurrency: string | null
  listedExchanges: string[] | null
  excludesPreferred: boolean
}

export type ScanResult = { currency: Currency; sectors: HeatmapSector[] }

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
  currency: z.string().nullish(),
  fundamental_currency_code: z.string().nullish(),
  exchange: z.string().nullish(),
})

type ScannedRow = z.infer<typeof scannedRow>

const scanResponse = z.object({ data: z.array(z.object({ s: z.string(), d: z.array(z.unknown()) })).nullable() })

type ScannedStock = { companyKeys: string[]; sector: string; tradedValue: number; exchange: string; stock: HeatmapStock }

const WORLD_TARGETS = new Map(
  WORLD_SOURCES.map((source): [Universe, ScanTarget] => [
    source.id,
    { markets: source.markets, symbolset: source.symbolset, toCurrency: source.toCurrency, listedExchanges: null, excludesPreferred: false },
  ]),
)

export function scanTargetFor(universe: Universe): ScanTarget | null {
  if (isUsUniverse(universe)) {
    const symbolset = US_SYMBOLSETS[universe]
    return { markets: ['america'], symbolset, toCurrency: null, listedExchanges: symbolset ? null : US_LISTED_EXCHANGES, excludesPreferred: true }
  }
  return WORLD_TARGETS.get(universe) ?? null
}

function allCompaniesFilter(listedExchanges: string[] | null): object[] {
  const filter: object[] = [
    { left: 'type', operation: 'equal', right: 'stock' },
    { left: 'is_primary', operation: 'equal', right: true },
    { left: 'market_cap_basic', operation: 'nempty' },
  ]
  if (listedExchanges) filter.push({ left: 'exchange', operation: 'in_range', right: listedExchanges })
  return filter
}

export function scanRequestFor(target: ScanTarget): object {
  const base = {
    columns: COLUMNS,
    markets: target.markets,
    range: [0, MAX_ROWS],
    sort: { sortBy: 'market_cap_basic', sortOrder: 'desc' },
    ...(target.toCurrency ? { price_conversion: { to_currency: target.toCurrency } } : {}),
  }
  if (target.symbolset) return { ...base, symbols: { symbolset: [target.symbolset] } }
  return { ...base, filter: allCompaniesFilter(target.listedExchanges) }
}

export function scanUrlFor(target: ScanTarget): string {
  const [onlyMarket] = target.markets
  return `${SCANNER_BASE_URL}/${target.markets.length === 1 && onlyMarket ? onlyMarket : MULTI_MARKET_SCAN}/scan`
}

function rowOf(values: unknown[]): ScannedRow | null {
  const parsed = scannedRow.safeParse(Object.fromEntries(COLUMNS.map((column, index) => [column, values[index]])))
  return parsed.success ? parsed.data : null
}

function isPreferredShare(row: ScannedRow): boolean {
  return row.typespecs != null && row.typespecs.length > 0 && !row.typespecs.includes(COMMON_SHARE)
}

function companyKeysOf(row: ScannedRow): string[] {
  const description = row.description?.trim() || row.name
  const currency = row.fundamental_currency_code ?? ''
  return [`name:${description.replace(SHARE_CLASS_SUFFIX, '').toLowerCase()}|${currency}`, `cap:${Math.round(row.market_cap_basic)}|${currency}`]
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
    companyKeys: companyKeysOf(row),
    sector: sectorName(row.sector),
    tradedValue: (row.volume ?? 0) * row.close,
    exchange: row.exchange ?? '',
    stock: {
      ticker,
      name: row.description?.trim() || ticker,
      price: row.close,
      size: row.market_cap_basic,
      indexWeight: null,
      marketCap: row.market_cap_basic,
      logoUrl: row.logoid ? `${LOGO_BASE_URL}/${row.logoid}.svg` : null,
      changes: periodChanges(row),
      ...(row.currency ? { currency: row.currency } : {}),
      ...(row.fundamental_currency_code ? { marketCapCurrency: row.fundamental_currency_code } : {}),
    },
  }
}

function mostTradedShareClassPerCompany(stocks: ScannedStock[]): ScannedStock[] {
  const companies: ScannedStock[] = []
  const companyIndexByKey = new Map<string, number>()
  for (const candidate of stocks) {
    const index = candidate.companyKeys.map((key) => companyIndexByKey.get(key)).find((found) => found !== undefined)
    if (index === undefined) {
      for (const key of candidate.companyKeys) companyIndexByKey.set(key, companies.length)
      companies.push(candidate)
      continue
    }
    for (const key of candidate.companyKeys) companyIndexByKey.set(key, index)
    if (candidate.tradedValue > (companies[index]?.tradedValue ?? 0)) companies[index] = candidate
  }
  return companies
}

function withUniqueTickers(stocks: ScannedStock[]): ScannedStock[] {
  const counts = new Map<string, number>()
  for (const { stock } of stocks) counts.set(stock.ticker, (counts.get(stock.ticker) ?? 0) + 1)
  return stocks.map((entry) =>
    (counts.get(entry.stock.ticker) ?? 0) > 1 && entry.exchange
      ? { ...entry, stock: { ...entry.stock, ticker: `${entry.exchange}:${entry.stock.ticker}` } }
      : entry,
  )
}

function mostCommon(values: string[]): string | null {
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

function withoutSnapshotCurrency(stock: HeatmapStock, currency: Currency): HeatmapStock {
  const { currency: priceCurrency, marketCapCurrency, ...rest } = stock
  return {
    ...rest,
    ...(priceCurrency && priceCurrency !== currency ? { currency: priceCurrency } : {}),
    ...(marketCapCurrency && marketCapCurrency !== currency ? { marketCapCurrency } : {}),
  }
}

export type ScanReading = { fallbackCurrency: Currency; excludesPreferred: boolean }

export function sectorsFromScan(body: unknown, { fallbackCurrency, excludesPreferred }: ScanReading): ScanResult {
  const parsed = scanResponse.safeParse(body)
  if (!parsed.success) throw new Error(`${PROVIDER_LABEL}: resposta inesperada da lista de ações`)
  const rows = (parsed.data.data ?? [])
    .map((item) => rowOf(item.d))
    .filter((row): row is ScannedRow => row !== null && !(excludesPreferred && isPreferredShare(row)))
  const stocks = withUniqueTickers(mostTradedShareClassPerCompany(rows.map(scannedStock)))
  const currency = mostCommon(stocks.flatMap(({ stock }) => (stock.currency ? [stock.currency] : []))) ?? fallbackCurrency
  return {
    currency,
    sectors: groupedBySector(stocks.map(({ sector, stock }) => ({ sector, stock: withoutSnapshotCurrency(stock, currency) }))),
  }
}

export async function fetchTradingViewSectors(fetcher: Fetcher, target: ScanTarget, fallbackCurrency: Currency): Promise<ScanResult> {
  const response = await requestProvider(fetcher, PROVIDER_LABEL, scanUrlFor(target), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(scanRequestFor(target)),
    timeoutMs: REQUEST_TIMEOUT_MS,
  })
  return sectorsFromScan(await readJson(response, PROVIDER_LABEL), { fallbackCurrency, excludesPreferred: target.excludesPreferred })
}
