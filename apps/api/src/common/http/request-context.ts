import { SESSION_HEADER, SURFACE_HEADER, isSurface } from '@hypeinvest/contracts'
import type { FastifyRequest } from 'fastify'
import { clientIpOf } from '@/common/http/client-ip'

const SESSION_ID = /^[0-9a-f-]{36}$/i

function singleHeader(value: string | string[] | undefined): string | undefined {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.join(', ')
  return undefined
}

export function requestIpOf(request: FastifyRequest, trustedProxyHops: number): string | null {
  const forwarded = singleHeader(request.headers['x-forwarded-for'])
  const socketIp = request.raw.socket?.remoteAddress ?? request.ip ?? null
  return clientIpOf(forwarded, socketIp, trustedProxyHops)
}

export function userAgentOf(request: FastifyRequest): string | null {
  return singleHeader(request.headers['user-agent']) ?? null
}

export function refererOf(request: FastifyRequest): string {
  return singleHeader(request.headers.referer) ?? ''
}

export function sessionIdOf(request: FastifyRequest): string {
  const header = singleHeader(request.headers[SESSION_HEADER]) ?? ''
  return SESSION_ID.test(header) ? header.toLowerCase() : ''
}

export function surfaceOf(request: FastifyRequest): string {
  const header = singleHeader(request.headers[SURFACE_HEADER])
  return isSurface(header) ? header : ''
}
