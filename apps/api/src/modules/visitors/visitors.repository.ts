import { Inject, Injectable } from '@nestjs/common'
import { sql } from 'drizzle-orm'
import { visitors } from '@/database/database.schema'
import type { VisitorRow } from '@/database/database.schema'
import { DatabaseService } from '@/database/database.service'
import type { DiscordVisit, VisitorStore, WebVisit } from '@/modules/visitors/visitors.types'

const MAX_USER_AGENT_LENGTH = 512

function trimmedUserAgent(userAgent: string | null): string | null {
  return userAgent ? userAgent.slice(0, MAX_USER_AGENT_LENGTH) : null
}

@Injectable()
export class VisitorsRepository implements VisitorStore {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private async upsert(row: VisitorRow): Promise<void> {
    const db = this.database.db
    if (!db) return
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

  recordWebVisit({ ip, userAgent }: WebVisit): Promise<void> {
    return this.upsert({ kind: 'web', key: ip, ip, userAgent: trimmedUserAgent(userAgent) })
  }

  recordDiscordVisit(visit: DiscordVisit): Promise<void> {
    return this.upsert({
      kind: 'discord',
      key: visit.userId,
      ip: visit.ip,
      userAgent: trimmedUserAgent(visit.userAgent),
      discordUsername: visit.username,
      discordGlobalName: visit.globalName,
      discordGuildNick: visit.guildNick,
      discordGuildId: visit.guildId,
    })
  }
}
