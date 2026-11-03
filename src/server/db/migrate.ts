import { resolve } from 'node:path'
import { migrate } from 'drizzle-orm/postgres-js/migrator'
import { config } from '../config'
import { connectDatabase, requireDatabaseUrl } from './client'

const MIGRATIONS_FOLDER = resolve(import.meta.dir, '../../../drizzle')

const { db, close } = connectDatabase(requireDatabaseUrl(config.databaseUrl))
try {
  await migrate(db, { migrationsFolder: MIGRATIONS_FOLDER })
  console.log('Migrations aplicadas')
} finally {
  await close()
}
