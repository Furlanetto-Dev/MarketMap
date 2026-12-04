import { readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { ClickHouseClient } from '@/modules/analytics/clickhouse/clickhouse.client'

const MIGRATIONS_FOLDER = resolve(__dirname, 'migrations')
const MIGRATIONS_TABLE = '_migrations'

export const CREATE_MIGRATIONS_TABLE = `CREATE TABLE IF NOT EXISTS ${MIGRATIONS_TABLE} (name String, applied_at DateTime64(3, 'UTC') DEFAULT now64(3)) ENGINE = MergeTree ORDER BY name`

export type MigrationFile = { name: string; sql: string }

export async function bundledMigrations(folder: string = MIGRATIONS_FOLDER): Promise<MigrationFile[]> {
  const names = (await readdir(folder)).filter((name) => name.endsWith('.sql')).sort()
  return Promise.all(names.map(async (name) => ({ name, sql: await readFile(join(folder, name), 'utf8') })))
}

export async function migrateAnalytics(clickhouse: ClickHouseClient, migrations: MigrationFile[]): Promise<string[]> {
  await clickhouse.command(CREATE_MIGRATIONS_TABLE)
  const applied = new Set((await clickhouse.query<{ name: string }>(`SELECT name FROM ${MIGRATIONS_TABLE}`)).map((row) => row.name))
  const newlyApplied: string[] = []
  for (const migration of migrations) {
    if (applied.has(migration.name)) continue
    await clickhouse.command(migration.sql)
    await clickhouse.insert(MIGRATIONS_TABLE, [{ name: migration.name }], { waitForCompletion: true })
    newlyApplied.push(migration.name)
  }
  return newlyApplied
}
