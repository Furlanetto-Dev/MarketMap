import 'reflect-metadata'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import compress from '@fastify/compress'
import helmet from '@fastify/helmet'
import fastifyStatic from '@fastify/static'
import type { LoggerService } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { AppModule } from '@/app.module'
import { injectOpenGraphMeta, resolveRequestOrigin } from '@/common/http/og-metadata'
import { appVersionInfo } from '@/common/version/app-version'
import { EnvService } from '@/config/env.service'
import { AnalyticsService } from '@/modules/analytics/analytics.service'
import { registerHttpAnalyticsHook } from '@/modules/analytics/http-analytics.hook'

export const API_DOCS_PATH = '/api/docs'
export const OPENAPI_PATH = '/api/openapi.json'

const DEFAULT_WEB_DIST_DIR = resolve(__dirname, '../../../dist')

export type CreateNestAppOptions = {
  envOverrides?: Partial<Record<string, string | undefined>>
  logger?: LoggerService | false
}

async function registerWebSpa(app: NestFastifyApplication, distDir: string): Promise<void> {
  const indexPath = join(distDir, 'index.html')
  if (!existsSync(indexPath)) return

  const indexHtml = readFileSync(indexPath, 'utf8')
  const fastify = app.getHttpAdapter().getInstance()

  await fastify.register(fastifyStatic, {
    root: distDir,
    prefix: '/',
    decorateReply: false,
    wildcard: false,
    index: false,
  })

  const sendSpa = (
    request: { raw: { url?: string }; url: string; headers: Record<string, string | string[] | undefined>; protocol?: string },
    reply: { status: (code: number) => { type: (t: string) => { send: (body: string) => unknown } } },
  ) => {
    const rawUrl = request.raw.url ?? request.url
    const origin = resolveRequestOrigin(request.headers, request.protocol === 'http' ? 'http' : 'https')
    const html = injectOpenGraphMeta(indexHtml, rawUrl, origin)
    return reply.status(200).type('text/html; charset=utf-8').send(html)
  }

  fastify.get('/', sendSpa)
  fastify.get('/*', (request, reply) => {
    const rawUrl = request.raw.url ?? request.url
    const pathname = new URL(rawUrl, 'http://localhost').pathname
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return reply.status(404).send({ error: 'rota não encontrada' })
    }
    return sendSpa(request, reply)
  })
}

export async function createNestApp(options: CreateNestAppOptions = {}): Promise<NestFastifyApplication> {
  const trustProxyHops = Number(options.envOverrides?.TRUSTED_PROXY_HOPS ?? process.env.TRUSTED_PROXY_HOPS ?? 0)
  const adapter = new FastifyAdapter({
    trustProxy: Number.isInteger(trustProxyHops) && trustProxyHops > 0 ? (_address: string, hop: number) => hop <= trustProxyHops : false,
  })

  const app = await NestFactory.create<NestFastifyApplication>(AppModule.forRoot(options.envOverrides), adapter, {
    logger: options.logger,
  })

  const env = app.get(EnvService)
  const analytics = app.get(AnalyticsService)
  registerHttpAnalyticsHook(app.getHttpAdapter().getInstance(), analytics, env)

  await app.register(helmet, {
    frameguard: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: env.apiDocs
      ? false
      : {
          directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", 'data:', 'https:'],
            connectSrc: ["'self'", 'https://discord.com', 'https://*.discordsays.com'],
            frameAncestors: ["'self'", 'https://discord.com', 'https://*.discordsays.com'],
          },
        },
  })

  await app.register(compress)

  if (env.corsOrigin) {
    app.enableCors({
      origin: env.corsOrigin.split(',').map((origin) => origin.trim()),
      credentials: false,
    })
  }

  if (env.apiDocs) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('hypeinvest API')
      .setDescription('Mapa de calor das bolsas do Brasil e do mundo.')
      .setVersion(appVersionInfo().version)
      .build()
    const document = SwaggerModule.createDocument(app, swaggerConfig)
    SwaggerModule.setup(API_DOCS_PATH, app, document, {
      jsonDocumentUrl: OPENAPI_PATH,
    })
  }

  const webDistDir = env.webDistDir ? resolve(env.webDistDir) : DEFAULT_WEB_DIST_DIR
  await registerWebSpa(app, webDistDir)

  app.enableShutdownHooks()
  await app.init()
  await app.getHttpAdapter().getInstance().ready()

  return app
}
