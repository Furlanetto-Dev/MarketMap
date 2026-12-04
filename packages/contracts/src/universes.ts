import { WORLD_COUNTRIES, WORLD_SOURCES } from '@contracts/world-sources.js'

export type Market = string

export type Currency = string

export const US_UNIVERSES = [
  'sp500',
  'nasdaq100',
  'dj-industrial',
  'nasdaq-composite',
  'dj-composite',
  'dj-transportation',
  'dj-utility',
  'kbw-bank',
  'russell1000',
  'russell2000',
  'russell3000',
  'us-all',
] as const

export const B3_UNIVERSES = ['ibov', 'b3'] as const

export type UsUniverse = (typeof US_UNIVERSES)[number]

export type B3Universe = (typeof B3_UNIVERSES)[number]

export type Universe = string

export const DEFAULT_UNIVERSE: Universe = 'b3'

export const LEGACY_HISTORY_UNIVERSE: B3Universe = 'b3'

export type SizeMeasure = 'index-weight' | 'market-cap'

export type UniverseInfo = {
  id: Universe
  label: string
  title: string
  market: Market
  sizedBy: SizeMeasure
  maxZoom: number
  searchTerms: string[]
}

export type MarketInfo = { name: string; flag: string; currency: Currency; searchTerms: string[] }

const SMALL_INDEX_MAX_ZOOM = 12
const WORLD_INDEX_MAX_ZOOM = 24
const BROAD_INDEX_MAX_ZOOM = 64
const ALL_COMPANIES_LABEL = 'Todas as empresas'

const FIRST_MARKETS: Record<Market, MarketInfo> = {
  us: {
    name: 'EUA',
    flag: 'us',
    currency: 'USD',
    searchTerms: ['Estados Unidos', 'USA', 'United States', 'América', 'americana', 'gringa', 'NYSE', 'New York Stock Exchange', 'Nasdaq'],
  },
  br: { name: 'Brasil', flag: 'br', currency: 'BRL', searchTerms: ['Brazil', 'B3', 'Bovespa', 'Brasil Bolsa Balcão', 'real'] },
}

const WORLD_MARKETS: Array<[Market, MarketInfo]> = WORLD_COUNTRIES.filter((country) => !FIRST_MARKETS[country.code.toLowerCase()])
  .map((country): [Market, MarketInfo] => [
    country.code.toLowerCase(),
    { name: country.name, flag: country.code.toLowerCase(), currency: '', searchTerms: [country.englishName, ...country.exchanges] },
  ])
  .sort(([, a], [, b]) => a.name.localeCompare(b.name, 'pt-BR'))

export const MARKET_INFO: Record<Market, MarketInfo> = { ...FIRST_MARKETS, ...Object.fromEntries(WORLD_MARKETS) }

export const MARKETS: readonly Market[] = [...Object.keys(FIRST_MARKETS), ...WORLD_MARKETS.map(([market]) => market)]

function usIndex(id: UsUniverse, label: string, searchTerms: string[], maxZoom = SMALL_INDEX_MAX_ZOOM): UniverseInfo {
  return { id, label, title: label, market: 'us', sizedBy: 'market-cap', maxZoom, searchTerms }
}

function worldTitle(label: string, market: Market): string {
  return label === ALL_COMPANIES_LABEL ? `${MARKET_INFO[market]?.name ?? market}: todas as empresas` : label
}

const WORLD_CATALOG: UniverseInfo[] = WORLD_SOURCES.map((source) => {
  const market = source.country.toLowerCase()
  return {
    id: source.id,
    label: source.label,
    title: worldTitle(source.label, market),
    market,
    sizedBy: 'market-cap',
    maxZoom: source.symbolset === null ? BROAD_INDEX_MAX_ZOOM : WORLD_INDEX_MAX_ZOOM,
    searchTerms: source.label === ALL_COMPANIES_LABEL ? ['todas', 'all', ...source.searchTerms] : source.searchTerms,
  }
})

export const UNIVERSE_CATALOG: readonly UniverseInfo[] = [
  usIndex('sp500', 'S&P 500', ['SPX', 'SP500', 'S&P']),
  usIndex('nasdaq100', 'Nasdaq-100', ['NDX', 'Nasdaq 100']),
  usIndex('dj-industrial', 'Dow Jones Industrial', ['DJI', 'DJIA', 'Dow 30']),
  usIndex('nasdaq-composite', 'Nasdaq Composite', ['IXIC'], BROAD_INDEX_MAX_ZOOM),
  usIndex('dj-composite', 'Dow Jones Composite', ['DJA', 'Dow 65']),
  usIndex('dj-transportation', 'Dow Jones Transportation', ['DJT', 'transporte']),
  usIndex('dj-utility', 'Dow Jones Utility', ['DJU', 'utilidades', 'energia']),
  usIndex('kbw-bank', 'KBW Nasdaq Bank', ['BKX', 'bancos', 'banks']),
  usIndex('russell1000', 'Russell 1000', ['RUI'], BROAD_INDEX_MAX_ZOOM),
  usIndex('russell2000', 'Russell 2000', ['RUT', 'small caps'], BROAD_INDEX_MAX_ZOOM),
  usIndex('russell3000', 'Russell 3000', ['RUA'], BROAD_INDEX_MAX_ZOOM),
  usIndex('us-all', 'Todas as empresas dos EUA', ['all', 'todas', 'mercado inteiro'], BROAD_INDEX_MAX_ZOOM),
  { id: 'ibov', label: 'Ibovespa', title: 'Ibovespa', market: 'br', sizedBy: 'index-weight', maxZoom: SMALL_INDEX_MAX_ZOOM, searchTerms: ['IBOV', 'Bovespa'] },
  { id: 'b3', label: 'B3', title: 'B3', market: 'br', sizedBy: 'market-cap', maxZoom: BROAD_INDEX_MAX_ZOOM, searchTerms: ['todas', 'todas as empresas da B3'] },
  ...WORLD_CATALOG,
]

const INFO_BY_ID = new Map(UNIVERSE_CATALOG.map((info) => [info.id, info]))

function isOneOf<T extends string>(options: readonly T[], value: string): value is T {
  return (options as readonly string[]).includes(value)
}

export function isUniverse(value: string): value is Universe {
  return INFO_BY_ID.has(value)
}

export function isUsUniverse(universe: Universe): universe is UsUniverse {
  return isOneOf(US_UNIVERSES, universe)
}

export function isB3Universe(universe: Universe): universe is B3Universe {
  return isOneOf(B3_UNIVERSES, universe)
}

const UNKNOWN_MARKET: MarketInfo = { name: '', flag: '', currency: '', searchTerms: [] }

export function marketInfo(market: Market): MarketInfo {
  return MARKET_INFO[market] ?? UNKNOWN_MARKET
}

export function universeInfo(universe: Universe): UniverseInfo {
  const info = INFO_BY_ID.get(universe)
  if (!info) throw new Error(`fonte desconhecida: ${universe}`)
  return info
}
