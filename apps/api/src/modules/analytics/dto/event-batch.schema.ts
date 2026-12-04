import { CLIENT_EVENTS, SURFACES } from '@hypeinvest/contracts'
import type { EventBatch, EventPropertyValue } from '@hypeinvest/contracts'
import { z } from 'zod'
import { emptyEventRow } from '@/modules/analytics/analytics.rows'
import type { EventRow } from '@/modules/analytics/analytics.rows'

export const MAX_EVENT_BATCH_BYTES = 64 * 1024
const MAX_EVENTS_PER_BATCH = 100
const MAX_PROPERTIES_PER_EVENT = 30
const MAX_PROPERTY_KEY_LENGTH = 60
const MAX_PROPERTY_TEXT_LENGTH = 500
const MAX_CONTEXT_TEXT_LENGTH = 40
const DISCORD_ID = /^\d{5,25}$/

const shortText = z.string().max(MAX_CONTEXT_TEXT_LENGTH)
const discordId = z.string().regex(DISCORD_ID).nullable()

const propertyValue = z.union([z.string().max(MAX_PROPERTY_TEXT_LENGTH), z.number().finite(), z.boolean(), z.null()])

const properties = z
  .record(z.string().min(1).max(MAX_PROPERTY_KEY_LENGTH), propertyValue)
  .refine((values) => Object.keys(values).length <= MAX_PROPERTIES_PER_EVENT, 'propriedades demais')

const clientEvent = z.object({
  name: z.enum(CLIENT_EVENTS),
  at: z.number().int().positive(),
  context: z.object({ universe: shortText, period: shortText, zoom: z.number().finite().positive() }),
  properties,
})

export const eventBatchSchema = z.object({
  sessionId: z.uuid(),
  surface: z.enum(SURFACES),
  appBuild: shortText,
  discord: z.object({ guildId: discordId, channelId: discordId, instanceId: z.string().max(120).nullable() }).nullable(),
  events: z.array(clientEvent).min(1).max(MAX_EVENTS_PER_BATCH),
})

export type RequestOrigin = { receivedAt: Date; ip: string; userAgent: string }

function textOf(value: EventPropertyValue): string {
  return value === null ? '' : String(value)
}

export function stringProperties(values: Record<string, EventPropertyValue>): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, textOf(value)]))
}

export function eventRowsOf(batch: EventBatch, { receivedAt, ip, userAgent }: RequestOrigin): EventRow[] {
  return batch.events.map((event) => ({
    ...emptyEventRow(event.name, receivedAt),
    occurred_at: new Date(event.at).toISOString(),
    session_id: batch.sessionId,
    surface: batch.surface,
    ip,
    user_agent: userAgent,
    app_build: batch.appBuild,
    universe: event.context.universe,
    period: event.context.period,
    zoom: event.context.zoom,
    discord_guild_id: batch.discord?.guildId ?? '',
    discord_channel_id: batch.discord?.channelId ?? '',
    discord_instance_id: batch.discord?.instanceId ?? '',
    properties: stringProperties(event.properties),
  }))
}
