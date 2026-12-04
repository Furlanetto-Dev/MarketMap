import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { databaseSchema } from '@/database/database.schema'
import type { Database } from '@/database/database.service'

const MAX_CONNECTIONS = 5

export function connectDatabase(url: string): { db: Database; close: () => Promise<void> } {
  const client = postgres(url, { max: MAX_CONNECTIONS, onnotice: () => {} })
  return {
    db: drizzle(client, { schema: databaseSchema }),
    close: () => client.end(),
  }
}

export function requireDatabaseUrl(url: string | undefined): string {
  if (!url) throw new Error('DATABASE_URL não configurada (veja .env.example)')
  return url
}
