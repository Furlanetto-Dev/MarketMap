import 'reflect-metadata'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { Test } from '@nestjs/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { AppModule } from '../src/app.module'
import type { Fetcher } from '../src/common/http/provider-http'
import { EnvService } from '../src/config/env.service'
import type { EventRow } from '../src/modules/analytics/analytics.rows'
import { AnalyticsService } from '../src/modules/analytics/analytics.service'
import { DiscordService } from '../src/modules/discord/discord.service'
import { VisitorsRepository } from '../src/modules/visitors/visitors.repository'
import { VisitorsService } from '../src/modules/visitors/visitors.service'
import type { DiscordVisit, WebVisit } from '../src/modules/visitors/visitors.types'

const VALID_SESSION_ID = '22222222-2222-4222-8222-222222222222'

describe('Visitors and Discord modules', () => {
  const openApps: NestFastifyApplication[] = []

  afterEach(async () => {
    while (openApps.length > 0) {
      await openApps.pop()?.close()
    }
  })

  async function buildTestApp(options: { discordConfigured: boolean; fetcher?: Fetcher }) {
    const webVisits: WebVisit[] = []
    const discordVisits: DiscordVisit[] = []
    const events: EventRow[] = []

    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({
          DATABASE_URL: '',
          CLICKHOUSE_URL: '',
          TRUSTED_PROXY_HOPS: '1',
          DISCORD_CLIENT_ID: options.discordConfigured ? 'discord-app-123' : '',
          DISCORD_CLIENT_SECRET: options.discordConfigured ? 'discord-secret' : '',
          API_DOCS: 'false',
        }),
      ],
    })
      .overrideProvider(AnalyticsService)
      .useFactory({
        inject: [EnvService],
        factory: (env: EnvService) =>
          new AnalyticsService(env, {
            recordEvents: (rows) => events.push(...rows),
            recordRequest: () => undefined,
          }),
      })
      .overrideProvider(VisitorsService)
      .useFactory({
        inject: [VisitorsRepository],
        factory: (repo: VisitorsRepository) =>
          new VisitorsService(repo, {
            recordWebVisit: async (visit) => {
              webVisits.push(visit)
            },
            recordDiscordVisit: async (visit) => {
              discordVisits.push(visit)
            },
          }),
      })
      .overrideProvider(DiscordService)
      .useFactory({
        inject: [EnvService, VisitorsService, AnalyticsService],
        factory: (env: EnvService, visitors: VisitorsService, analytics: AnalyticsService) =>
          new DiscordService(env, visitors, analytics, options.fetcher),
      })
      .compile()

    const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false })
    await app.init()
    await app.getHttpAdapter().getInstance().ready()
    openApps.push(app)

    return { app, webVisits, discordVisits, events }
  }

  it('POST /api/visits records web visit IP and user-agent and returns 204', async () => {
    const { app, webVisits } = await buildTestApp({ discordConfigured: false })

    const res = await app.inject({
      method: 'POST',
      url: '/api/visits',
      headers: { 'x-forwarded-for': '203.0.113.15', 'user-agent': 'hype-web' },
    })

    expect(res.statusCode).toBe(204)
    expect(webVisits).toEqual([{ ip: '203.0.113.15', userAgent: 'hype-web' }])
  })

  it('GET /api/client-config exposes discordClientId or null', async () => {
    const off = await buildTestApp({ discordConfigured: false })
    expect((await off.app.inject({ method: 'GET', url: '/api/client-config' })).json()).toEqual({ discordClientId: null })

    const on = await buildTestApp({ discordConfigured: true })
    expect((await on.app.inject({ method: 'GET', url: '/api/client-config' })).json()).toEqual({ discordClientId: 'discord-app-123' })
  })

  it('POST /api/discord/token returns 503 when disabled, 400 on invalid payload, and 200 on success', async () => {
    const off = await buildTestApp({ discordConfigured: false })
    const unconfigured = await off.app.inject({
      method: 'POST',
      url: '/api/discord/token',
      payload: { code: 'abc' },
    })
    expect(unconfigured.statusCode).toBe(503)

    const on = await buildTestApp({
      discordConfigured: true,
      fetcher: async (url) => {
        if (url.endsWith('/oauth2/token')) return new Response(JSON.stringify({ access_token: 'tok_xyz' }), { status: 200 })
        if (url.endsWith('/users/@me')) return new Response(JSON.stringify({ id: '42000', username: 'pietro', global_name: 'Pietro' }), { status: 200 })
        return new Response(JSON.stringify({ nick: 'PietroGuild' }), { status: 200 })
      },
    })

    const bad = await on.app.inject({ method: 'POST', url: '/api/discord/token', payload: { code: '' } })
    expect(bad.statusCode).toBe(400)
    expect(bad.json()).toEqual({ error: 'pedido inválido' })

    const ok = await on.app.inject({
      method: 'POST',
      url: '/api/discord/token',
      headers: { 'x-forwarded-for': '198.51.100.9', 'user-agent': 'discord-client' },
      payload: { code: 'good-code', guildId: '12345678', sessionId: VALID_SESSION_ID },
    })
    expect(ok.statusCode).toBe(200)
    expect(ok.json()).toEqual({ accessToken: 'tok_xyz' })
    expect(on.discordVisits).toHaveLength(1)
    expect(on.discordVisits[0]).toMatchObject({ userId: '42000', username: 'pietro', guildNick: 'PietroGuild', ip: '198.51.100.9' })
    expect(on.events).toHaveLength(1)
    expect(on.events[0]).toMatchObject({ event: 'discord_signed_in', session_id: VALID_SESSION_ID, discord_user_id: '42000' })
  })

  it('POST /api/discord/token logs failed sign-in event and returns sanitized 502 on upstream failure', async () => {
    const on = await buildTestApp({
      discordConfigured: true,
      fetcher: async () => new Response('sensitive upstream detail', { status: 400 }),
    })

    const failed = await on.app.inject({
      method: 'POST',
      url: '/api/discord/token',
      payload: { code: 'expired-code', sessionId: VALID_SESSION_ID },
    })
    expect(failed.statusCode).toBe(502)
    expect(failed.json()).toEqual({ error: 'serviço externo indisponível' })
    expect(failed.body).not.toContain('sensitive upstream detail')
    expect(on.events).toHaveLength(1)
    expect(on.events[0]).toMatchObject({ event: 'discord_sign_in_failed', session_id: VALID_SESSION_ID })
  })
})
