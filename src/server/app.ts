import { swaggerUI } from '@hono/swagger-ui'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { getConnInfo, serveStatic } from 'hono/bun'
import { compress } from 'hono/compress'
import { EVENTS_PATH, SESSION_HEADER, SURFACE_HEADER, isSurface } from '../shared/analytics'
import { isHistoryRange } from '../shared/heatmap'
import { DEFAULT_UNIVERSE, LEGACY_HISTORY_UNIVERSE, isUniverse } from '../shared/universes'
import { disabledAnalytics } from './analytics/analytics'
import type { Analytics } from './analytics/analytics'
import { MAX_EVENT_BATCH_BYTES, eventBatchSchema, eventRowsOf } from './analytics/event-batch'
import { NO_SESSION_ID, emptyEventRow } from './analytics/rows'
import type { EventRow, HttpRequestRow } from './analytics/rows'
import { API_DOCS_PATH, OPENAPI_PATH, openApiDocument } from './api-docs'
import { clientIpOf } from './client-ip'
import { discordTokenRequestSchema, exchangeDiscordCode, fetchDiscordIdentity } from './discord-oauth'
import type { DiscordCredentials, DiscordIdentity } from './discord-oauth'
import { defaultFetcher, messageOf } from './http'
import type { Fetcher } from './http'
import type { Markets } from './markets'
import type { VisitorLog } from './visitors'

const BUILT_WEB_ROOT = './dist'
const SESSION_ID = /^[0-9a-f-]{36}$/i
const MAX_LOGGED_QUERY_LENGTH = 500
const DURATION_DECIMALS = 100

export type DiscordSignIn = { credentials: DiscordCredentials; fetch?: Fetcher }

export type AppDependencies = {
  markets: Markets
  visitors?: VisitorLog | null
  discord?: DiscordSignIn | null
  analytics?: Analytics
  trustedProxyHops?: number
  apiDocs?: boolean
  now?: () => Date
}

function socketIpOf(c: Context): string | null {
  try {
    return getConnInfo(c).remote.address ?? null
  } catch {
    return null
  }
}

function logVisitFailure(error: unknown) {
  console.error(`Visita não registrada: ${messageOf(error)}`)
}

function sessionIdOf(c: Context): string {
  const header = c.req.header(SESSION_HEADER) ?? ''
  return SESSION_ID.test(header) ? header.toLowerCase() : ''
}

function surfaceOf(c: Context): string {
  const header = c.req.header(SURFACE_HEADER)
  return isSurface(header) ? header : ''
}

