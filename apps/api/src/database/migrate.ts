import { resolve } from 'node:path'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import { parseEnv } from '@/config/env.schema'
import { connectDatabase, requireDatabaseUrl } from '@/database/database.client'

const MIGRATIONS_FOLDER = resolve(__dirname, '../../../../drizzle')

async function runMigrations(): Promise<void> {
  const env = parseEnv(process.env)
  const { db, close } = connectDatabase(requireDatabaseUrl(env.databaseUrl))
  try {
    await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER })
    console.log('Migrations aplicadas')
  } finally {
    await close()
  }
}

void runMigrations().catch((error: unknown) => {
  console.error('Falha ao aplicar migrations:', error instanceof Error ? error.message : String(error))
  process.exit(1)
})
