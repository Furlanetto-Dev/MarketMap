import { EVENTS_PATH } from '@hypeinvest/contracts'
import type { FastifyInstance } from 'fastify'
import { refererOf, requestIpOf, sessionIdOf, surfaceOf, userAgentOf } from '@/common/http/request-context'
import type { EnvService } from '@/config/env.service'
import type { AnalyticsService } from '@/modules/analytics/analytics.service'

const MAX_LOGGED_QUERY_LENGTH = 500
const DURATION_DECIMALS = 100

export function registerHttpAnalyticsHook(fastify: FastifyInstance, analytics: AnalyticsService, env: EnvService): void {
  fastify.addHook('onResponse', async (request, reply) => {
    const rawUrl = request.raw.url ?? request.url
    const parsedUrl = new URL(rawUrl, 'http://localhost')
    if (parsedUrl.pathname === EVENTS_PATH) return

    const contentLengthHeader = reply.getHeader('content-length')
    const responseBytes = Number(contentLengthHeader) || 0
    const durationMs = Math.round(reply.elapsedTime * DURATION_DECIMALS) / DURATION_DECIMALS

    analytics.recordRequest({
      received_at: new Date().toISOString(),
      method: request.method,
      path: parsedUrl.pathname,
      query: parsedUrl.search.slice(1, MAX_LOGGED_QUERY_LENGTH + 1),
      status: reply.statusCode,
      duration_ms: durationMs,
      response_bytes: responseBytes,
      ip: requestIpOf(request, env.trustedProxyHops) ?? '',
      user_agent: userAgentOf(request) ?? '',
      referer: refererOf(request),
      session_id: sessionIdOf(request),
      surface: surfaceOf(request),
    })
  })
}
