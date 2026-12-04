import { BadGatewayException, BadRequestException, Inject, Injectable, Logger, Optional, ServiceUnavailableException } from '@nestjs/common'
import type { Fetcher } from '@/common/http/provider-http'
import { defaultFetcher, messageOf } from '@/common/http/provider-http'
import { EnvService } from '@/config/env.service'
import { NO_SESSION_ID, emptyEventRow } from '@/modules/analytics/analytics.rows'
import type { EventRow } from '@/modules/analytics/analytics.rows'
import { AnalyticsService } from '@/modules/analytics/analytics.service'
import { VisitorsService } from '@/modules/visitors/visitors.service'
import { discordTokenRequestSchema, exchangeDiscordCode, fetchDiscordIdentity } from '@/modules/discord/discord-oauth.client'
import type { DiscordIdentity } from '@/modules/discord/discord-oauth.client'

export const DISCORD_FETCHER = Symbol('DISCORD_FETCHER')

export type DiscordRequestMeta = {
  ip: string | null
  userAgent: string | null
}

@Injectable()
export class DiscordService {
  private readonly logger = new Logger(DiscordService.name)
  private readonly fetcher: Fetcher

  constructor(
    @Inject(EnvService) private readonly env: EnvService,
    @Inject(VisitorsService) private readonly visitors: VisitorsService,
    @Inject(AnalyticsService) private readonly analytics: AnalyticsService,
    @Optional() @Inject(DISCORD_FETCHER) customFetcher?: Fetcher,
  ) {
    this.fetcher = customFetcher ?? defaultFetcher()
  }

  getClientConfig(): { discordClientId: string | null } {
    return { discordClientId: this.env.discord?.clientId ?? null }
  }

  private discordEventRow(
    event: string,
    sessionId: string | null | undefined,
    meta: DiscordRequestMeta,
    properties: Record<string, string>,
  ): EventRow {
    return {
      ...emptyEventRow(event, new Date()),
      session_id: sessionId ?? NO_SESSION_ID,
      surface: 'discord',
      ip: meta.ip ?? '',
      user_agent: meta.userAgent ?? '',
      properties,
    }
  }

  private signedInRow(identity: DiscordIdentity, sessionId: string | null | undefined, meta: DiscordRequestMeta): EventRow {
    return {
      ...this.discordEventRow('discord_signed_in', sessionId, meta, {
        username: identity.username,
        global_name: identity.globalName ?? '',
        guild_nick: identity.guildNick ?? '',
      }),
      discord_user_id: identity.userId,
      discord_guild_id: identity.guildId ?? '',
    }
  }

  async exchangeToken(rawBody: unknown, meta: DiscordRequestMeta): Promise<{ accessToken: string }> {
    const credentials = this.env.discord
    if (!credentials) {
      throw new ServiceUnavailableException('login com Discord não configurado')
    }

    const parsed = discordTokenRequestSchema.safeParse(rawBody)
    if (!parsed.success) {
      throw new BadRequestException('pedido inválido')
    }

    try {
      const accessToken = await exchangeDiscordCode(this.fetcher, credentials, parsed.data.code)
      const identity = await fetchDiscordIdentity(this.fetcher, accessToken, parsed.data.guildId ?? null, this.logger)
      await this.visitors.recordDiscordVisit({ ...identity, ip: meta.ip, userAgent: meta.userAgent })
      this.analytics.recordEvents([this.signedInRow(identity, parsed.data.sessionId, meta)])
      return { accessToken }
    } catch (error) {
      const reason = messageOf(error)
      this.logger.error(`Login com Discord falhou: ${reason}`)
      this.analytics.recordEvents([this.discordEventRow('discord_sign_in_failed', parsed.data.sessionId, meta, { message: reason })])
      throw new BadGatewayException('O Discord recusou o código')
    }
  }
}
