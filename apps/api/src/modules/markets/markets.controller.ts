import { BadRequestException, Controller, Get, Inject, Param, Query } from '@nestjs/common'
import {
  DEFAULT_UNIVERSE,
  HISTORY_RANGES,
  LEGACY_HISTORY_UNIVERSE,
  isHistoryRange,
  isUniverse,
} from '@hypeinvest/contracts'
import type { HeatmapSnapshot, StockHistory } from '@hypeinvest/contracts'
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger'
import { MarketsService } from '@/modules/markets/markets.service'

@ApiTags('Mercado')
@Controller('api')
export class MarketsController {
  constructor(@Inject(MarketsService) private readonly markets: MarketsService) {}

  @Get('heatmap')
  @ApiOperation({ summary: 'Mapa de calor de uma fonte, agrupado por setor' })
  @ApiQuery({ name: 'universe', required: false, description: 'Índice ou bolsa (ex: b3, ibov, sp500)' })
  @ApiOkResponse({ description: 'Mapa da fonte pedida' })
  @ApiBadRequestResponse({ description: 'Fonte inválida' })
  @ApiServiceUnavailableResponse({ description: 'Fornecedor de cotações fora do ar' })
  heatmap(@Query('universe') rawUniverse?: string): Promise<HeatmapSnapshot> {
    const universe = rawUniverse ?? DEFAULT_UNIVERSE
    if (!isUniverse(universe)) {
      throw new BadRequestException(`fonte inválida: ${universe}`)
    }
    return this.markets.heatmap(universe)
  }

  @Get('history/:ticker')
  @ApiOperation({ summary: 'Fechamentos diários de uma ação do mapa' })
  @ApiParam({ name: 'ticker', example: 'PETR4' })
  @ApiQuery({ name: 'range', required: false, enum: HISTORY_RANGES, description: 'Período do gráfico (30d, ytd, 1y, all)' })
  @ApiQuery({ name: 'universe', required: false, description: 'Índice ou bolsa' })
  @ApiOkResponse({ description: 'Histórico do período' })
  @ApiBadRequestResponse({ description: 'Período ou fonte inválidos' })
  @ApiNotFoundResponse({ description: 'Ação fora do mapa' })
  @ApiServiceUnavailableResponse({ description: 'Gráfico indisponível para esta fonte' })
  history(
    @Param('ticker') ticker: string,
    @Query('range') rawRange?: string,
    @Query('universe') rawUniverse?: string,
  ): Promise<StockHistory> {
    const range = rawRange ?? '30d'
    if (!isHistoryRange(range)) {
      throw new BadRequestException(`período inválido: ${range}`)
    }
    const universe = rawUniverse ?? LEGACY_HISTORY_UNIVERSE
    if (!isUniverse(universe)) {
      throw new BadRequestException(`fonte inválida: ${universe}`)
    }
    return this.markets.history(universe, ticker, range)
  }
}
