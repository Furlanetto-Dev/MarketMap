import { Hono } from 'hono'
import { serveStatic } from 'hono/bun'
import { compress } from 'hono/compress'
import { isHistoryRange, locateStock } from '../shared/heatmap'
import { brazilMarketDateOf } from './dates'
import type { HeatmapService } from './heatmap-service'
import { messageOf } from './http'
import { stockHistory } from './price-history'
import type { PriceHistory } from './price-history'

const BUILT_WEB_ROOT = './dist'

export type AppDependencies = {
  heatmap: HeatmapService
  history: PriceHistory | null
  now?: () => Date
}

export function createApp({ heatmap, history, now = () => new Date() }: AppDependencies): Hono {
  const app = new Hono()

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

  app.all('/api/*', (c) => c.json({ error: 'rota não encontrada' }, 404))
  app.use('/*', serveStatic({ root: BUILT_WEB_ROOT }))
  app.get('*', serveStatic({ path: `${BUILT_WEB_ROOT}/index.html` }))

  return app
}
