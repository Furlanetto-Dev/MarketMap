import { sql } from 'drizzle-orm'
import { parseEnv } from '../apps/api/src/config/env.schema'
import { connectDatabase, requireDatabaseUrl } from '../apps/api/src/database/database.client'
import { dailyCloses } from '../apps/api/src/database/database.schema'
import type { DailyCloseRow } from '../apps/api/src/database/database.schema'
import type { Database } from '../apps/api/src/database/database.service'
import { CLOSES_SEED_FILE, CLOSES_SEED_HEADER, closeSeedRowOf, seedRows } from '../apps/api/src/database/seed-file'
import { replaceB3ShareEvents } from '../apps/api/src/database/share-events'
import { readjustShareHistory } from '../apps/api/src/modules/markets/b3/b3-readjust'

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

async function main(): Promise<void> {
  const env = parseEnv(process.env)
  const { db, close } = connectDatabase(requireDatabaseUrl(env.databaseUrl))
  try {
    const closes = await loadCloses(db)
    console.log(
      `Fechamentos brutos carregados: ${closes.loaded}${closes.skipped > 0 ? ` (${closes.skipped} linhas inválidas ignoradas)` : ''}`,
    )
    console.log(`Eventos da B3 carregados: ${await replaceB3ShareEvents(db)}`)
    const summary = await readjustShareHistory(db, { force: true })
    console.log(`Histórico ajustado: ${summary.tickers} ações, ${summary.adjustments} desdobramentos/grupamentos/bonificações aplicados`)
  } finally {
    await close()
  }
}

void main()
