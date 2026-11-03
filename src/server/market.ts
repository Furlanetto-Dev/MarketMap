import type { QuoteSourceId } from '../shared/heatmap'
import { fetchIbovespaMembers } from './b3-ibovespa'
import { fetchBrapiQuotes } from './brapi-quotes'
import { defaultFetcher } from './http'
import type { Fetcher } from './http'

export type IndexMember = {
  ticker: string
  name: string
  weight: number
}

export type Quote = {
  companyName: string
  price: number
  changePercent: number
  sector: string
  logoUrl: string | null
  marketCap: number | null
  financialVolume: number
}

export type MarketSource = {
  id: QuoteSourceId
  fetchIndexMembers(): Promise<IndexMember[]>
  fetchQuotes(): Promise<Map<string, Quote>>
}

export type LiveMarketSourceConfig = {
  brapiToken: string | undefined
  fetch?: Fetcher
}

export function createLiveMarketSource({ brapiToken, fetch: fetcher = defaultFetcher() }: LiveMarketSourceConfig): MarketSource {
  return {
    id: 'brapi',
    fetchIndexMembers: () => fetchIbovespaMembers(fetcher),
    fetchQuotes: () => fetchBrapiQuotes(fetcher, brapiToken),
  }
}
