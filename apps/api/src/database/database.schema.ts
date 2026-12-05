import { date, inet, integer, numeric, pgTable, primaryKey, text, timestamp } from 'drizzle-orm/pg-core'

export const CLOSE_SOURCES = ['seed', 'brapi', 'cotahist'] as const
export type CloseSource = (typeof CLOSE_SOURCES)[number]
export const SHARE_EVENT_KINDS = ['split', 'reverse-split', 'bonus'] as const
export const ADJUSTMENT_SOURCES = ['b3', 'inferred'] as const
export const VISITOR_KINDS = ['web', 'discord'] as const

export const dailyCloses = pgTable(
  'daily_closes',
  {
    ticker: text('ticker').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    close: numeric('close', { precision: 18, scale: 6, mode: 'number' }).notNull(),
    adjustedClose: numeric('adjusted_close', { precision: 30, scale: 12, mode: 'number' }).notNull(),
    financialVolume: numeric('financial_volume', { precision: 24, scale: 2, mode: 'number' }),
    source: text('source', { enum: CLOSE_SOURCES }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.ticker, table.date] })],
)

export const b3ShareEvents = pgTable(
  'b3_share_events',
  {
    ticker: text('ticker').notNull(),
    lastDateWith: date('last_date_with', { mode: 'string' }).notNull(),
    kind: text('kind', { enum: SHARE_EVENT_KINDS }).notNull(),
    sharesMultiplier: numeric('shares_multiplier', { precision: 30, scale: 12, mode: 'number' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.ticker, table.lastDateWith, table.kind] })],
)

export const shareAdjustments = pgTable(
  'share_adjustments',
  {
    ticker: text('ticker').notNull(),
    lastDateWith: date('last_date_with', { mode: 'string' }).notNull(),
    sharesMultiplier: numeric('shares_multiplier', { precision: 30, scale: 12, mode: 'number' }).notNull(),
    source: text('source', { enum: ADJUSTMENT_SOURCES }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.ticker, table.lastDateWith] })],
)

export const historyWindows = pgTable('history_windows', {
  ticker: text('ticker').primaryKey(),
  reliableFrom: date('reliable_from', { mode: 'string' }).notNull(),
})

export const usDailyCloses = pgTable(
  'us_daily_closes',
  {
    ticker: text('ticker').notNull(),
    date: date('date', { mode: 'string' }).notNull(),
    close: numeric('close', { precision: 18, scale: 6, mode: 'number' }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.ticker, table.date] })],
)

export const usHistorySyncs = pgTable('us_history_syncs', {
  ticker: text('ticker').primaryKey(),
  syncedOn: date('synced_on', { mode: 'string' }).notNull(),
  syncedAt: timestamp('synced_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
})

export const visitors = pgTable(
  'visitors',
  {
    kind: text('kind', { enum: VISITOR_KINDS }).notNull(),
    key: text('key').notNull(),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    discordUsername: text('discord_username'),
    discordGlobalName: text('discord_global_name'),
    discordGuildNick: text('discord_guild_nick'),
    discordGuildId: text('discord_guild_id'),
    visits: integer('visits').notNull().default(1),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.kind, table.key] })],
)

export const seedState = pgTable('seed_state', {
  name: text('name').primaryKey(),
  completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
})

export const databaseSchema = {
  dailyCloses,
  b3ShareEvents,
  shareAdjustments,
  historyWindows,
  usDailyCloses,
  usHistorySyncs,
  visitors,
  seedState,
}

export type VisitorRow = typeof visitors.$inferInsert
export type DailyCloseRow = typeof dailyCloses.$inferInsert
export type B3ShareEventRow = typeof b3ShareEvents.$inferInsert
