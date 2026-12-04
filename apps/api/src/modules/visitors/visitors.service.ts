import { Inject, Injectable, Logger, Optional } from '@nestjs/common'
import { messageOf } from '@/common/http/provider-http'
import { VisitorsRepository } from '@/modules/visitors/visitors.repository'
import { VISITOR_STORE } from '@/modules/visitors/visitors.types'
import type { DiscordVisit, VisitorStore, WebVisit } from '@/modules/visitors/visitors.types'

@Injectable()
export class VisitorsService {
  private readonly logger = new Logger(VisitorsService.name)
  private readonly store: VisitorStore

  constructor(
    @Inject(VisitorsRepository) repository: VisitorsRepository,
    @Optional() @Inject(VISITOR_STORE) customStore?: VisitorStore,
  ) {
    this.store = customStore ?? repository
  }

  async recordWebVisit(visit: WebVisit): Promise<void> {
    try {
      await this.store.recordWebVisit(visit)
    } catch (error) {
      this.logger.error(`Visita não registrada: ${messageOf(error)}`)
    }
  }

  async recordDiscordVisit(visit: DiscordVisit): Promise<void> {
    try {
      await this.store.recordDiscordVisit(visit)
    } catch (error) {
      this.logger.error(`Visita não registrada: ${messageOf(error)}`)
    }
  }
}
