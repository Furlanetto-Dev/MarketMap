import { Inject, Injectable } from '@nestjs/common'
import type { HistoryPoint } from '@hypeinvest/contracts'
import { asc, eq, sql } from 'drizzle-orm'
import { usDailyCloses, usHistorySyncs } from '@/database/database.schema'
import { DatabaseService } from '@/database/database.service'
import type { SaveCloses, UsCloseStore } from '@/modules/markets/global/us-closes.store'

const INSERT_BATCH_ROWS = 5_000

@Injectable()
export class UsClosesRepository implements UsCloseStore {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  get isAvailable(): boolean {
    return this.database.db !== null
  }

  async closes(ticker: string): Promise<HistoryPoint[]> {
    const db = this.database.db
    if (!db) return []
    return db
      .select({ date: usDailyCloses.date, close: usDailyCloses.close })
      .from(usDailyCloses)
      .where(eq(usDailyCloses.ticker, ticker))
      .orderBy(asc(usDailyCloses.date))
  }

  async lastSyncedOn(ticker: string): Promise<string | null> {
    const db = this.database.db
    if (!db) return null
    const [row] = await db.select({ syncedOn: usHistorySyncs.syncedOn }).from(usHistorySyncs).where(eq(usHistorySyncs.ticker, ticker))
    return row?.syncedOn ?? null
  }

  async save(ticker: string, points: HistoryPoint[], { syncedOn, replaceAll }: SaveCloses): Promise<void> {
    const db = this.database.db
    if (!db) return
    await db.transaction(async (tx) => {
      if (replaceAll) await tx.delete(usDailyCloses).where(eq(usDailyCloses.ticker, ticker))
      for (let start = 0; start < points.length; start += INSERT_BATCH_ROWS) {
        await tx
          .insert(usDailyCloses)
          .values(points.slice(start, start + INSERT_BATCH_ROWS).map(({ date, close }) => ({ ticker, date, close })))
          .onConflictDoUpdate({ target: [usDailyCloses.ticker, usDailyCloses.date], set: { close: sql`excluded.close` } })
      }
      await tx
        .insert(usHistorySyncs)
        .values({ ticker, syncedOn })
        .onConflictDoUpdate({ target: usHistorySyncs.ticker, set: { syncedOn, syncedAt: sql`now()` } })
    })
  }
}
