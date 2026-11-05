import { describe, expect, test } from 'bun:test'
import type { EventBatch } from '../../shared/analytics'
import { createApp } from '../app'
import type { Fetcher } from '../http'
import type { Analytics } from './analytics'
import { createBatchedWriter } from './batched-writer'
import { createClickHouse } from './clickhouse'
import type { ClickHouse } from './clickhouse'
import { migrateAnalytics } from './migrate'
import type { EventRow, HttpRequestRow } from './rows'

const SESSION = '3f8a2c1e-9b4d-4e6f-8a7b-1c2d3e4f5a6b'
const NOW = new Date('2026-11-03T22:00:00.000Z')

function recordingAnalytics() {
  const requests: HttpRequestRow[] = []
  const events: EventRow[] = []
  const analytics: Analytics = {
    recordRequest: (row) => void requests.push(row),
    recordEvents: (rows) => void events.push(...rows),
    stop: async () => undefined,
  }
  return { analytics, requests, events }
}

const unusedMarkets = { heatmap: async () => Promise.reject(new Error('não usado')), history: async () => Promise.reject(new Error('não usado')) }

function batch(overrides: Partial<EventBatch> = {}): EventBatch {
  return {
    sessionId: SESSION,
    surface: 'discord',
    appBuild: '2026-11-03T21:00',
    discord: { guildId: '1012366599942066226', channelId: '1012366600512487514', instanceId: 'i-123-gc-456' },
    events: [
      { name: 'stock_opened', at: Date.parse('2026-11-03T21:59:58Z'), context: { universe: 'b3', period: '30d', zoom: 2.5 }, properties: { ticker: 'PETR4', method: 'click', pinned: true, extra: null } },
    ],
    ...overrides,
  }
}

function appWith(analytics: Analytics, extra: { discordFetch?: Fetcher } = {}) {
  return createApp({
    markets: unusedMarkets,
    analytics,
    trustedProxyHops: 1,
    now: () => NOW,
    discord: extra.discordFetch ? { credentials: { clientId: '1234567890123456789', clientSecret: 'shh' }, fetch: extra.discordFetch } : null,
  })
}

function postBody(body: string, headers: Record<string, string> = {}): RequestInit {
  return { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.7', 'user-agent': 'Discord', ...headers }, body }
}

describe('POST /api/events', () => {
  test('stores each event with the request origin and the session context', async () => {
    const { analytics, events, requests } = recordingAnalytics()
    const response = await appWith(analytics).request('/api/events', postBody(JSON.stringify(batch())))
    expect(response.status).toBe(204)
    expect(events).toEqual([
      {
        received_at: '2026-11-03T22:00:00.000Z',
        occurred_at: '2026-11-03T21:59:58.000Z',
        event: 'stock_opened',
        session_id: SESSION,
        surface: 'discord',
        ip: '203.0.113.7',
        user_agent: 'Discord',
        app_build: '2026-11-03T21:00',
        universe: 'b3',
        period: '30d',
        zoom: 2.5,
        discord_user_id: '',
        discord_guild_id: '1012366599942066226',
        discord_channel_id: '1012366600512487514',
        discord_instance_id: 'i-123-gc-456',
        properties: { ticker: 'PETR4', method: 'click', pinned: 'true', extra: '' },
      },
    ])
    expect(requests).toEqual([])
  })

  test('rejects events the browser is not allowed to send, like a fake Discord sign-in', async () => {
    const { analytics, events } = recordingAnalytics()
    const forged = batch({ events: [{ name: 'discord_signed_in' as never, at: 1, context: { universe: 'b3', period: '1d', zoom: 1 }, properties: {} }] })
    expect((await appWith(analytics).request('/api/events', postBody(JSON.stringify(forged)))).status).toBe(400)
    expect((await appWith(analytics).request('/api/events', postBody('não é json'))).status).toBe(400)
    expect(events).toEqual([])
  })

  test('refuses oversized batches', async () => {
    const { analytics } = recordingAnalytics()
    const huge = JSON.stringify(batch()) + ' '.repeat(70 * 1024)
    expect((await appWith(analytics).request('/api/events', postBody(huge))).status).toBe(413)
  })
})

describe('request log', () => {
  test('records every request with status, timing, client IP and session', async () => {
    const { analytics, requests } = recordingAnalytics()
    await appWith(analytics).request('/api/client-config?debug=1', {
      headers: { 'x-forwarded-for': '6.6.6.6, 203.0.113.7', 'user-agent': 'Firefox', referer: 'https://discord.com/', 'x-session-id': SESSION, 'x-surface': 'web' },
    })
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({
      received_at: '2026-11-03T22:00:00.000Z',
      method: 'GET',
      path: '/api/client-config',
      query: 'debug=1',
      status: 200,
      ip: '203.0.113.7',
      user_agent: 'Firefox',
      referer: 'https://discord.com/',
      session_id: SESSION,
      surface: 'web',
    })
    expect(requests[0]!.duration_ms).toBeGreaterThanOrEqual(0)
  })

  test('ignores session and surface headers that are not valid', async () => {
    const { analytics, requests } = recordingAnalytics()
    await appWith(analytics).request('/api/client-config', { headers: { 'x-session-id': "'; drop table", 'x-surface': 'admin' } })
    expect(requests[0]).toMatchObject({ session_id: '', surface: '' })
  })
})

describe('Discord sign-in events', () => {
  const user = { id: '391208569317621763', username: 'furlanetto.dev', global_name: 'Jorge' }
  const discordFetch: Fetcher = async (url) => {
    if (url.endsWith('/oauth2/token')) return Response.json({ access_token: 'token-123' })
    if (url.endsWith('/users/@me')) return Response.json(user)
    return Response.json({ nick: 'AI second' })
  }

  test('links the browser session to the Discord user', async () => {
    const { analytics, events } = recordingAnalytics()
    const body = JSON.stringify({ code: 'abc', guildId: '1012366599942066226', sessionId: SESSION })
    expect((await appWith(analytics, { discordFetch }).request('/api/discord/token', postBody(body))).status).toBe(200)
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      event: 'discord_signed_in',
      session_id: SESSION,
      surface: 'discord',
      discord_user_id: user.id,
      discord_guild_id: '1012366599942066226',
      ip: '203.0.113.7',
      properties: { username: 'furlanetto.dev', global_name: 'Jorge', guild_nick: 'AI second' },
    })
  })

  test('records failed sign-ins', async () => {
    const { analytics, events } = recordingAnalytics()
    const failing: Fetcher = async () => new Response('bad code', { status: 400 })
    const body = JSON.stringify({ code: 'abc', sessionId: SESSION })
    expect((await appWith(analytics, { discordFetch: failing }).request('/api/discord/token', postBody(body))).status).toBe(502)
    expect(events[0]).toMatchObject({ event: 'discord_sign_in_failed', session_id: SESSION })
    expect(events[0]!.properties.message).toContain('HTTP 400')
  })
})

