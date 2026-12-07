import { BadRequestException, Inject, Injectable } from '@nestjs/common'
import { DEFAULT_UNIVERSE, isPeriod, isUniverse } from '@hypeinvest/contracts'
import type { Period, Universe } from '@hypeinvest/contracts'
import { isWithinTradingWindow } from '@/common/time/market-hours'
import { renderSvgToPng } from '@/modules/markets/embed/heatmap-png.renderer'
import { EMBED_THEMES, renderHeatmapSvg } from '@/modules/markets/embed/heatmap-svg.renderer'
import type { EmbedTheme } from '@/modules/markets/embed/heatmap-svg.renderer'
import { MarketsService } from '@/modules/markets/markets.service'

export const EMBED_FORMATS = ['svg', 'png'] as const
export type EmbedFormat = (typeof EMBED_FORMATS)[number]

const DEFAULT_PERIOD: Period = '1d'
const DEFAULT_THEME: EmbedTheme = 'dark'
const DEFAULT_WIDTH = 960
const DEFAULT_HEIGHT = 540
const MIN_WIDTH = 480
const MAX_WIDTH = 1600
const MIN_HEIGHT = 300
const MAX_HEIGHT = 1000
const MAX_SVG_CACHE_ENTRIES = 100
const MAX_PNG_CACHE_ENTRIES = 40
const IN_SESSION_CACHE_SECONDS = 60
const OFF_SESSION_CACHE_SECONDS = 120
const RASTER_BOT_USER_AGENT = /discordbot|twitterbot|facebookexternalhit|whatsapp|telegrambot|slackbot/i

export type EmbedQueryInput = {
  universe?: string
  period?: string
  theme?: string
  width?: string
  height?: string
  format?: string
}

export type EmbedRequestHeaders = {
  accept?: string
  userAgent?: string
}

export type ParsedEmbedParams = {
  universe: Universe
  period: Period
  theme: EmbedTheme
  width: number
  height: number
}

export type RenderedEmbed = {
  format: EmbedFormat
  contentType: string
  body: string | Buffer
  cacheMaxAgeSeconds: number
  vary: boolean
}

function isEmbedTheme(value: string): value is EmbedTheme {
  return (EMBED_THEMES as readonly string[]).includes(value)
}

function isEmbedFormat(value: string): value is EmbedFormat {
  return (EMBED_FORMATS as readonly string[]).includes(value)
}

function parseDimension(raw: string | undefined, fallback: number, min: number, max: number, label: string): number {
  if (raw === undefined || raw === '') return fallback
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new BadRequestException(`${label} inválido: use um inteiro entre ${min} e ${max}`)
  }
  return parsed
}

export function parseEmbedParams(query: EmbedQueryInput): ParsedEmbedParams {
  const universe = query.universe || DEFAULT_UNIVERSE
  if (!isUniverse(universe)) {
    throw new BadRequestException(`fonte inválida: ${universe}`)
  }

  const period = query.period || DEFAULT_PERIOD
  if (!isPeriod(period)) {
    throw new BadRequestException(`período inválido: ${period}`)
  }

  const theme = query.theme || DEFAULT_THEME
  if (!isEmbedTheme(theme)) {
    throw new BadRequestException(`tema inválido: ${theme}`)
  }

  const width = parseDimension(query.width, DEFAULT_WIDTH, MIN_WIDTH, MAX_WIDTH, 'width')
  const height = parseDimension(query.height, DEFAULT_HEIGHT, MIN_HEIGHT, MAX_HEIGHT, 'height')

  return { universe, period, theme, width, height }
}

export function resolveEmbedFormat(
  rawFormat: string | undefined,
  headers: EmbedRequestHeaders = {},
  fixedFormat?: EmbedFormat,
): EmbedFormat {
  if (fixedFormat) return fixedFormat
  if (rawFormat !== undefined && rawFormat !== '') {
    if (!isEmbedFormat(rawFormat)) {
      throw new BadRequestException(`formato inválido: ${rawFormat}`)
    }
    return rawFormat
  }
  if (headers.userAgent && RASTER_BOT_USER_AGENT.test(headers.userAgent)) return 'png'
  const accept = (headers.accept ?? '').toLowerCase()
  if (accept.includes('image/png') && !accept.includes('image/svg+xml')) return 'png'
  return 'svg'
}

function putBounded<T>(cache: Map<string, T>, key: string, value: T, maxEntries: number): void {
  if (cache.size >= maxEntries) {
    const oldestKey = cache.keys().next().value
    if (oldestKey !== undefined) cache.delete(oldestKey)
  }
  cache.set(key, value)
}

@Injectable()
export class HeatmapEmbedService {
  private readonly svgCache = new Map<string, string>()
  private readonly pngCache = new Map<string, Buffer>()

  constructor(@Inject(MarketsService) private readonly markets: MarketsService) {}

  private getOrRenderSvg(
    snapshot: Awaited<ReturnType<MarketsService['heatmap']>>,
    params: ParsedEmbedParams,
  ): string {
    const cacheKey = `${params.universe}|${params.period}|${params.theme}|${params.width}|${params.height}|${snapshot.fetchedAt}`
    let svg = this.svgCache.get(cacheKey)
    if (!svg) {
      svg = renderHeatmapSvg(snapshot, params)
      putBounded(this.svgCache, cacheKey, svg, MAX_SVG_CACHE_ENTRIES)
    }
    return svg
  }

  async render(
    query: EmbedQueryInput,
    options: { fixedFormat?: EmbedFormat; headers?: EmbedRequestHeaders; now?: Date } = {},
  ): Promise<RenderedEmbed> {
    const params = parseEmbedParams(query)
    const format = resolveEmbedFormat(query.format, options.headers, options.fixedFormat)
    const snapshot = await this.markets.heatmap(params.universe)
    const cacheMaxAgeSeconds = isWithinTradingWindow(options.now ?? new Date())
      ? IN_SESSION_CACHE_SECONDS
      : OFF_SESSION_CACHE_SECONDS
    const vary = options.fixedFormat === undefined

    if (format === 'png') {
      const pngParams: ParsedEmbedParams = {
        ...params,
        theme: params.theme === 'auto' ? 'dark' : params.theme,
      }
      const cacheKey = `${pngParams.universe}|${pngParams.period}|${pngParams.theme}|${pngParams.width}|${pngParams.height}|${snapshot.fetchedAt}`
      let png = this.pngCache.get(cacheKey)
      if (!png) {
        png = renderSvgToPng(this.getOrRenderSvg(snapshot, pngParams))
        putBounded(this.pngCache, cacheKey, png, MAX_PNG_CACHE_ENTRIES)
      }
      return {
        format: 'png',
        contentType: 'image/png',
        body: png,
        cacheMaxAgeSeconds,
        vary,
      }
    }

    return {
      format: 'svg',
      contentType: 'image/svg+xml; charset=utf-8',
      body: this.getOrRenderSvg(snapshot, params),
      cacheMaxAgeSeconds,
      vary,
    }
  }
}
