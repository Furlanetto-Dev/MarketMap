import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Req } from '@nestjs/common'
import {
  ApiBadGatewayResponse,
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger'
import type { FastifyRequest } from 'fastify'
import { requestIpOf, userAgentOf } from '@/common/http/request-context'
import { EnvService } from '@/config/env.service'
import { DiscordService } from '@/modules/discord/discord.service'

@ApiTags('Discord')
@Controller('api')
export class DiscordController {
  constructor(
    @Inject(DiscordService) private readonly discord: DiscordService,
    @Inject(EnvService) private readonly env: EnvService,
  ) {}

  @Get('client-config')
  @ApiOperation({ summary: 'Configuração pública do cliente' })
  @ApiOkResponse({ description: 'Configuração pública do cliente' })
  getClientConfig(): { discordClientId: string | null } {
    return this.discord.getClientConfig()
  }

  @Post('discord/token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Troca o código do Discord por um token de acesso' })
  @ApiOkResponse({ description: 'Token de acesso' })
  @ApiBadRequestResponse({ description: 'Pedido inválido' })
  @ApiBadGatewayResponse({ description: 'O Discord recusou o código' })
  @ApiServiceUnavailableResponse({ description: 'Login com Discord não configurado' })
  exchangeToken(@Body() body: unknown, @Req() request: FastifyRequest): Promise<{ accessToken: string }> {
    return this.discord.exchangeToken(body, {
      ip: requestIpOf(request, this.env.trustedProxyHops),
      userAgent: userAgentOf(request),
    })
  }
}
