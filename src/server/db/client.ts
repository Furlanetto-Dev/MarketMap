import { drizzle } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import * as schema from './schema'

const MAX_CONNECTIONS = 5

export function connectDatabase(url: string) {
  const client = postgres(url, { max: MAX_CONNECTIONS, onnotice: () => {} })
  return {
    db: drizzle(client, { schema }),
    close: () => client.end(),
  }
}

export type Database = ReturnType<typeof connectDatabase>['db']

export function requireDatabaseUrl(url: string | undefined): string {
  if (!url) throw new Error('DATABASE_URL não configurada (veja .env.example)')
  return url
}
