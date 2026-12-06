import { BadRequestException, Inject, Injectable } from '@nestjs/common'
import { DEFAULT_UNIVERSE, isPeriod, isUniverse } from '@hypeinvest/contracts'
import type { Period, Universe } from '@hypeinvest/contracts'
import { isWithinTradingWindow } from '@/common/time/market-hours'
import { EMBED_THEMES, renderHeatmapSvg } from '@/modules/markets/embed/heatmap-svg.renderer'
import type { EmbedTheme } from '@/modules/markets/embed/heatmap-svg.renderer'
import { MarketsService } from '@/modules/markets/markets.service'

const DEFAULT_PERIOD: Period = '1d'
const DEFAULT_THEME: EmbedTheme = 'dark'
const DEFAULT_WIDTH = 960
const DEFAULT_HEIGHT = 540
const MIN_WIDTH = 480
const MAX_WIDTH = 1600
const MIN_HEIGHT = 300
const MAX_HEIGHT = 1000
const MAX_CACHE_ENTRIES = 100
const IN_SESSION_CACHE_SECONDS = 300
const OFF_SESSION_CACHE_SECONDS = 900

export type EmbedQueryInput = {
  universe?: string
  period?: string
  theme?: string
  width?: string
  height?: string
}

export type ParsedEmbedParams = {
  universe: Universe
  period: Period
  theme: EmbedTheme
  width: number
  height: number
}

export type RenderedEmbedSvg = {
  svg: string
  cacheMaxAgeSeconds: number
}

function isEmbedTheme(value: string): value is EmbedTheme {
  return (EMBED_THEMES as readonly string[]).includes(value)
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

@Injectable()
export class HeatmapEmbedService {
  private readonly cache = new Map<string, string>()

  constructor(@Inject(MarketsService) private readonly markets: MarketsService) {}

  async renderSvg(query: EmbedQueryInput, now: Date = new Date()): Promise<RenderedEmbedSvg> {
    const params = parseEmbedParams(query)
    const snapshot = await this.markets.heatmap(params.universe)
    const cacheKey = `${params.universe}|${params.period}|${params.theme}|${params.width}|${params.height}|${snapshot.fetchedAt}`

    let svg = this.cache.get(cacheKey)
    if (!svg) {
      svg = renderHeatmapSvg(snapshot, params)
      if (this.cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = this.cache.keys().next().value
        if (oldestKey !== undefined) this.cache.delete(oldestKey)
      }
      this.cache.set(cacheKey, svg)
    }

    const cacheMaxAgeSeconds = isWithinTradingWindow(now) ? IN_SESSION_CACHE_SECONDS : OFF_SESSION_CACHE_SECONDS
    return { svg, cacheMaxAgeSeconds }
  }
}
