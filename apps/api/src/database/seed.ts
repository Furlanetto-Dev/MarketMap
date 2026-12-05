import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { finished } from 'node:stream/promises'
import { eq, sql } from 'drizzle-orm'
import { parseEnv } from '@/config/env.schema'
import { connectDatabase, requireDatabaseUrl } from '@/database/database.client'
import type { SqlClient } from '@/database/database.client'
import { dailyCloses, seedState } from '@/database/database.schema'
import type { DailyCloseRow } from '@/database/database.schema'
import type { Database } from '@/database/database.service'
import { CLOSES_SEED_FILE, CLOSES_SEED_HEADER, SHARE_EVENTS_SEED_FILE, closeSeedRowOf, seedRows } from '@/database/seed-file'
import { replaceB3ShareEvents } from '@/database/share-events'
import { readjustShareHistory } from '@/modules/markets/b3/b3-readjust'
import type { ReadjustSummary } from '@/modules/markets/b3/b3-readjust'

export const B3_HISTORY_SEED_PREFIX = 'b3-history'

const BATCH_SIZE = 5_000
const COPY_CHUNK_BYTES = 64 * 1024
const INVALID_TICKER_CHARS = /[,"\r\n]/

export type SeedLoadResult = { loaded: number; skipped: number }

export type SeedDeps = {
  resolveSeedName: () => string
  isCompleted: (db: Database, name: string) => Promise<boolean>
  loadCloses: (db: Database, sqlClient?: SqlClient) => Promise<SeedLoadResult>
  replaceShareEvents: (db: Database) => Promise<number>
  readjustHistory: (db: Database) => Promise<ReadjustSummary>
  markCompleted: (db: Database, name: string) => Promise<void>
}

export type RunSeedOptions = {
  ifEmpty?: boolean
  sqlClient?: SqlClient
  seedName?: string
  deps?: Partial<SeedDeps>
}

export function computeSeedVersion(files: string[] = [CLOSES_SEED_FILE, SHARE_EVENTS_SEED_FILE]): string {
  const hash = createHash('sha256')
  for (const file of files) {
    hash.update(readFileSync(file))
    hash.update('\0')
  }
  return `${B3_HISTORY_SEED_PREFIX}:${hash.digest('hex').slice(0, 16)}`
}

export function csvCopyLineOf(row: DailyCloseRow): string {
  if (INVALID_TICKER_CHARS.test(row.ticker)) {
    throw new Error(`ticker inválido para COPY: ${row.ticker}`)
  }
  const volume = row.financialVolume ?? ''
  return `${row.ticker},${row.date},${row.close},${row.adjustedClose},${volume},${row.source}\n`
}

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
      setWhere: eq(dailyCloses.source, 'seed'),
    })
}

async function loadClosesBatched(db: Database): Promise<SeedLoadResult> {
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

async function loadClosesWithCopy(sqlClient: SqlClient): Promise<SeedLoadResult> {
  return sqlClient.begin(async (tx) => {
    await tx`
      create temp table tmp_daily_closes (
        ticker text not null,
        date date not null,
        close numeric(18, 6) not null,
        adjusted_close numeric(30, 12) not null,
        financial_volume numeric(24, 2),
        source text not null
      ) on commit drop
    `

    const copyStream = await tx`
      copy tmp_daily_closes (ticker, date, close, adjusted_close, financial_volume, source)
      from stdin with (format csv)
    `.writable()

    let loaded = 0
    let skipped = 0
    let chunk = ''

    const flushChunk = async (): Promise<void> => {
      if (chunk.length === 0) return
      const payload = chunk
      chunk = ''
      if (!copyStream.write(payload)) await once(copyStream, 'drain')
    }

    try {
      for await (const row of seedRows(CLOSES_SEED_FILE, CLOSES_SEED_HEADER, closeSeedRowOf)) {
        if (!row) {
          skipped++
          continue
        }
        chunk += csvCopyLineOf(row)
        loaded++
        if (chunk.length >= COPY_CHUNK_BYTES) await flushChunk()
      }
      await flushChunk()
      copyStream.end()
      await finished(copyStream)
    } catch (error) {
      copyStream.destroy(error instanceof Error ? error : new Error(String(error)))
      throw error
    }

    await tx`
      insert into daily_closes (ticker, date, close, adjusted_close, financial_volume, source)
      select distinct on (ticker, date)
        ticker,
        date,
        close,
        adjusted_close,
        financial_volume,
        source
      from tmp_daily_closes
      order by ticker, date
      on conflict (ticker, date) do update set
        close = excluded.close,
        adjusted_close = excluded.adjusted_close,
        financial_volume = excluded.financial_volume,
        source = excluded.source
      where daily_closes.source = 'seed'
    `

    return { loaded, skipped }
  })
}

async function loadCloses(db: Database, sqlClient?: SqlClient): Promise<SeedLoadResult> {
  return sqlClient ? loadClosesWithCopy(sqlClient) : loadClosesBatched(db)
}

export async function isSeedCompleted(db: Database, name: string): Promise<boolean> {
  const [row] = await db.select({ name: seedState.name }).from(seedState).where(eq(seedState.name, name)).limit(1)
  return row !== undefined
}

export async function markSeedCompleted(db: Database, name: string): Promise<void> {
  await db
    .insert(seedState)
    .values({ name })
    .onConflictDoUpdate({ target: seedState.name, set: { completedAt: sql`now()` } })
}

const defaultDeps: SeedDeps = {
  resolveSeedName: () => computeSeedVersion(),
  isCompleted: (db, name) => isSeedCompleted(db, name),
  loadCloses,
  replaceShareEvents: (db) => replaceB3ShareEvents(db),
  readjustHistory: (db) => readjustShareHistory(db, { force: true }),
  markCompleted: (db, name) => markSeedCompleted(db, name),
}

export async function runSeed(db: Database, options: RunSeedOptions = {}): Promise<boolean> {
  const deps: SeedDeps = { ...defaultDeps, ...options.deps }
  const seedName = options.seedName ?? deps.resolveSeedName()
  if (options.ifEmpty && (await deps.isCompleted(db, seedName))) {
    console.log(`Seed ignorada (${seedName}): histórico da B3 já carregado e ajustado`)
    return false
  }

  const closes = await deps.loadCloses(db, options.sqlClient)
  console.log(
    `Fechamentos brutos carregados: ${closes.loaded}${closes.skipped > 0 ? ` (${closes.skipped} linhas inválidas ignoradas)` : ''}`,
  )
  console.log(`Eventos da B3 carregados: ${await deps.replaceShareEvents(db)}`)
  const summary = await deps.readjustHistory(db)
  console.log(
    `Histórico ajustado: ${summary.tickers} ações, ${summary.adjustments} desdobramentos/grupamentos/bonificações aplicados`,
  )
  await deps.markCompleted(db, seedName)
  return true
}

async function main(): Promise<void> {
  const ifEmpty = process.argv.includes('--if-empty')
  const env = parseEnv(process.env)
  const { db, client, close } = connectDatabase(requireDatabaseUrl(env.databaseUrl))
  try {
    await runSeed(db, { ifEmpty, sqlClient: client })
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
