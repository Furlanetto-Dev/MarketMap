import { MARKETS, UNIVERSE_CATALOG, marketInfo } from '@hypeinvest/contracts/universes'
import type { Market, UniverseInfo } from '@hypeinvest/contracts/universes'

const DIACRITICS = /[̀-ͯ]/g
const WORD_SEPARATOR = /\s+/

export type SourceGroup = { market: Market; sources: UniverseInfo[] }

function normalized(text: string): string {
  return text.normalize('NFD').replace(DIACRITICS, '').toLowerCase().trim()
}

function searchableTextOf(info: UniverseInfo): string {
  const market = marketInfo(info.market)
  return normalized([info.label, ...info.searchTerms, market.name, ...market.searchTerms].join(' | '))
}

const MARKET_RANK = new Map(MARKETS.map((market, rank) => [market, rank]))

function marketRankOf(info: UniverseInfo): number {
  return MARKET_RANK.get(info.market) ?? MARKETS.length
}

const SEARCHABLE = [...UNIVERSE_CATALOG]
  .sort((a, b) => marketRankOf(a) - marketRankOf(b))
  .map((info) => ({ info, text: searchableTextOf(info) }))

export function matchingSources(query: string): UniverseInfo[] {
  const words = normalized(query).split(WORD_SEPARATOR).filter(Boolean)
  return SEARCHABLE.filter(({ text }) => words.every((word) => text.includes(word))).map(({ info }) => info)
}

export function groupedByMarket(sources: UniverseInfo[]): SourceGroup[] {
  return MARKETS.map((market) => ({ market, sources: sources.filter((source) => source.market === market) })).filter((group) => group.sources.length > 0)
}
