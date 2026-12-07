import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common'
import { appVersionInfo } from '@/common/version/app-version'
import { DatabaseService } from '@/database/database.service'
import type { DatabaseStatus } from '@/database/database.service'

export type HealthReport = {
  status: 'ok'
  version: string
  commit: string | null
  builtAt: string | null
  runtime: 'node'
  database: DatabaseStatus
  uptimeSeconds: number
  timestamp: string
}

@Injectable()
export class HealthService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  async check(): Promise<HealthReport> {
    const database = await this.database.ping()
    if (database === 'down') {
      throw new ServiceUnavailableException('banco de dados indisponível')
    }
    const { version, commit, builtAt } = appVersionInfo()
    return {
      status: 'ok',
      version,
      commit,
      builtAt,
      runtime: 'node',
      database,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    }
  }
}
