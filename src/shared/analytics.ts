export const SURFACES = ['web', 'discord'] as const

export type Surface = (typeof SURFACES)[number]

export const CLIENT_EVENTS = [
  'session_started',
  'heartbeat',
  'tab_hidden',
  'tab_visible',
  'heatmap_loaded',
  'history_loaded',
  'api_failed',
  'period_changed',
  'universe_changed',
  'source_picker_opened',
  'source_picker_searched',
  'source_picker_closed',
  'sector_zoomed',
  'zoom_changed',
  'minimap_used',
  'help_toggled',
  'shortcut_used',
  'stock_hovered',
  'stock_opened',
  'history_range_changed',
  'stock_panel_closed',
  'search_submitted',
  'discord_sign_in_failed',
] as const

export type ClientEventName = (typeof CLIENT_EVENTS)[number]

export type EventPropertyValue = string | number | boolean | null

export type EventProperties = Record<string, EventPropertyValue>

export type EventContext = { universe: string; period: string; zoom: number }

export type ClientEvent = { name: ClientEventName; at: number; context: EventContext; properties: EventProperties }

export type DiscordLaunch = { guildId: string | null; channelId: string | null; instanceId: string | null }

export type EventBatch = {
  sessionId: string
  surface: Surface
  appBuild: string
  discord: DiscordLaunch | null
  events: ClientEvent[]
}

export const SESSION_HEADER = 'x-session-id'

export const SURFACE_HEADER = 'x-surface'

export const EVENTS_PATH = '/api/events'

export function isSurface(value: string | undefined): value is Surface {
  return (SURFACES as readonly string[]).includes(value ?? '')
}
