import type { DiscordIdentity } from './discord-oauth'

export type WebVisit = { ip: string; userAgent: string | null }

export type DiscordVisit = DiscordIdentity & { ip: string | null; userAgent: string | null }

export type VisitorLog = {
  recordWebVisit(visit: WebVisit): Promise<void>
  recordDiscordVisit(visit: DiscordVisit): Promise<void>
}
