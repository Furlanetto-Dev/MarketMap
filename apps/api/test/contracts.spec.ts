import 'reflect-metadata'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EVENTS_PATH } from '@hypeinvest/contracts'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { afterEach, describe, expect, it } from 'vitest'
import { OPENAPI_PATH, createNestApp } from '../src/bootstrap'

const EXPECTED_API_PATHS: Array<[string, 'get' | 'post']> = [
  ['/api/health', 'get'],
  ['/api/heatmap', 'get'],
  ['/api/history/{ticker}', 'get'],
  ['/api/client-config', 'get'],
  ['/api/visits', 'post'],
  [EVENTS_PATH, 'post'],
  ['/api/discord/token', 'post'],
]

describe('NestJS API full contract parity', () => {
  const openApps: NestFastifyApplication[] = []
  const tempDirs: string[] = []

  afterEach(async () => {
    while (openApps.length > 0) {
      await openApps.pop()?.close()
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  it('documents every migrated API route in OpenAPI when API_DOCS=true', async () => {
    const app = await createNestApp({
      envOverrides: { NODE_ENV: 'test', DATABASE_URL: '', CLICKHOUSE_URL: '', QUOTES_FAKE: 'true', API_DOCS: 'true' },
      logger: false,
    })
    openApps.push(app)

    const res = await app.inject({ method: 'GET', url: OPENAPI_PATH })
    expect(res.statusCode).toBe(200)
    const document = res.json()

    for (const [path, method] of EXPECTED_API_PATHS) {
      expect(document.paths[path]?.[method], `Missing OpenAPI entry for ${method.toUpperCase()} ${path}`).toBeDefined()
    }
  })

  it('serves all core endpoints and falls back to SPA index.html for non-API routes while returning 404 JSON for /api/*', async () => {
    const webDir = mkdtempSync(join(tmpdir(), 'hypeinvest-spa-'))
    tempDirs.push(webDir)
    writeFileSync(join(webDir, 'index.html'), '<!doctype html><html><body><div id="root">hypeinvest-spa</div></body></html>')
    writeFileSync(join(webDir, 'robots.txt'), 'User-agent: *\nAllow: /\n')

    const app = await createNestApp({
      envOverrides: {
        NODE_ENV: 'test',
        DATABASE_URL: '',
        CLICKHOUSE_URL: '',
        QUOTES_FAKE: 'true',
        API_DOCS: 'false',
        WEB_DIST_DIR: webDir,
      },
      logger: false,
    })
    openApps.push(app)

    const health = await app.inject({ method: 'GET', url: '/api/health' })
    expect(health.statusCode).toBe(200)

    const heatmap = await app.inject({ method: 'GET', url: '/api/heatmap?universe=ibov' })
    expect(heatmap.statusCode).toBe(200)
    expect(heatmap.json().universe).toBe('ibov')
    expect(heatmap.json().sectors.length).toBeGreaterThan(0)

    const config = await app.inject({ method: 'GET', url: '/api/client-config' })
    expect(config.statusCode).toBe(200)
    expect(config.json()).toEqual({ discordClientId: null })

    const visit = await app.inject({ method: 'POST', url: '/api/visits' })
    expect(visit.statusCode).toBe(204)

    const unknownApi = await app.inject({ method: 'GET', url: '/api/non-existent' })
    expect(unknownApi.statusCode).toBe(404)
    expect(unknownApi.json()).toEqual({ error: 'rota não encontrada' })

    const staticAsset = await app.inject({ method: 'GET', url: '/robots.txt' })
    expect(staticAsset.statusCode).toBe(200)
    expect(staticAsset.body).toContain('Allow: /')

    const spaRoot = await app.inject({ method: 'GET', url: '/' })
    expect(spaRoot.statusCode).toBe(200)
    expect(spaRoot.headers['content-type']).toContain('text/html')
    expect(spaRoot.body).toContain('hypeinvest-spa')

    const spaDeepLink = await app.inject({ method: 'GET', url: '/b3/PETR4' })
    expect(spaDeepLink.statusCode).toBe(200)
    expect(spaDeepLink.body).toContain('hypeinvest-spa')
  })
})
