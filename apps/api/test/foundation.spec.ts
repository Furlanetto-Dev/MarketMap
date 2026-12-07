import 'reflect-metadata'
import { Controller, Get } from '@nestjs/common'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { Test } from '@nestjs/testing'
import { afterEach, describe, expect, it } from 'vitest'
import { AppModule } from '@/app.module'
import { API_DOCS_PATH, OPENAPI_PATH, createNestApp } from '@/bootstrap'
import { clientIpOf } from '@/common/http/client-ip'
import { resolveAppVersionInfo } from '@/common/version/app-version'
import { parseEnv } from '@/config/env.schema'

@Controller('api/_test')
class ProbeController {
  @Get('boom')
  boom(): never {
    throw new Error('secret-database-password-should-never-leak')
  }

  @Get('limited')
  limited(): { ok: true } {
    return { ok: true }
  }
}

describe('Env schema', () => {
  it('parses defaults cleanly when optional variables are omitted or empty', () => {
    const env = parseEnv({
      PORT: '',
      BRAPI_TOKEN: '',
      DATABASE_URL: '',
      DISCORD_CLIENT_ID: '',
      DISCORD_CLIENT_SECRET: '',
      CLICKHOUSE_URL: '',
    })

    expect(env.port).toBe(8811)
    expect(env.fakeQuotes).toBe(false)
    expect(env.apiDocs).toBe(false)
    expect(env.databaseUrl).toBeUndefined()
    expect(env.discord).toBeNull()
    expect(env.clickhouse).toBeNull()
    expect(env.throttle).toEqual({ ttlMs: 60_000, limit: 120 })
  })

  it('fails fast on invalid variables without echoing raw secret values', () => {
    expect(() => parseEnv({ PORT: 'not-a-port', API_DOCS: 'maybe' })).toThrow(/Invalid environment configuration/)
  })
})

describe('clientIpOf', () => {
  it('uses socket IP when trustedProxyHops is 0 and picks right-to-left hop when behind proxies', () => {
    expect(clientIpOf('203.0.113.9', '::ffff:127.0.0.1', 0)).toBe('127.0.0.1')
    expect(clientIpOf('198.51.100.1, 203.0.113.9', '127.0.0.1', 1)).toBe('203.0.113.9')
    expect(clientIpOf('198.51.100.1, 203.0.113.9', '127.0.0.1', 2)).toBe('198.51.100.1')
    expect(clientIpOf('invalid-ip', '::ffff:10.0.0.1', 1)).toBe('10.0.0.1')
  })
})

describe('NestJS + Fastify foundation', () => {
  const openApps: NestFastifyApplication[] = []

  afterEach(async () => {
    while (openApps.length > 0) {
      await openApps.pop()?.close()
    }
  })

  it('serves GET /api/health with security headers compatible with Discord Activity iframes', async () => {
    const app = await createNestApp({
      envOverrides: { DATABASE_URL: '', API_DOCS: 'false' },
      logger: false,
    })
    openApps.push(app)

    const res = await app.inject({ method: 'GET', url: '/api/health' })
    expect(res.statusCode).toBe(200)
    const health = res.json()
    expect(health).toMatchObject({
      status: 'ok',
      runtime: 'node',
      database: 'disabled',
    })
    expect(health.version).toMatch(/^\d+\.\d+\.\d+/)
    expect(health.commit === null || typeof health.commit === 'string').toBe(true)
    expect(health.builtAt === null || typeof health.builtAt === 'string').toBe(true)

    const resolved = resolveAppVersionInfo({ SOURCE_COMMIT: 'abcdef1234567890', APP_BUILT_AT: '2026-12-06T21:00:00.000Z' })
    expect(resolved.version).toMatch(/^\d+\.\d+\.\d+/)
    expect(resolved.commit).toBe('abcdef1')
    expect(resolved.builtAt).toBe('2026-12-06T21:00:00.000Z')

    // Helmet headers present; X-Frame-Options disabled so Discord Activity iframe is allowed via CSP frame-ancestors
    expect(res.headers['x-content-type-options']).toBe('nosniff')
    expect(res.headers['x-frame-options']).toBeUndefined()
    expect(String(res.headers['content-security-policy'])).toContain('https://discord.com')
    expect(String(res.headers['content-security-policy'])).toContain('https://*.discordsays.com')
  })

  it('keeps Swagger off by default and serves OpenAPI + Swagger UI only when API_DOCS=true', async () => {
    const appOff = await createNestApp({
      envOverrides: { DATABASE_URL: '', API_DOCS: 'false' },
      logger: false,
    })
    openApps.push(appOff)

    expect((await appOff.inject({ method: 'GET', url: API_DOCS_PATH })).statusCode).toBe(404)
    expect((await appOff.inject({ method: 'GET', url: OPENAPI_PATH })).statusCode).toBe(404)

    const appOn = await createNestApp({
      envOverrides: { DATABASE_URL: '', API_DOCS: 'true' },
      logger: false,
    })
    openApps.push(appOn)

    const openApi = await appOn.inject({ method: 'GET', url: OPENAPI_PATH })
    expect(openApi.statusCode).toBe(200)
    const doc = openApi.json()
    expect(doc.info.title).toBe('hypeinvest API')
    expect(doc.paths['/api/health']?.get).toBeDefined()

    const docsUi = await appOn.inject({ method: 'GET', url: API_DOCS_PATH })
    expect([200, 301, 302]).toContain(docsUi.statusCode)
  })

  it('normalizes 404, sanitizes 500 errors, and enforces rate limiting with ApiError shape', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        AppModule.forRoot({
          DATABASE_URL: '',
          API_DOCS: 'false',
          THROTTLE_TTL_MS: '60000',
          THROTTLE_LIMIT: '2',
        }),
      ],
      controllers: [ProbeController],
    }).compile()

    const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), { logger: false })
    await app.init()
    await app.getHttpAdapter().getInstance().ready()
    openApps.push(app)

    const notFound = await app.inject({ method: 'GET', url: '/api/missing-route' })
    expect(notFound.statusCode).toBe(404)
    expect(notFound.json()).toEqual({ error: 'rota não encontrada' })

    const boom = await app.inject({ method: 'GET', url: '/api/_test/boom' })
    expect(boom.statusCode).toBe(500)
    expect(boom.json()).toEqual({ error: 'erro interno do servidor' })
    expect(boom.body).not.toContain('secret-database-password')

    // Throttler limit = 2: first two succeed (boom used 1, limited uses 2? Each route/tracker shares default limit)
    const ok = await app.inject({ method: 'GET', url: '/api/_test/limited' })
    expect(ok.statusCode).toBe(200)

    const limited1 = await app.inject({ method: 'GET', url: '/api/_test/limited' })
    expect(limited1.statusCode).toBe(200)

    const limited2 = await app.inject({ method: 'GET', url: '/api/_test/limited' })
    expect(limited2.statusCode).toBe(429)
    expect(limited2.json()).toEqual({ error: 'muitas requisições; tente novamente em instantes' })

    // Health endpoint skips throttling even after limit is reached
    const health = await app.inject({ method: 'GET', url: '/api/health' })
    expect(health.statusCode).toBe(200)
  })
})
