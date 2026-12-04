import { Controller, Get, Inject } from '@nestjs/common'
import { ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger'
import { SkipThrottle } from '@nestjs/throttler'
import { HealthService } from '@/modules/health/health.service'
import type { HealthReport } from '@/modules/health/health.service'

@ApiTags('Saúde')
@SkipThrottle()
@Controller('api/health')
export class HealthController {
  constructor(@Inject(HealthService) private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({ summary: 'Verifica disponibilidade da API e conexão com o banco' })
  @ApiOkResponse({ description: 'API operacional' })
  @ApiServiceUnavailableResponse({ description: 'Banco de dados configurado está indisponível' })
  check(): Promise<HealthReport> {
    return this.healthService.check()
  }
}
