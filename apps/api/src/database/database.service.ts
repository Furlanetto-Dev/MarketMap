import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common'
import { drizzle } from 'drizzle-orm/postgres-js'
import type { PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import postgres from 'postgres'
import type { Sql } from 'postgres'
import { EnvService } from '@/config/env.service'
import { databaseSchema } from '@/database/database.schema'

const MAX_CONNECTIONS = 5
const SHUTDOWN_TIMEOUT_SECONDS = 5

export type Database = PostgresJsDatabase<typeof databaseSchema>
export type DatabaseStatus = 'up' | 'down' | 'disabled'

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name)
  private readonly client: Sql | null
  private readonly instance: Database | null

  constructor(@Inject(EnvService) env: EnvService) {
    if (!env.databaseUrl) {
      this.client = null
      this.instance = null
      return
    }
    this.client = postgres(env.databaseUrl, {
      max: MAX_CONNECTIONS,
      onnotice: () => {},
    })
    this.instance = drizzle(this.client, { schema: databaseSchema })
  }

  get isConfigured(): boolean {
    return this.instance !== null
  }

  get db(): Database | null {
    return this.instance
  }

  async ping(): Promise<DatabaseStatus> {
    if (!this.client) return 'disabled'
    try {
      await this.client`SELECT 1`
      return 'up'
    } catch (error) {
      this.logger.warn(`Postgres ping falhou: ${error instanceof Error ? error.message : String(error)}`)
      return 'down'
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) return
    await this.client.end({ timeout: SHUTDOWN_TIMEOUT_SECONDS })
  }
}
