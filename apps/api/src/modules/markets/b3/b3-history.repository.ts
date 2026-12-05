import { Inject, Injectable } from '@nestjs/common'
import type { HistoryPoint } from '@hypeinvest/contracts'
import { and, asc, desc, eq, gt, gte, inArray, lte, sql } from 'drizzle-orm'
import { dailyCloses, historyWindows } from '@/database/database.schema'
import type { CloseSource } from '@/database/database.schema'
import { DatabaseService } from '@/database/database.service'
import type { PriceHistory } from '@/modules/markets/shared/price-history'
import { readjustShareHistory, tickersWithRecentJumps } from '@/modules/markets/b3/b3-readjust'
import type { DailyCloseWriter, TickerClose } from '@/modules/markets/b3/b3.types'

const pointColumns = { ticker: dailyCloses.ticker, date: dailyCloses.date, close: dailyCloses.adjustedClose }

const hasUsablePrice = and(
  gt(dailyCloses.adjustedClose, 0),
  sql`${dailyCloses.date} >= coalesce((select ${historyWindows.reliableFrom} from ${historyWindows} where ${historyWindows.ticker} = ${dailyCloses.ticker}), '0001-01-01'::date)`,
)

type TickerPoint = { ticker: string; date: string; close: number }

function byTicker(rows: TickerPoint[]): Map<string, HistoryPoint> {
  return new Map(rows.map(({ ticker, date, close }) => [ticker, { date, close }]))
}

@Injectable()
export class B3HistoryRepository implements PriceHistory, DailyCloseWriter {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  get isAvailable(): boolean {
    return this.database.db !== null
  }

  async lastClosesOnOrBefore(tickers: string[], date: string): Promise<Map<string, HistoryPoint>> {
    const db = this.database.db
    if (!db || tickers.length === 0) return new Map()
    const rows = await db
      .selectDistinctOn([dailyCloses.ticker], pointColumns)
      .from(dailyCloses)
      .where(and(inArray(dailyCloses.ticker, tickers), lte(dailyCloses.date, date), hasUsablePrice))
      .orderBy(dailyCloses.ticker, desc(dailyCloses.date))
    return byTicker(rows)
  }

  async firstCloses(tickers: string[]): Promise<Map<string, HistoryPoint>> {
    const db = this.database.db
    if (!db || tickers.length === 0) return new Map()
    const rows = await db
      .selectDistinctOn([dailyCloses.ticker], pointColumns)
      .from(dailyCloses)
      .where(and(inArray(dailyCloses.ticker, tickers), hasUsablePrice))
      .orderBy(dailyCloses.ticker, asc(dailyCloses.date))
    return byTicker(rows)
  }

  async closesFrom(ticker: string, fromDate: string): Promise<HistoryPoint[]> {
    const db = this.database.db
    if (!db) return []
    return db
      .select({ date: dailyCloses.date, close: dailyCloses.adjustedClose })
      .from(dailyCloses)
      .where(and(eq(dailyCloses.ticker, ticker), gte(dailyCloses.date, fromDate), hasUsablePrice))
      .orderBy(asc(dailyCloses.date))
  }

  async latestRecordedDate(): Promise<string | null> {
    const db = this.database.db
    if (!db) return null
    const [row] = await db.select({ latest: sql<string | null>`max(${dailyCloses.date})::text` }).from(dailyCloses)
    return row?.latest ?? null
  }

  async recordCloses(date: string, closes: TickerClose[], source: CloseSource = 'brapi'): Promise<void> {
    const db = this.database.db
    if (!db || closes.length === 0) return
    await db
      .insert(dailyCloses)
      .values(
        closes.map(({ ticker, close, financialVolume }) => ({
          ticker,
          date,
          close,
          adjustedClose: close,
          financialVolume,
          source,
        })),
      )
      .onConflictDoUpdate({
        target: [dailyCloses.ticker, dailyCloses.date],
        set: {
          close: sql`excluded.close`,
          adjustedClose: sql`excluded.adjusted_close`,
          financialVolume: sql`excluded.financial_volume`,
          source: sql`excluded.source`,
        },
      })
  }

  async readjustRecentJumps(today: string): Promise<number> {
    const db = this.database.db
    if (!db) return 0
    const tickers = await tickersWithRecentJumps(db, today)
    if (tickers.length === 0) return 0
    return (await readjustShareHistory(db, { tickers })).changed
  }
}
