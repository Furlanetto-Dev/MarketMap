import 'reflect-metadata'
import type { HeatmapSnapshot } from '@hypeinvest/contracts'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { Test } from '@nestjs/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { AppModule } from '@/app.module'
import { injectOpenGraphMeta, resolveRequestOrigin } from '@/common/http/og-metadata'
import { parseEmbedParams, resolveEmbedFormat } from '@/modules/markets/embed/heatmap-embed.service'
import { colorForChangeHex, renderHeatmapSvg } from '@/modules/markets/embed/heatmap-svg.renderer'
import { squarify } from '@/modules/markets/embed/treemap-squarify'

const sampleSnapshot: HeatmapSnapshot = {
  universe: 'ibov',
  source: 'fake',
  currency: 'BRL',
  fetchedAt: '2026-12-06T18:00:00.000Z',
  historyAvailable: true,
  chartAvailable: true,
  sectors: [
    {
      name: 'Petróleo & Gás',
      stocks: [
        {
          ticker: 'PETR4',
          name: 'Petrobras',
          price: 41.78,
          size: 12,
          indexWeight: 12,
          marketCap: 540_000_000_000,
          logoUrl: 'https://icons.brapi.dev/icons/PETR4.svg',
          changes: { '1d': { percent: 2.35, baseDate: null }, '30d': { percent: -5.1, baseDate: '2026-11-05' } },
        },
        {
          ticker: 'PRIO3',
          name: 'Prio',
          price: 45.1,
          size: 4,
          indexWeight: 4,
          marketCap: 40_000_000_000,
          logoUrl: null,
          changes: { '1d': { percent: -1.8, baseDate: null } },
        },
      ],
    },
    {
      name: 'Financeiro',
      stocks: [
        {
          ticker: 'ITUB4',
          name: 'Itaú',
          price: 40.81,
          size: 10,
          indexWeight: 10,
          marketCap: 380_000_000_000,
          logoUrl: null,
          changes: { '1d': { percent: 0, baseDate: null } },
        },
      ],
    },
  ],
}

describe('squarify treemap layout', () => {
  it('fills the bounding box preserving proportional areas and ignores non-positive weights', () => {
    const bounds = { x: 10, y: 20, width: 400, height: 200 }
    const rects = squarify(
      [
        { item: 'A', value: 50 },
        { item: 'B', value: 30 },
        { item: 'C', value: 20 },
        { item: 'ZERO', value: 0 },
      ],
      bounds,
    )

    expect(rects.map((rect) => rect.item)).toEqual(['A', 'B', 'C'])
    const totalArea = rects.reduce((sum, rect) => sum + rect.width * rect.height, 0)
    expect(totalArea).toBeCloseTo(bounds.width * bounds.height, 5)
    for (const rect of rects) {
      expect(rect.x).toBeGreaterThanOrEqual(bounds.x - 1e-6)
      expect(rect.y).toBeGreaterThanOrEqual(bounds.y - 1e-6)
      expect(rect.x + rect.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1e-6)
      expect(rect.y + rect.height).toBeLessThanOrEqual(bounds.y + bounds.height + 1e-6)
    }
  })

  it('returns empty array on empty input or zero area', () => {
    expect(squarify([], { x: 0, y: 0, width: 100, height: 100 })).toEqual([])
    expect(squarify([{ item: 'A', value: 10 }], { x: 0, y: 0, width: 0, height: 100 })).toEqual([])
  })
})

describe('renderHeatmapSvg', () => {
  it('maps negative, neutral, positive, and missing changes to distinct hex colors', () => {
    const down = colorForChangeHex(-3, '1d')
    const flat = colorForChangeHex(0, '1d')
    const up = colorForChangeHex(3, '1d')
    const missing = colorForChangeHex(null, '1d')

    expect(down).toBe('#f63538')
    expect(flat).toBe('#414554')
    expect(up).toBe('#30cc5a')
    expect(missing).toBe('#2b2f38')
  })

  it('produces self-contained Camo-safe SVG with escaped XML and theme support', () => {
    const svg = renderHeatmapSvg(sampleSnapshot, { period: '1d', theme: 'auto', width: 960, height: 540 })

    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true)
    expect(svg.endsWith('</svg>')).toBe(true)
    expect(svg).toContain('@media (prefers-color-scheme: dark)')
    expect(svg).toContain('PETRÓLEO &amp; GÁS')
    expect(svg).toContain('PETR4')
    expect(svg).toContain('+2,35%')
    expect(svg).toContain('ITUB4')
    expect(svg).not.toContain('<script')
    expect(svg).not.toContain('<image')
    expect(svg).not.toContain('icons.brapi.dev')
  })

  it('renders an empty-state message cleanly when snapshot has no sectors', () => {
    const svg = renderHeatmapSvg({ ...sampleSnapshot, sectors: [] }, { period: '1d', theme: 'light', width: 640, height: 360 })
    expect(svg).toContain('Sem dados disponíveis')
    expect(svg).not.toContain('@media (prefers-color-scheme: dark)')
  })
})

