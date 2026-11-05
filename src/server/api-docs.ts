import { z } from 'zod'
import { EVENTS_PATH } from '../shared/analytics'
import { HISTORY_RANGES, PERIODS } from '../shared/heatmap'
import type { HeatmapSnapshot, QuoteSourceId, StockHistory } from '../shared/heatmap'
import { DEFAULT_UNIVERSE, LEGACY_HISTORY_UNIVERSE, UNIVERSE_CATALOG } from '../shared/universes'
import { eventBatchSchema } from './analytics/event-batch'
import { discordTokenRequestSchema } from './discord-oauth'

export const OPENAPI_PATH = '/api/openapi.json'
export const API_DOCS_PATH = '/api/docs'

const JSON_CONTENT = 'application/json'
const QUOTE_SOURCES = ['brapi', 'fake', 'tradingview'] as const satisfies readonly QuoteSourceId[]

const apiSchemas = z.registry<{ id: string; description?: string }>()

const apiError = z.object({ error: z.string() }).register(apiSchemas, { id: 'ApiError' })

const periodChange = z
  .object({ percent: z.number(), baseDate: z.string().nullable() })
  .register(apiSchemas, { id: 'PeriodChange', description: 'Variação em %; baseDate é o pregão usado como base, quando conhecido.' })

const heatmapStock = z
  .object({
    ticker: z.string(),
    name: z.string(),
    price: z.number(),
    size: z.number(),
    indexWeight: z.number().nullable(),
    marketCap: z.number().nullable(),
    logoUrl: z.string().nullable(),
    changes: z.partialRecord(z.enum(PERIODS), periodChange),
    currency: z.string().optional(),
    marketCapCurrency: z.string().optional(),
  })
  .register(apiSchemas, { id: 'HeatmapStock', description: 'currency e marketCapCurrency só vêm quando diferem da moeda do mapa.' })

export const heatmapSnapshotSchema = z
  .object({
    universe: z.string(),
    source: z.enum(QUOTE_SOURCES),
    currency: z.string(),
    fetchedAt: z.iso.datetime(),
    historyAvailable: z.boolean(),
    chartAvailable: z.boolean(),
    sectors: z.array(z.object({ name: z.string(), stocks: z.array(heatmapStock) }).register(apiSchemas, { id: 'HeatmapSector' })),
  })
  .register(apiSchemas, { id: 'HeatmapSnapshot' }) satisfies z.ZodType<HeatmapSnapshot>

export const stockHistorySchema = z
  .object({
    ticker: z.string(),
    range: z.enum(HISTORY_RANGES),
    points: z.array(z.object({ date: z.iso.date(), close: z.number() }).register(apiSchemas, { id: 'HistoryPoint' })),
    low: z.number().nullable(),
    high: z.number().nullable(),
  })
  .register(apiSchemas, { id: 'StockHistory' }) satisfies z.ZodType<StockHistory>

const clientConfig = z.object({ discordClientId: z.string().nullable() }).register(apiSchemas, { id: 'ClientConfig' })

const discordToken = z.object({ accessToken: z.string() }).register(apiSchemas, { id: 'DiscordToken' })

eventBatchSchema.register(apiSchemas, { id: 'EventBatch' })
discordTokenRequestSchema.register(apiSchemas, { id: 'DiscordTokenRequest' })

function schemaRef(id: string) {
  return { $ref: `#/components/schemas/${id}` }
}

function jsonResponse(description: string, schemaId: string) {
  return { description, content: { [JSON_CONTENT]: { schema: schemaRef(schemaId) } } }
}

function errorResponse(description: string) {
  return jsonResponse(description, 'ApiError')
}

function jsonBody(schemaId: string) {
  return { required: true, content: { [JSON_CONTENT]: { schema: schemaRef(schemaId) } } }
}

function universeParameter(defaultUniverse: string) {
  return {
    name: 'universe',
    in: 'query',
    required: false,
    description: 'Índice ou bolsa: ibov (Ibovespa), b3 (todas da B3), sp500 (S&P 500), jp-ni225 (Nikkei 225)… A lista completa está no menu.',
    schema: { type: 'string', enum: UNIVERSE_CATALOG.map((info) => info.id), default: defaultUniverse },
  }
}

const NO_CONTENT = { description: 'Recebido' }

function componentSchemas() {
  const { schemas } = z.toJSONSchema(apiSchemas, { uri: (id) => schemaRef(id).$ref })
  return Object.fromEntries(Object.entries(schemas).map(([id, { $schema, $id, ...schema }]) => [id, schema]))
}

export function openApiDocument() {
  return {
    openapi: '3.1.0',
    info: { title: 'hypeinvest API', version: '1.0.0', description: 'Mapa de calor das bolsas do Brasil e do mundo.' },
    tags: [{ name: 'Mercado' }, { name: 'Analytics' }, { name: 'Discord' }],
    paths: {
      '/api/heatmap': {
        get: {
          tags: ['Mercado'],
          summary: 'Mapa de calor de uma fonte, agrupado por setor',
          parameters: [universeParameter(DEFAULT_UNIVERSE)],
          responses: {
            200: jsonResponse('Mapa da fonte pedida', 'HeatmapSnapshot'),
            400: errorResponse('Fonte inválida'),
            503: errorResponse('Fornecedor de cotações fora do ar'),
          },
        },
      },
      '/api/history/{ticker}': {
        get: {
          tags: ['Mercado'],
          summary: 'Fechamentos diários de uma ação do mapa',
          parameters: [
            { name: 'ticker', in: 'path', required: true, schema: { type: 'string', example: 'PETR4' } },
            { name: 'range', in: 'query', required: false, schema: { type: 'string', enum: HISTORY_RANGES, default: '30d' } },
            universeParameter(LEGACY_HISTORY_UNIVERSE),
          ],
          responses: {
            200: jsonResponse('Histórico do período', 'StockHistory'),
            400: errorResponse('Período ou fonte inválidos'),
            404: errorResponse('Ação fora do mapa'),
            503: errorResponse('Gráfico indisponível para esta fonte'),
          },
        },
      },
      '/api/client-config': {
        get: { tags: ['Discord'], summary: 'Configuração pública do cliente', responses: { 200: jsonResponse('Configuração', 'ClientConfig') } },
      },
      '/api/visits': {
        post: { tags: ['Analytics'], summary: 'Registra uma visita pelo navegador', responses: { 204: NO_CONTENT } },
      },
      [EVENTS_PATH]: {
        post: {
          tags: ['Analytics'],
          summary: 'Lote de eventos de uso',
          requestBody: jsonBody('EventBatch'),
          responses: { 204: NO_CONTENT, 400: errorResponse('Lote inválido'), 413: errorResponse('Lote grande demais') },
        },
      },
      '/api/discord/token': {
        post: {
          tags: ['Discord'],
          summary: 'Troca o código do Discord por um token de acesso',
          requestBody: jsonBody('DiscordTokenRequest'),
          responses: {
            200: jsonResponse('Token de acesso', 'DiscordToken'),
            400: errorResponse('Pedido inválido'),
            502: errorResponse('O Discord recusou o código'),
            503: errorResponse('Login com Discord não configurado'),
          },
        },
      },
    },
    components: { schemas: componentSchemas() },
  }
}
