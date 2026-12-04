import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common'
import { DatabaseService } from '../../database/database.service'
import type { DatabaseStatus } from '../../database/database.service'

export type HealthReport = {
  status: 'ok'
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
    return {
      status: 'ok',
      runtime: 'node',
      database,
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    }
  }
}
