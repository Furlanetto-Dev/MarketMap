import { Hono } from 'hono'
import type { Context } from 'hono'
import { getConnInfo, serveStatic } from 'hono/bun'
import { compress } from 'hono/compress'
import { z } from 'zod'
import { isHistoryRange, locateStock } from '../shared/heatmap'
import { clientIpOf } from './client-ip'
import { brazilMarketDateOf } from './dates'
import { exchangeDiscordCode, fetchDiscordIdentity } from './discord-oauth'
import type { DiscordCredentials } from './discord-oauth'
import type { HeatmapService } from './heatmap-service'
import { defaultFetcher, messageOf } from './http'
import type { Fetcher } from './http'
import { stockHistory } from './price-history'
import type { PriceHistory } from './price-history'
import type { VisitorLog } from './visitors'

const BUILT_WEB_ROOT = './dist'

const discordTokenRequest = z.object({
  code: z.string().min(1),
  guildId: z
    .string()
    .regex(/^\d{5,25}$/)
    .nullish(),
})

export type DiscordSignIn = { credentials: DiscordCredentials; fetch?: Fetcher }

export type AppDependencies = {
  heatmap: HeatmapService
  history: PriceHistory | null
  visitors?: VisitorLog | null
  discord?: DiscordSignIn | null
  trustedProxyHops?: number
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

export function createApp({ heatmap, history, visitors = null, discord = null, trustedProxyHops = 0, now = () => new Date() }: AppDependencies): Hono {
  const app = new Hono()

  function requestIpOf(c: Context): string | null {
    return clientIpOf(c.req.header('x-forwarded-for'), socketIpOf(c), trustedProxyHops)
  }

  function userAgentOf(c: Context): string | null {
    return c.req.header('user-agent') ?? null
  }

  app.use('/api/*', compress())

  app.get('/api/heatmap', async (c) => {
    try {
      return c.json(await heatmap.snapshot())
    } catch (error) {
      console.error('Mapa de calor indisponível', error)
      return c.json({ error: messageOf(error) }, 503)
    }
  })

  app.get('/api/history/:ticker', async (c) => {
    if (!history) return c.json({ error: 'histórico indisponível: configure DATABASE_URL' }, 503)
    const range = c.req.query('range') ?? '30d'
    if (!isHistoryRange(range)) return c.json({ error: `período inválido: ${range}` }, 400)
    try {
      const located = locateStock(await heatmap.snapshot(), c.req.param('ticker').toUpperCase())
      if (!located) return c.json({ error: 'ação fora do mapa' }, 404)
      return c.json(await stockHistory(history, located.stock, range, brazilMarketDateOf(now())))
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

  app.post('/api/discord/token', async (c) => {
    if (!discord) return c.json({ error: 'login com Discord não configurado' }, 503)
    const request = discordTokenRequest.safeParse(await c.req.json().catch(() => null))
    if (!request.success) return c.json({ error: 'pedido inválido' }, 400)
    const fetcher = discord.fetch ?? defaultFetcher()
    try {
      const accessToken = await exchangeDiscordCode(fetcher, discord.credentials, request.data.code)
      const identity = await fetchDiscordIdentity(fetcher, accessToken, request.data.guildId ?? null)
      await visitors?.recordDiscordVisit({ ...identity, ip: requestIpOf(c), userAgent: userAgentOf(c) }).catch(logVisitFailure)
      return c.json({ accessToken })
    } catch (error) {
      console.error('Login com Discord falhou', error)
      return c.json({ error: messageOf(error) }, 502)
    }
  })

  app.all('/api/*', (c) => c.json({ error: 'rota não encontrada' }, 404))
  app.use('/*', serveStatic({ root: BUILT_WEB_ROOT }))
  app.get('*', serveStatic({ path: `${BUILT_WEB_ROOT}/index.html` }))

  return app
}
