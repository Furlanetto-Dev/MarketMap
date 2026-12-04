import type { MarketSource, Quote } from '@/modules/markets/b3/b3.types'
import { FAKE_IBOVESPA } from '@/modules/markets/b3/fake-market-fixture'

export type FakeListing = {
  ticker: string
  name: string
  sector: string
  weight: number
  price: number
}

const OPENING_SPREAD_PERCENT = 4
const DRIFT_PER_REFRESH_PERCENT = 0.35
const MAX_CHANGE_PERCENT = 6
const FAKE_MARKET_CAP_PER_INDEX_POINT = 40_000_000_000

function roundToCents(value: number): number {
  return Math.round(value * 100) / 100
}

function clampChange(changePercent: number): number {
  return Math.max(-MAX_CHANGE_PERCENT, Math.min(MAX_CHANGE_PERCENT, changePercent))
}

function brapiLogoUrl(ticker: string): string {
  return `https://icons.brapi.dev/icons/${ticker}.svg`
}

export function createFakeMarketSource(random: () => number = Math.random): MarketSource {
  const changes = new Map(FAKE_IBOVESPA.map((listing) => [listing.ticker, (random() - 0.5) * OPENING_SPREAD_PERCENT]))

  function driftedChange(ticker: string): number {
    const drifted = clampChange((changes.get(ticker) ?? 0) + (random() - 0.5) * 2 * DRIFT_PER_REFRESH_PERCENT)
    changes.set(ticker, drifted)
    return drifted
  }

  function fakeQuote(listing: FakeListing): Quote {
    const changePercent = driftedChange(listing.ticker)
    return {
      companyName: listing.name,
      price: roundToCents(listing.price * (1 + changePercent / 100)),
      changePercent: roundToCents(changePercent),
      sector: listing.sector,
      logoUrl: brapiLogoUrl(listing.ticker),
      marketCap: listing.weight * FAKE_MARKET_CAP_PER_INDEX_POINT,
      financialVolume: listing.weight,
    }
  }

  return {
    id: 'fake',
    async fetchIndexMembers() {
      return FAKE_IBOVESPA.map(({ ticker, name, weight }) => ({ ticker, name, weight }))
    },
    async fetchQuotes() {
      return new Map(FAKE_IBOVESPA.map((listing) => [listing.ticker, fakeQuote(listing)]))
    },
  }
}