function jsonOrNull(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

export function createApp({
  markets,
  visitors = null,
  discord = null,
  analytics = disabledAnalytics,
  trustedProxyHops = 0,
  apiDocs = false,
  now = () => new Date(),
}: AppDependencies): Hono {
  const app = new Hono()

  function requestIpOf(c: Context): string | null {
    return clientIpOf(c.req.header('x-forwarded-for'), socketIpOf(c), trustedProxyHops)
  }

  function userAgentOf(c: Context): string | null {
    return c.req.header('user-agent') ?? null
  }

  function httpRequestRow(c: Context, durationMs: number): HttpRequestRow {
    return {
      received_at: now().toISOString(),
      method: c.req.method,
      path: c.req.path,
      query: new URL(c.req.url).search.slice(1, MAX_LOGGED_QUERY_LENGTH + 1),
      status: c.res.status,
      duration_ms: Math.round(durationMs * DURATION_DECIMALS) / DURATION_DECIMALS,
      response_bytes: Number(c.res.headers.get('content-length')) || 0,
      ip: requestIpOf(c) ?? '',
      user_agent: userAgentOf(c) ?? '',
      referer: c.req.header('referer') ?? '',
      session_id: sessionIdOf(c),
      surface: surfaceOf(c),
    }
  }

  function discordEventRow(c: Context, event: string, sessionId: string | null | undefined, properties: Record<string, string>): EventRow {
    return {
      ...emptyEventRow(event, now()),
      session_id: sessionId ?? NO_SESSION_ID,
      surface: 'discord',
      ip: requestIpOf(c) ?? '',
      user_agent: userAgentOf(c) ?? '',
      properties,
    }
  }

  function signedInRow(c: Context, identity: DiscordIdentity, sessionId: string | null | undefined): EventRow {
    return {
      ...discordEventRow(c, 'discord_signed_in', sessionId, {
        username: identity.username,
        global_name: identity.globalName ?? '',
        guild_nick: identity.guildNick ?? '',
      }),
      discord_user_id: identity.userId,
      discord_guild_id: identity.guildId ?? '',
    }
  }

  app.use('*', async (c, next) => {
    const startedAt = performance.now()
    await next()
    if (c.req.path !== EVENTS_PATH) analytics.recordRequest(httpRequestRow(c, performance.now() - startedAt))
  })

  app.use('/api/*', compress())

  app.get('/api/heatmap', async (c) => {
    const universe = c.req.query('universe') ?? DEFAULT_UNIVERSE
    if (!isUniverse(universe)) return c.json({ error: `fonte inválida: ${universe}` }, 400)
    try {
      return c.json(await markets.heatmap(universe))
    } catch (error) {
      console.error('Mapa de calor indisponível', error)
      return c.json({ error: messageOf(error) }, 503)
    }
  })

  app.get('/api/history/:ticker', async (c) => {
    const range = c.req.query('range') ?? '30d'
    if (!isHistoryRange(range)) return c.json({ error: `período inválido: ${range}` }, 400)
    const universe = c.req.query('universe') ?? LEGACY_HISTORY_UNIVERSE
    if (!isUniverse(universe)) return c.json({ error: `fonte inválida: ${universe}` }, 400)
    try {
      const history = await markets.history(universe, c.req.param('ticker').toUpperCase(), range)
      if (!history) return c.json({ error: 'ação fora do mapa' }, 404)
      return c.json(history)
    } catch (error) {
      console.error('Histórico indisponível', error)
      return c.json({ error: messageOf(error) }, 503)
    }
  })

  app.get('/api/client-config', (c) => c.json({ discordClientId: discord?.credentials.clientId ?? null }))

  app.post('/api/visits', async (c) => {
    const ip = requestIpOf(c)
    if (visitors && ip) await visitors.recordWebVisit({ ip, userAgent: userAgentOf(c) }).catch(logVisitFailure)
    return c.body(null, 204)
  })

  app.post(EVENTS_PATH, async (c) => {
    if (Number(c.req.header('content-length')) > MAX_EVENT_BATCH_BYTES) return c.json({ error: 'lote grande demais' }, 413)
    const body = await c.req.text()
    if (body.length > MAX_EVENT_BATCH_BYTES) return c.json({ error: 'lote grande demais' }, 413)
    const batch = eventBatchSchema.safeParse(jsonOrNull(body))
    if (!batch.success) return c.json({ error: 'lote inválido' }, 400)
    analytics.recordEvents(eventRowsOf(batch.data, { receivedAt: now(), ip: requestIpOf(c) ?? '', userAgent: userAgentOf(c) ?? '' }))
    return c.body(null, 204)
  })

  app.post('/api/discord/token', async (c) => {
    if (!discord) return c.json({ error: 'login com Discord não configurado' }, 503)
    const request = discordTokenRequestSchema.safeParse(await c.req.json().catch(() => null))
    if (!request.success) return c.json({ error: 'pedido inválido' }, 400)
    const fetcher = discord.fetch ?? defaultFetcher()
    try {
      const accessToken = await exchangeDiscordCode(fetcher, discord.credentials, request.data.code)
      const identity = await fetchDiscordIdentity(fetcher, accessToken, request.data.guildId ?? null)
      await visitors?.recordDiscordVisit({ ...identity, ip: requestIpOf(c), userAgent: userAgentOf(c) }).catch(logVisitFailure)
      analytics.recordEvents([signedInRow(c, identity, request.data.sessionId)])
      return c.json({ accessToken })
    } catch (error) {
      console.error('Login com Discord falhou', error)
      analytics.recordEvents([discordEventRow(c, 'discord_sign_in_failed', request.data.sessionId, { message: messageOf(error) })])
      return c.json({ error: messageOf(error) }, 502)
    }
  })

  if (apiDocs) {
    const document = openApiDocument()
    app.get(OPENAPI_PATH, (c) => c.json(document))
    app.get(API_DOCS_PATH, swaggerUI({ url: OPENAPI_PATH, title: document.info.title }))
  }

  app.all('/api/*', (c) => c.json({ error: 'rota não encontrada' }, 404))
  app.use('/*', serveStatic({ root: BUILT_WEB_ROOT }))
  app.get('*', serveStatic({ path: `${BUILT_WEB_ROOT}/index.html` }))

  return app
}
