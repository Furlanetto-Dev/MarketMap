import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import { databaseSchema } from '@/database/database.schema'
import type { Database } from '@/database/database.service'

const MAX_CONNECTIONS = 5

export type SqlClient = ReturnType<typeof postgres>

export function connectDatabase(url: string): { db: Database; client: SqlClient; close: () => Promise<void> } {
  const client = postgres(url, { max: MAX_CONNECTIONS, onnotice: () => {} })
  return {
    db: drizzle(client, { schema: databaseSchema }),
    client,
    close: () => client.end(),
  }
}

export function requireDatabaseUrl(url: string | undefined): string {
  if (!url) throw new Error('DATABASE_URL não configurada (veja .env.example)')
  return url
}
