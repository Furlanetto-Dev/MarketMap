import { brazilMarketDateOf } from './dates'
import { messageOf } from './http'
import type { MarketSource } from './market'
import { isAfterDailyClose } from './market-hours'

const CHECK_INTERVAL_MS = 15 * 60_000

export type TickerClose = { ticker: string; close: number; financialVolume: number | null }

export type DailyCloseWriter = {
  recordCloses(date: string, closes: TickerClose[]): Promise<void>
  readjustRecentJumps(today: string): Promise<number>
}

export type CloseRecorderOptions = {
  source: MarketSource
  writer: DailyCloseWriter
  now?: () => Date
}

export function createCloseRecorder({ source, writer, now = () => new Date() }: CloseRecorderOptions) {
  let recordedDay: string | null = null

  return {
    async recordIfDue(): Promise<boolean> {
      const instant = now()
      const today = brazilMarketDateOf(instant)
      if (recordedDay === today || !isAfterDailyClose(instant)) return false
      const quotes = await source.fetchQuotes()
      await writer.recordCloses(today, [...quotes].map(([ticker, quote]) => ({ ticker, close: quote.price, financialVolume: quote.financialVolume > 0 ? quote.financialVolume : null })))
      recordedDay = today
      const readjusted = await writer.readjustRecentJumps(today)
      console.log(`Fechamento de ${today} gravado para ${quotes.size} ações${readjusted > 0 ? `; histórico reajustado em ${readjusted} por desdobramento ou grupamento` : ''}`)
      return true
    },
  }
}

export function startCloseRecorder(options: CloseRecorderOptions): () => void {
  const recorder = createCloseRecorder(options)
  function tick() {
    recorder.recordIfDue().catch((error) => console.error(`Fechamento do dia não foi gravado: ${messageOf(error)}`))
  }
  tick()
  const timer = setInterval(tick, CHECK_INTERVAL_MS)
  return () => clearInterval(timer)
}
