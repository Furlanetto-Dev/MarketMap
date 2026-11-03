import { sql } from 'drizzle-orm'
import { config } from '../src/server/config'
import { connectDatabase, requireDatabaseUrl } from '../src/server/db/client'
import type { Database } from '../src/server/db/client'
import { replaceB3ShareEvents } from '../src/server/db/share-events'
import { readjustShareHistory } from '../src/server/db/readjust'
import { dailyCloses } from '../src/server/db/schema'
import type { DailyCloseRow } from '../src/server/db/schema'
import { CLOSES_SEED_FILE, CLOSES_SEED_HEADER, closeSeedRowOf, seedRows } from '../src/server/db/seed-file'

const BATCH_SIZE = 5_000

async function upsertCloses(db: Database, rows: DailyCloseRow[]): Promise<void> {
  if (rows.length === 0) return
  await db
    .insert(dailyCloses)
    .values(rows)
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

async function loadCloses(db: Database): Promise<{ loaded: number; skipped: number }> {
  let batch: DailyCloseRow[] = []
  let loaded = 0
  let skipped = 0
  for await (const row of seedRows(CLOSES_SEED_FILE, CLOSES_SEED_HEADER, closeSeedRowOf)) {
    if (!row) {
      skipped++
      continue
    }
    batch.push(row)
    if (batch.length >= BATCH_SIZE) {
      await upsertCloses(db, batch)
      loaded += batch.length
      batch = []
    }
  }
  await upsertCloses(db, batch)
  return { loaded: loaded + batch.length, skipped }
}

const { db, close } = connectDatabase(requireDatabaseUrl(config.databaseUrl))
try {
  const closes = await loadCloses(db)
  console.log(`Fechamentos brutos carregados: ${closes.loaded}${closes.skipped > 0 ? ` (${closes.skipped} linhas inválidas ignoradas)` : ''}`)
  console.log(`Eventos da B3 carregados: ${await replaceB3ShareEvents(db)}`)
  const summary = await readjustShareHistory(db, { force: true })
  console.log(`Histórico ajustado: ${summary.tickers} ações, ${summary.adjustments} desdobramentos/grupamentos/bonificações aplicados`)
} finally {
  await close()
}
