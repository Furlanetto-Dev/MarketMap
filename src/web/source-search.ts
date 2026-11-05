import { MARKETS, MARKET_INFO, UNIVERSE_CATALOG } from '../shared/universes'
import type { Market, UniverseInfo } from '../shared/universes'

const DIACRITICS = /[̀-ͯ]/g
const WORD_SEPARATOR = /\s+/

export type SourceGroup = { market: Market; sources: UniverseInfo[] }

function normalized(text: string): string {
  return text.normalize('NFD').replace(DIACRITICS, '').toLowerCase().trim()
}

function searchableTextOf(info: UniverseInfo): string {
  const market = MARKET_INFO[info.market]
  return normalized([info.label, ...info.searchTerms, market.name, ...market.searchTerms].join(' | '))
}

const SEARCHABLE = UNIVERSE_CATALOG.map((info) => ({ info, text: searchableTextOf(info) }))

export function matchingSources(query: string): UniverseInfo[] {
  const words = normalized(query).split(WORD_SEPARATOR).filter(Boolean)
  return SEARCHABLE.filter(({ text }) => words.every((word) => text.includes(word))).map(({ info }) => info)
}

export function groupedByMarket(sources: UniverseInfo[]): SourceGroup[] {
  return MARKETS.map((market) => ({ market, sources: sources.filter((source) => source.market === market) })).filter((group) => group.sources.length > 0)
}
