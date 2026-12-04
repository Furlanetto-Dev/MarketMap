import { BadRequestException, Body, Controller, HttpCode, HttpStatus, Inject, PayloadTooLargeException, Post, Req } from '@nestjs/common'
import { ApiBadRequestResponse, ApiNoContentResponse, ApiOperation, ApiPayloadTooLargeResponse, ApiTags } from '@nestjs/swagger'
import type { FastifyRequest } from 'fastify'
import { requestIpOf, userAgentOf } from '@/common/http/request-context'
import { EnvService } from '@/config/env.service'
import { AnalyticsService } from '@/modules/analytics/analytics.service'
import { MAX_EVENT_BATCH_BYTES, eventBatchSchema, eventRowsOf } from '@/modules/analytics/dto/event-batch.schema'

@ApiTags('Analytics')
@Controller('api/events')
export class AnalyticsController {
  constructor(
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
    @Inject(EnvService) private readonly env: EnvService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Lote de eventos de uso' })
  @ApiNoContentResponse({ description: 'Recebido' })
  @ApiBadRequestResponse({ description: 'Lote inválido' })
  @ApiPayloadTooLargeResponse({ description: 'Lote grande demais' })
  ingest(@Body() body: unknown, @Req() request: FastifyRequest): void {
    const contentLength = Number(request.headers['content-length'])
    if (Number.isFinite(contentLength) && contentLength > MAX_EVENT_BATCH_BYTES) {
      throw new PayloadTooLargeException('lote grande demais')
    }

    const serializedSize = Buffer.byteLength(JSON.stringify(body ?? null), 'utf8')
    if (serializedSize > MAX_EVENT_BATCH_BYTES) {
      throw new PayloadTooLargeException('lote grande demais')
    }

    const parsed = eventBatchSchema.safeParse(body)
    if (!parsed.success) {
      throw new BadRequestException('lote inválido')
    }

    this.analytics.recordEvents(
      eventRowsOf(parsed.data, {
        receivedAt: new Date(),
        ip: requestIpOf(request, this.env.trustedProxyHops) ?? '',
        userAgent: userAgentOf(request) ?? '',
      }),
    )
  }
}
