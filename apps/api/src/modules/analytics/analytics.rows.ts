import type { Universe } from '@hypeinvest/contracts'

export type EventRow = {
  received_at: string
  occurred_at: string
  event: string
  session_id: string
  surface: string
  ip: string
  user_agent: string
  app_build: string
  universe: string
  period: string
  zoom: number
  discord_user_id: string
  discord_guild_id: string
  discord_channel_id: string
  discord_instance_id: string
  properties: Record<string, string>
}

export type HttpRequestRow = {
  received_at: string
  method: string
  path: string
  query: string
  status: number
  duration_ms: number
  response_bytes: number
  ip: string
  user_agent: string
  referer: string
  session_id: string
  surface: string
}

export type UpstreamReport = {
  provider: string
  universe: Universe
  ticker: string | null
  ms: number
  rows: number
  error: string | null
}

export const NO_SESSION_ID = '00000000-0000-0000-0000-000000000000'

export function emptyEventRow(event: string, receivedAt: Date): EventRow {
  return {
    received_at: receivedAt.toISOString(),
    occurred_at: receivedAt.toISOString(),
    event,
    session_id: NO_SESSION_ID,
    surface: '',
    ip: '',
    user_agent: '',
    app_build: '',
    universe: '',
    period: '',
    zoom: 1,
    discord_user_id: '',
    discord_guild_id: '',
    discord_channel_id: '',
    discord_instance_id: '',
    properties: {},
  }
}

export function upstreamEventRow({ provider, universe, ticker, ms, rows, error }: UpstreamReport, receivedAt: Date): EventRow {
  return {
    ...emptyEventRow('upstream_fetched', receivedAt),
    universe,
    properties: {
      provider,
      ticker: ticker ?? '',
      ms: String(ms),
      rows: String(rows),
      ok: String(error === null),
      error: error ?? '',
    },
  }
}