describe('parseEmbedParams & GET /api/embed/heatmap.svg', () => {
  const openApps: NestFastifyApplication[] = []

  afterEach(async () => {
    while (openApps.length > 0) {
      await openApps.pop()?.close()
    }
  })

  it('applies defaults and rejects invalid query params', () => {
    expect(parseEmbedParams({})).toEqual({
      universe: 'b3',
      period: '1d',
      theme: 'dark',
      width: 960,
      height: 540,
    })

    expect(() => parseEmbedParams({ universe: 'invalid-universe' })).toThrow('fonte inválida')
    expect(() => parseEmbedParams({ period: '5y' })).toThrow('período inválido')
    expect(() => parseEmbedParams({ theme: 'neon' })).toThrow('tema inválido')
    expect(() => parseEmbedParams({ width: '3000' })).toThrow('width inválido')
    expect(() => parseEmbedParams({ height: '100' })).toThrow('height inválido')
  })

  it('negotiates PNG for Discord/social crawlers and SVG for browsers/GitHub Camo', () => {
    expect(resolveEmbedFormat(undefined, { userAgent: 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)' })).toBe('png')
    expect(resolveEmbedFormat(undefined, { userAgent: 'github-camo (abc123)' })).toBe('svg')
    expect(resolveEmbedFormat(undefined, { accept: 'image/png,image/webp,*/*' })).toBe('png')
    expect(resolveEmbedFormat(undefined, { accept: 'image/svg+xml,image/png,*/*' })).toBe('svg')
    expect(resolveEmbedFormat('png', { userAgent: 'github-camo' })).toBe('png')
    expect(resolveEmbedFormat('svg', { userAgent: 'Discordbot/2.0' })).toBe('svg')
    expect(resolveEmbedFormat('png', {}, 'svg')).toBe('svg')
    expect(() => resolveEmbedFormat('webp')).toThrow('formato inválido')
  })

  it('injects dynamic OpenGraph and Twitter Card meta tags pointing to the PNG embed', () => {
    const origin = resolveRequestOrigin({ 'x-forwarded-proto': 'https', host: 'market-map.furlanetto.me' })
    expect(origin).toBe('https://market-map.furlanetto.me')

    const html = injectOpenGraphMeta(
      '<!doctype html><html><head><title>MarketMap</title></head><body></body></html>',
      '/?universe=sp500&period=30d',
      origin,
    )

    expect(html).toContain('<title>MarketMap · S&amp;P 500 (30D)</title>')
    expect(html).toContain('property="og:image" content="https://market-map.furlanetto.me/api/embed/heatmap.png?universe=sp500&amp;period=30d&amp;width=1200&amp;height=630"')
    expect(html).toContain('name="twitter:card" content="summary_large_image"')
    expect(html).toContain('name="theme-color" content="#30cc5a"')
  })

  it('serves unified /api/embed/heatmap (SVG and PNG) plus .svg and .png aliases with proper headers', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({
          NODE_ENV: 'test',
          DATABASE_URL: '',
          CLICKHOUSE_URL: '',
          QUOTES_FAKE: 'true',
          API_DOCS: 'false',
        }),
      ],
    }).compile()

    const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false })
    await app.init()
    await app.getHttpAdapter().getInstance().ready()
    openApps.push(app)

    const svgRes = await app.inject({
      method: 'GET',
      url: '/api/embed/heatmap.svg?universe=ibov&period=1d&theme=auto&width=900&height=500',
    })

    expect(svgRes.statusCode).toBe(200)
    expect(svgRes.headers['content-type']).toContain('image/svg+xml')
    expect(svgRes.headers['cache-control']).toMatch(/^public, max-age=(60|120), s-maxage=(60|120)$/)
    expect(svgRes.headers['x-content-type-options']).toBe('nosniff')
    expect(svgRes.body).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="500"')
    expect(svgRes.body).toContain('Ibovespa')
    expect(svgRes.body).toContain('PETR4')

    const discordRes = await app.inject({
      method: 'GET',
      url: '/api/embed/heatmap?universe=ibov&period=1d&theme=auto&width=600&height=340',
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)' },
    })

    expect(discordRes.statusCode).toBe(200)
    expect(discordRes.headers['content-type']).toBe('image/png')
    expect(discordRes.headers['vary']).toBe('Accept, User-Agent')
    // Valid PNG magic header: 89 50 4E 47 0D 0A 1A 0A
    expect(discordRes.rawPayload.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true)

    const pngAlias = await app.inject({
      method: 'GET',
      url: '/api/embed/heatmap.png?universe=ibov&width=600&height=340',
    })
    expect(pngAlias.statusCode).toBe(200)
    expect(pngAlias.headers['content-type']).toBe('image/png')
    expect(pngAlias.rawPayload.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe(true)

    const unifiedSvg = await app.inject({
      method: 'GET',
      url: '/api/embed/heatmap?universe=ibov&width=600&height=340',
      headers: { 'user-agent': 'github-camo' },
    })
    expect(unifiedSvg.statusCode).toBe(200)
    expect(unifiedSvg.headers['content-type']).toContain('image/svg+xml')
    expect(unifiedSvg.headers['vary']).toBe('Accept, User-Agent')

    const bad = await app.inject({
      method: 'GET',
      url: '/api/embed/heatmap?theme=neon',
    })
    expect(bad.statusCode).toBe(400)
  })
})
