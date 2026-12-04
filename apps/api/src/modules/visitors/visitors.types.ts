export type WebVisit = {
  ip: string
  userAgent: string | null
}

export type DiscordVisit = {
  userId: string
  username: string
  globalName: string | null
  guildId: string | null
  guildNick: string | null
  ip: string | null
  userAgent: string | null
}

export type VisitorStore = {
  recordWebVisit(visit: WebVisit): Promise<void>
  recordDiscordVisit(visit: DiscordVisit): Promise<void>
}

export const VISITOR_STORE = Symbol('VISITOR_STORE')
