import { and, asc, desc, eq, gt, gte, inArray, lte, sql } from 'drizzle-orm'
import type { HistoryPoint } from '../../shared/heatmap'
import type { DailyCloseWriter, TickerClose } from '../close-recorder'
import type { PriceHistory } from '../price-history'
import type { Database } from './client'
import { readjustShareHistory, tickersWithRecentJumps } from './readjust'
import { dailyCloses, historyWindows } from './schema'

const pointColumns = { ticker: dailyCloses.ticker, date: dailyCloses.date, close: dailyCloses.adjustedClose }

const hasUsablePrice = and(
  gt(dailyCloses.adjustedClose, 0),
  sql`${dailyCloses.date} >= coalesce((select ${historyWindows.reliableFrom} from ${historyWindows} where ${historyWindows.ticker} = ${dailyCloses.ticker}), '0001-01-01'::date)`,
)

type TickerPoint = { ticker: string; date: string; close: number }

function byTicker(rows: TickerPoint[]): Map<string, HistoryPoint> {
  return new Map(rows.map(({ ticker, date, close }) => [ticker, { date, close }]))
}

export function createPostgresHistory(db: Database): PriceHistory & DailyCloseWriter {
  return {
    async lastClosesOnOrBefore(tickers, date) {
      if (tickers.length === 0) return new Map()
      const rows = await db
        .selectDistinctOn([dailyCloses.ticker], pointColumns)
        .from(dailyCloses)
        .where(and(inArray(dailyCloses.ticker, tickers), lte(dailyCloses.date, date), hasUsablePrice))
        .orderBy(dailyCloses.ticker, desc(dailyCloses.date))
      return byTicker(rows)
    },

    async firstCloses(tickers) {
      if (tickers.length === 0) return new Map()
      const rows = await db
        .selectDistinctOn([dailyCloses.ticker], pointColumns)
        .from(dailyCloses)
        .where(and(inArray(dailyCloses.ticker, tickers), hasUsablePrice))
        .orderBy(dailyCloses.ticker, asc(dailyCloses.date))
      return byTicker(rows)
    },

    async closesFrom(ticker, fromDate) {
      return db
        .select({ date: dailyCloses.date, close: dailyCloses.adjustedClose })
        .from(dailyCloses)
        .where(and(eq(dailyCloses.ticker, ticker), gte(dailyCloses.date, fromDate), hasUsablePrice))
        .orderBy(asc(dailyCloses.date))
    },

    async recordCloses(date: string, closes: TickerClose[]) {
      if (closes.length === 0) return
      await db
        .insert(dailyCloses)
        .values(closes.map(({ ticker, close, financialVolume }) => ({ ticker, date, close, adjustedClose: close, financialVolume, source: 'brapi' as const })))
        .onConflictDoUpdate({
          target: [dailyCloses.ticker, dailyCloses.date],
          set: {
            close: sql`excluded.close`,
            adjustedClose: sql`excluded.adjusted_close`,
            financialVolume: sql`excluded.financial_volume`,
            source: sql`excluded.source`,
          },
        })
    },

    async readjustRecentJumps(today: string) {
      const tickers = await tickersWithRecentJumps(db, today)
      if (tickers.length === 0) return 0
      return (await readjustShareHistory(db, { tickers })).changed
    },
  }
}
