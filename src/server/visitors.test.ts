import { describe, expect, test } from 'bun:test'
import { createApp } from './app'
import { clientIpOf } from './client-ip'
import type { Fetcher } from './http'
import type { DiscordVisit, VisitorLog, WebVisit } from './visitors'

const CREDENTIALS = { clientId: '1234567890123456789', clientSecret: 'shh' }
const GUILD_ID = '123456789012345678'
const DISCORD_USER = { id: '80351110224678912', username: 'nelly', global_name: 'Nelly' }

function recordingLog() {
  const web: WebVisit[] = []
  const discord: DiscordVisit[] = []
  const log: VisitorLog = {
    recordWebVisit: async (visit) => void web.push(visit),
    recordDiscordVisit: async (visit) => void discord.push(visit),
  }
  return { log, web, discord }
}

function fakeDiscord({ memberStatus = 200 }: { memberStatus?: number } = {}): { fetch: Fetcher; tokenRequests: URLSearchParams[] } {
  const tokenRequests: URLSearchParams[] = []
  const fetch: Fetcher = async (url, init) => {
    if (url.endsWith('/oauth2/token')) {
      tokenRequests.push(new URLSearchParams(String(init?.body)))
      return Response.json({ access_token: 'token-123' })
    }
    const authorized = new Headers(init?.headers).get('Authorization') === 'Bearer token-123'
    if (!authorized) return new Response('unauthorized', { status: 401 })
    if (url.endsWith('/users/@me')) return Response.json(DISCORD_USER)
    if (url.endsWith(`/users/@me/guilds/${GUILD_ID}/member`)) {
      return memberStatus === 200 ? Response.json({ nick: 'Nelly 📈' }) : new Response('forbidden', { status: memberStatus })
    }
    return new Response('not found', { status: 404 })
  }
  return { fetch, tokenRequests }
}

const unusedMarkets = { heatmap: async () => Promise.reject(new Error('não usado')), history: async () => Promise.reject(new Error('não usado')) }

function appWith(options: { visitors?: VisitorLog; discordFetch?: Fetcher; trustedProxyHops?: number }) {
  return createApp({
    markets: unusedMarkets,
    visitors: options.visitors ?? null,
    discord: options.discordFetch ? { credentials: CREDENTIALS, fetch: options.discordFetch } : null,
    trustedProxyHops: options.trustedProxyHops ?? 0,
  })
}

function postJson(body: unknown, headers: Record<string, string> = {}): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }
}

describe('clientIpOf', () => {
  test('uses the socket address when no proxy is trusted, ignoring forwarded headers', () => {
    expect(clientIpOf('6.6.6.6', '::ffff:127.0.0.1', 0)).toBe('127.0.0.1')
  })

  test('takes the address appended by the trusted proxies, not the ones a client could forge', () => {
    expect(clientIpOf('6.6.6.6, 203.0.113.7', '10.0.0.2', 1)).toBe('203.0.113.7')
    expect(clientIpOf('203.0.113.7, 198.51.100.4', '10.0.0.2', 2)).toBe('203.0.113.7')
    expect(clientIpOf('2001:DB8::1', '10.0.0.2', 1)).toBe('2001:db8::1')
  })

  test('falls back to the socket when the proxies did not forward an address, and rejects garbage', () => {
    expect(clientIpOf(undefined, '10.0.0.2', 1)).toBe('10.0.0.2')
    expect(clientIpOf('not-an-ip', null, 1)).toBeNull()
  })
})

describe('visit routes', () => {
  test('records a website visit under the client IP', async () => {
    const { log, web } = recordingLog()
    const response = await appWith({ visitors: log, trustedProxyHops: 1 }).request('/api/visits', {
      method: 'POST',
      headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.7', 'user-agent': 'Firefox' },
    })
    expect(response.status).toBe(204)
    expect(web).toEqual([{ ip: '203.0.113.7', userAgent: 'Firefox' }])
  })

  test('skips the visit when the client IP is unknown', async () => {
    const { log, web } = recordingLog()
    const response = await appWith({ visitors: log }).request('/api/visits', { method: 'POST' })
    expect(response.status).toBe(204)
    expect(web).toEqual([])
  })

  test('tells the page whether Discord sign-in is available', async () => {
    expect(await (await appWith({}).request('/api/client-config')).json()).toEqual({ discordClientId: null })
    const configured = appWith({ discordFetch: fakeDiscord().fetch })
    expect(await (await configured.request('/api/client-config')).json()).toEqual({ discordClientId: CREDENTIALS.clientId })
  })
})

describe('Discord sign-in', () => {
  test('is unavailable until the Discord app is configured', async () => {
    expect((await appWith({}).request('/api/discord/token', postJson({ code: 'abc' }))).status).toBe(503)
  })

  test('rejects requests without a code', async () => {
    const app = appWith({ discordFetch: fakeDiscord().fetch })
    expect((await app.request('/api/discord/token', postJson({ guildId: GUILD_ID }))).status).toBe(400)
  })

  test('exchanges the code, records who signed in with their server nickname and returns the token', async () => {
    const { log, discord } = recordingLog()
    const fake = fakeDiscord()
    const response = await appWith({ visitors: log, discordFetch: fake.fetch, trustedProxyHops: 1 }).request(
      '/api/discord/token',
      postJson({ code: 'abc', guildId: GUILD_ID }, { 'x-forwarded-for': '203.0.113.7', 'user-agent': 'Discord' }),
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ accessToken: 'token-123' })
    expect(Object.fromEntries(fake.tokenRequests[0]!)).toEqual({
      client_id: CREDENTIALS.clientId,
      client_secret: CREDENTIALS.clientSecret,
      grant_type: 'authorization_code',
      code: 'abc',
    })
    expect(discord).toEqual([
      { userId: DISCORD_USER.id, username: 'nelly', globalName: 'Nelly', guildId: GUILD_ID, guildNick: 'Nelly 📈', ip: '203.0.113.7', userAgent: 'Discord' },
    ])
  })

  test('still signs in when the server nickname cannot be read', async () => {
    const { log, discord } = recordingLog()
    const response = await appWith({ visitors: log, discordFetch: fakeDiscord({ memberStatus: 403 }).fetch }).request(
      '/api/discord/token',
      postJson({ code: 'abc', guildId: GUILD_ID }),
    )
    expect(response.status).toBe(200)
    expect(discord[0]).toMatchObject({ username: 'nelly', guildNick: null })
  })
})