describe('ClickHouse client', () => {
  test('inserts rows as JSONEachRow with async inserts in its own database', async () => {
    const calls: Array<{ url: URL; body: string; authorization: string | null }> = []
    const fetcher: Fetcher = async (url, init) => {
      calls.push({ url: new URL(url), body: String(init?.body), authorization: new Headers(init?.headers).get('Authorization') })
      return new Response('')
    }
    const clickhouse = createClickHouse({ url: 'http://ch.local:8123', user: 'hypeinvest', password: 'pw', database: 'hypeinvest' }, fetcher)
    await clickhouse.insert('events', [{ event: 'a' }, { event: 'b' }])
    expect(calls[0]!.url.searchParams.get('database')).toBe('hypeinvest')
    expect(calls[0]!.url.searchParams.get('query')).toBe('INSERT INTO events FORMAT JSONEachRow')
    expect(calls[0]!.url.searchParams.get('async_insert')).toBe('1')
    expect(calls[0]!.body).toBe('{"event":"a"}\n{"event":"b"}')
    expect(calls[0]!.authorization).toBe(`Basic ${btoa('hypeinvest:pw')}`)
  })

  test('reads query results and surfaces server errors', async () => {
    const ok = createClickHouse({ url: 'http://ch.local:8123', user: 'u', password: 'p', database: 'd' }, async () => new Response('{"name":"a"}\n{"name":"b"}\n'))
    expect(await ok.query<{ name: string }>('SELECT name')).toEqual([{ name: 'a' }, { name: 'b' }])
    const broken = createClickHouse({ url: 'http://ch.local:8123', user: 'u', password: 'p', database: 'd' }, async () => new Response('Code: 60. Unknown table', { status: 404 }))
    await expect(broken.command('SELECT 1')).rejects.toThrow('Unknown table')
  })
})

describe('migrateAnalytics', () => {
  test('applies only the migrations that were not applied yet, in order', async () => {
    const commands: string[] = []
    const recorded: string[] = []
    const clickhouse: ClickHouse = {
      command: async (sql) => void commands.push(sql),
      query: async <T>() => [{ name: '0001_events.sql' }] as T[],
      insert: async (_table, rows) => void recorded.push(...rows.map((row) => (row as { name: string }).name)),
    }
    const applied = await migrateAnalytics(clickhouse, [
      { name: '0001_events.sql', sql: 'CREATE TABLE events' },
      { name: '0002_http_requests.sql', sql: 'CREATE TABLE http_requests' },
    ])
    expect(applied).toEqual(['0002_http_requests.sql'])
    expect(commands.slice(1)).toEqual(['CREATE TABLE http_requests'])
    expect(recorded).toEqual(['0002_http_requests.sql'])
  })
})

describe('createBatchedWriter', () => {
  test('writes in batches and drops a failed batch instead of piling it up', async () => {
    const persisted: number[][] = []
    let failing = false
    const writer = createBatchedWriter<number>(
      async (rows) => {
        if (failing) throw new Error('ClickHouse fora do ar')
        persisted.push(rows)
      },
      { label: 'testes', maxRows: 2, flushIntervalMs: 60_000 },
    )
    writer.write(1)
    writer.write(2)
    await writer.flush()
    failing = true
    writer.write(3)
    await writer.flush()
    failing = false
    writer.write(4)
    await writer.stop()
    expect(persisted).toEqual([[1, 2], [4]])
  })
})
