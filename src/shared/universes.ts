export const MARKETS = ['br', 'us'] as const

export type Market = (typeof MARKETS)[number]

export type Currency = 'BRL' | 'USD'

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

export const UNIVERSES = [...B3_UNIVERSES, ...US_UNIVERSES] as const

export type UsUniverse = (typeof US_UNIVERSES)[number]

export type B3Universe = (typeof B3_UNIVERSES)[number]

export type Universe = (typeof UNIVERSES)[number]

export const DEFAULT_UNIVERSE: Universe = 'b3'

export type SizeMeasure = 'index-weight' | 'market-cap'

export type UniverseInfo = {
  id: Universe
  label: string
  market: Market
  sizedBy: SizeMeasure
  maxZoom: number
  searchTerms: string[]
}

export type MarketInfo = { name: string; currency: Currency; searchTerms: string[] }

export const MARKET_INFO: Record<Market, MarketInfo> = {
  us: { name: 'EUA', currency: 'USD', searchTerms: ['Estados Unidos', 'USA', 'United States', 'América', 'americana', 'gringa'] },
  br: { name: 'Brasil', currency: 'BRL', searchTerms: ['Brazil', 'B3', 'Bovespa', 'real'] },
}

const SMALL_INDEX_MAX_ZOOM = 12
const BROAD_INDEX_MAX_ZOOM = 64

function usIndex(id: UsUniverse, label: string, searchTerms: string[], maxZoom = SMALL_INDEX_MAX_ZOOM): UniverseInfo {
  return { id, label, market: 'us', sizedBy: 'market-cap', maxZoom, searchTerms }
}

export const UNIVERSE_CATALOG: readonly UniverseInfo[] = [
  { id: 'ibov', label: 'Ibovespa', market: 'br', sizedBy: 'index-weight', maxZoom: SMALL_INDEX_MAX_ZOOM, searchTerms: ['IBOV', 'Bovespa'] },
  { id: 'b3', label: 'B3', market: 'br', sizedBy: 'market-cap', maxZoom: BROAD_INDEX_MAX_ZOOM, searchTerms: ['todas', 'todas as empresas da B3'] },
  usIndex('sp500', 'S&P 500', ['SPX', 'SP500', 'S&P']),
  usIndex('nasdaq100', 'Nasdaq-100', ['NDX', 'Nasdaq 100']),
  usIndex('dj-industrial', 'Dow Jones Industrial', ['DJI', 'DJIA', 'Dow 30']),
  usIndex('nasdaq-composite', 'Nasdaq Composite', ['IXIC', 'Nasdaq'], BROAD_INDEX_MAX_ZOOM),
  usIndex('dj-composite', 'Dow Jones Composite', ['DJA', 'Dow 65']),
  usIndex('dj-transportation', 'Dow Jones Transportation', ['DJT', 'transporte']),
  usIndex('dj-utility', 'Dow Jones Utility', ['DJU', 'utilidades', 'energia']),
  usIndex('kbw-bank', 'KBW Nasdaq Bank', ['BKX', 'bancos', 'banks']),
  usIndex('russell1000', 'Russell 1000', ['RUI'], BROAD_INDEX_MAX_ZOOM),
  usIndex('russell2000', 'Russell 2000', ['RUT', 'small caps'], BROAD_INDEX_MAX_ZOOM),
  usIndex('russell3000', 'Russell 3000', ['RUA'], BROAD_INDEX_MAX_ZOOM),
  usIndex('us-all', 'Todas as empresas dos EUA', ['all', 'todas', 'mercado inteiro'], BROAD_INDEX_MAX_ZOOM),
]

const INFO_BY_ID = new Map(UNIVERSE_CATALOG.map((info) => [info.id, info]))

function isOneOf<T extends string>(options: readonly T[], value: string): value is T {
  return (options as readonly string[]).includes(value)
}

export function isUniverse(value: string): value is Universe {
  return isOneOf(UNIVERSES, value)
}

export function isUsUniverse(universe: Universe): universe is UsUniverse {
  return isOneOf(US_UNIVERSES, universe)
}

export function universeInfo(universe: Universe): UniverseInfo {
  const info = INFO_BY_ID.get(universe)
  if (!info) throw new Error(`fonte desconhecida: ${universe}`)
  return info
}

export function currencyOf(universe: Universe): Currency {
  return MARKET_INFO[universeInfo(universe).market].currency
}
