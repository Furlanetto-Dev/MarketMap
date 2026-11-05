import { describe, expect, test } from 'bun:test'
import { groupedByMarket, matchingSources } from './source-search'

function idsFor(query: string): string[] {
  return matchingSources(query).map((source) => source.id)
}

describe('matchingSources', () => {
  test('lists every source for an empty query', () => {
    expect(idsFor('')).toHaveLength(14)
  })

  test('finds indexes by name, ticker or every word typed', () => {
    expect(idsFor('nasdaq')).toEqual(['nasdaq100', 'nasdaq-composite', 'kbw-bank'])
    expect(idsFor('SPX')).toEqual(['sp500'])
    expect(idsFor('dow util')).toEqual(['dj-utility'])
  })

  test('finds every source of a country, with or without accents', () => {
    expect(idsFor('estados unidos')).toHaveLength(12)
    expect(idsFor('brasil')).toEqual(['ibov', 'b3'])
    expect(idsFor('america')).toHaveLength(12)
  })
})

describe('groupedByMarket', () => {
  test('keeps only countries with a match, Brazil first', () => {
    expect(groupedByMarket(matchingSources('ibov')).map((group) => group.market)).toEqual(['br'])
    expect(groupedByMarket(matchingSources('')).map((group) => group.market)).toEqual(['br', 'us'])
  })
})
