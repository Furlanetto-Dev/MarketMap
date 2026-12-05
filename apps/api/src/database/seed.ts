import { sql } from 'drizzle-orm'
import { parseEnv } from '@/config/env.schema'
import { connectDatabase, requireDatabaseUrl } from '@/database/database.client'
import { dailyCloses } from '@/database/database.schema'
import type { DailyCloseRow } from '@/database/database.schema'
import type { Database } from '@/database/database.service'
import { CLOSES_SEED_FILE, CLOSES_SEED_HEADER, closeSeedRowOf, seedRows } from '@/database/seed-file'
import { replaceB3ShareEvents } from '@/database/share-events'
import { readjustShareHistory } from '@/modules/markets/b3/b3-readjust'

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

export async function hasDailyCloses(db: Database): Promise<boolean> {
  const [row] = await db.select({ ticker: dailyCloses.ticker }).from(dailyCloses).limit(1)
  return row !== undefined
}

export async function runSeed(db: Database, options: { ifEmpty?: boolean } = {}): Promise<void> {
  if (options.ifEmpty && (await hasDailyCloses(db))) {
    console.log('Seed ignorada: daily_closes já possui dados')
    return
  }

  const closes = await loadCloses(db)
  console.log(
    `Fechamentos brutos carregados: ${closes.loaded}${closes.skipped > 0 ? ` (${closes.skipped} linhas inválidas ignoradas)` : ''}`,
  )
  console.log(`Eventos da B3 carregados: ${await replaceB3ShareEvents(db)}`)
  const summary = await readjustShareHistory(db, { force: true })
  console.log(
    `Histórico ajustado: ${summary.tickers} ações, ${summary.adjustments} desdobramentos/grupamentos/bonificações aplicados`,
  )
}

async function main(): Promise<void> {
  const ifEmpty = process.argv.includes('--if-empty')
  const env = parseEnv(process.env)
  const { db, close } = connectDatabase(requireDatabaseUrl(env.databaseUrl))
  try {
    await runSeed(db, { ifEmpty })
  } finally {
    await close()
  }
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    console.error('Falha ao rodar seed:', error instanceof Error ? error.message : String(error))
    process.exit(1)
  })
}
