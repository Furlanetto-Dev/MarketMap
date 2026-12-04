import { describe, expect, test } from 'bun:test'
import { UNIVERSE_CATALOG, marketInfo } from '@hypeinvest/contracts/universes'
import { groupedByMarket, matchingSources } from '@/features/source-picker/source-search'

function idsFor(query: string): string[] {
  return matchingSources(query).map((source) => source.id)
}

describe('matchingSources', () => {
  test('lists every source for an empty query', () => {
    expect(idsFor('')).toHaveLength(UNIVERSE_CATALOG.length)
  })

  test('finds indexes by name, ticker or every word typed', () => {
    expect(idsFor('SPX')).toEqual(['sp500'])
    expect(idsFor('dow util')).toEqual(['dj-utility'])
    expect(idsFor('nikkei')).toEqual(['jp-ni225'])
  })

  test('finds every source of a country by its Portuguese or English name, with or without accents', () => {
    expect(idsFor('estados unidos')).toHaveLength(12)
    expect(idsFor('brasil')).toEqual(['ibov', 'b3', 'br-ibxl'])
    expect(idsFor('japao')).toEqual(['jp-ni225', 'jp-all'])
    expect(idsFor('germany')).toEqual(idsFor('alemanha'))
  })

  test('finds a country by the name of its exchange', () => {
    expect(idsFor('tokyo stock exchange')).toEqual(['jp-ni225', 'jp-all'])
    expect(idsFor('xetra').every((id) => id.startsWith('de-'))).toBe(true)
  })
})

describe('groupedByMarket', () => {
  test('puts the US and Brazil first, then the other countries in alphabetical order', () => {
    const names = groupedByMarket(matchingSources('')).map((group) => marketInfo(group.market).name)
    expect(names.slice(0, 2)).toEqual(['EUA', 'Brasil'])
    expect(names.slice(2)).toEqual([...names.slice(2)].sort((a, b) => a.localeCompare(b, 'pt-BR')))
  })

  test('keeps only countries with a match', () => {
    expect(groupedByMarket(matchingSources('ibov')).map((group) => group.market)).toEqual(['br'])
  })
})
