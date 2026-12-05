import type { QuoteSourceId } from '@hypeinvest/contracts'
import type { CloseSource } from '@/database/database.schema'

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
  latestRecordedDate(): Promise<string | null>
  recordCloses(date: string, closes: TickerClose[], source?: CloseSource): Promise<void>
  readjustRecentJumps(today: string): Promise<number>
}
