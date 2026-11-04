import { sql } from 'drizzle-orm'
import type { VisitorLog } from '../visitors'
import type { Database } from './client'
import { visitors } from './schema'
import type { VisitorRow } from './schema'

const MAX_USER_AGENT_LENGTH = 512

function trimmedUserAgent(userAgent: string | null): string | null {
  return userAgent ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null
}

export function createPostgresVisitorLog(db: Database): VisitorLog {
  async function upsert(row: VisitorRow): Promise<void> {
    await db
      .insert(visitors)
      .values(row)
      .onConflictDoUpdate({
        target: [visitors.kind, visitors.key],
        set: {
          visits: sql`${visitors.visits} + 1`,
          lastSeenAt: sql`now()`,
          ip: sql`excluded.ip`,
          userAgent: sql`excluded.user_agent`,
          discordUsername: sql`excluded.discord_username`,
          discordGlobalName: sql`excluded.discord_global_name`,
          discordGuildNick: sql`coalesce(excluded.discord_guild_nick, ${visitors.discordGuildNick})`,
          discordGuildId: sql`coalesce(excluded.discord_guild_id, ${visitors.discordGuildId})`,
        },
      })
  }

  return {
    recordWebVisit: ({ ip, userAgent }) => upsert({ kind: 'web', key: ip, ip, userAgent: trimmedUserAgent(userAgent) }),
    recordDiscordVisit: (visit) =>
      upsert({
        kind: 'discord',
        key: visit.userId,
        ip: visit.ip,
        userAgent: trimmedUserAgent(visit.userAgent),
        discordUsername: visit.username,
        discordGlobalName: visit.globalName,
        discordGuildNick: visit.guildNick,
        discordGuildId: visit.guildId,
      }),
  }
}
