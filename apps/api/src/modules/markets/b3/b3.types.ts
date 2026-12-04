import type { QuoteSourceId } from '@hypeinvest/contracts'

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

export type TickerClose = {
  ticker: string
  close: number
  financialVolume: number | null
}

export type DailyCloseWriter = {
  recordCloses(date: string, closes: TickerClose[]): Promise<void>
  readjustRecentJumps(today: string): Promise<number>
}
