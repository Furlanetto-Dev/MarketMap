import { parseEnv } from '@/config/env.schema'
import { connectDatabase, requireDatabaseUrl } from '@/database/database.client'
import { runSeed } from '@/database/seed'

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

void main().catch((error: unknown) => {
  console.error('Falha ao rodar seed:', error instanceof Error ? error.message : String(error))
  process.exit(1)
})
