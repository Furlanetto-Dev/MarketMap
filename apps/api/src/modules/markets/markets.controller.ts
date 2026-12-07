import { BadRequestException, Controller, Get, Inject, Param, Query, Res } from '@nestjs/common'
import type { FastifyReply } from 'fastify'
import {
  DEFAULT_UNIVERSE,
  HISTORY_RANGES,
  LEGACY_HISTORY_UNIVERSE,
  PERIODS,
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
  ApiProduces,
  ApiQuery,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger'
import { HeatmapEmbedService } from '@/modules/markets/embed/heatmap-embed.service'
import { EMBED_THEMES } from '@/modules/markets/embed/heatmap-svg.renderer'
import { MarketsService } from '@/modules/markets/markets.service'

@ApiTags('Mercado')
@Controller('api')
export class MarketsController {
  constructor(
    @Inject(MarketsService) private readonly markets: MarketsService,
    @Inject(HeatmapEmbedService) private readonly embed: HeatmapEmbedService,
  ) {}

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

  @Get('embed/heatmap.svg')
  @ApiOperation({ summary: 'SVG dinâmico do mapa de calor para embed (GitHub README, sites e blogs)' })
  @ApiProduces('image/svg+xml')
  @ApiQuery({ name: 'universe', required: false, description: 'Índice ou bolsa (ex: ibov, b3, sp500, nasdaq100)' })
  @ApiQuery({ name: 'period', required: false, enum: PERIODS, description: 'Período da variação (1d, 30d, ytd, 1y, all)' })
  @ApiQuery({ name: 'theme', required: false, enum: EMBED_THEMES, description: 'Tema visual (dark, light, auto)' })
  @ApiQuery({ name: 'width', required: false, description: 'Largura em px (480 a 1600; padrão 960)' })
  @ApiQuery({ name: 'height', required: false, description: 'Altura em px (300 a 1000; padrão 540)' })
  @ApiOkResponse({ description: 'Imagem SVG autocontida do mapa de calor' })
  @ApiBadRequestResponse({ description: 'Parâmetro inválido' })
  @ApiServiceUnavailableResponse({ description: 'Fornecedor de cotações fora do ar' })
  async embedHeatmapSvg(
    @Res() reply: FastifyReply,
    @Query('universe') universe?: string,
    @Query('period') period?: string,
    @Query('theme') theme?: string,
    @Query('width') width?: string,
    @Query('height') height?: string,
  ): Promise<void> {
    const { svg, cacheMaxAgeSeconds } = await this.embed.renderSvg({ universe, period, theme, width, height })
    reply
      .header('Content-Type', 'image/svg+xml; charset=utf-8')
      .header('Cache-Control', `public, max-age=${cacheMaxAgeSeconds}, s-maxage=${cacheMaxAgeSeconds}`)
      .header('X-Content-Type-Options', 'nosniff')
      .send(svg)
  }
}
