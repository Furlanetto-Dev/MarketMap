export type SearchOption = { ticker: string; name: string; change: number | null; marketCap: number | null }

const DIACRITICS = /[̀-ͯ]/g

const MATCH_RANK = { exactTicker: 0, tickerPrefix: 1, tickerContains: 2, nameContains: 3 } as const

function normalized(text: string): string {
  return text.normalize('NFD').replace(DIACRITICS, '').toUpperCase().trim()
}

function matchRank(option: SearchOption, wanted: string): number | null {
  if (option.ticker === wanted) return MATCH_RANK.exactTicker
  if (option.ticker.startsWith(wanted)) return MATCH_RANK.tickerPrefix
  if (option.ticker.includes(wanted)) return MATCH_RANK.tickerContains
  if (normalized(option.name).includes(wanted)) return MATCH_RANK.nameContains
  return null
}

export function searchMatches(options: SearchOption[], query: string, limit: number): SearchOption[] {
  const wanted = normalized(query)
  if (wanted === '') return []
  return options
    .flatMap((option) => {
      const rank = matchRank(option, wanted)
      return rank === null ? [] : [{ option, rank }]
    })
    .sort((a, b) => a.rank - b.rank || (b.option.marketCap ?? 0) - (a.option.marketCap ?? 0) || a.option.ticker.localeCompare(b.option.ticker))
    .slice(0, limit)
    .map(({ option }) => option)
}

export function matchTicker(options: SearchOption[], query: string): string | null {
  return searchMatches(options, query, 1)[0]?.ticker ?? null
}
