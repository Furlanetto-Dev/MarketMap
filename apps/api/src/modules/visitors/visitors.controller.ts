import { Controller, HttpCode, HttpStatus, Inject, Post, Req } from '@nestjs/common'
import { ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger'
import type { FastifyRequest } from 'fastify'
import { requestIpOf, userAgentOf } from '@/common/http/request-context'
import { EnvService } from '@/config/env.service'
import { VisitorsService } from '@/modules/visitors/visitors.service'

@ApiTags('Analytics')
@Controller('api/visits')
export class VisitorsController {
  constructor(
    @Inject(VisitorsService) private readonly visitors: VisitorsService,
    @Inject(EnvService) private readonly env: EnvService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Registra uma visita pelo navegador' })
  @ApiNoContentResponse({ description: 'Recebido' })
  async recordWebVisit(@Req() request: FastifyRequest): Promise<void> {
    const ip = requestIpOf(request, this.env.trustedProxyHops)
    if (!ip) return
    await this.visitors.recordWebVisit({ ip, userAgent: userAgentOf(request) })
  }
}
