import { asc, eq, sql } from 'drizzle-orm'
import type { UsCloseStore } from '../us-closes'
import type { Database } from './client'
import { usDailyCloses, usHistorySyncs } from './schema'

const INSERT_BATCH_ROWS = 5_000

export function createPostgresUsCloses(db: Database): UsCloseStore {
  return {
    async closes(ticker) {
      return db
        .select({ date: usDailyCloses.date, close: usDailyCloses.close })
        .from(usDailyCloses)
        .where(eq(usDailyCloses.ticker, ticker))
        .orderBy(asc(usDailyCloses.date))
    },

    async lastSyncedOn(ticker) {
      const [row] = await db.select({ syncedOn: usHistorySyncs.syncedOn }).from(usHistorySyncs).where(eq(usHistorySyncs.ticker, ticker))
      return row?.syncedOn ?? null
    },

    async save(ticker, points, { syncedOn, replaceAll }) {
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
    },
  }
}
