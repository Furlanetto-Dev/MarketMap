import { and, asc, eq, ne, sql } from 'drizzle-orm'
import { addDays } from '@/common/time/dates'
import { b3ShareEvents, dailyCloses, historyWindows, shareAdjustments } from '@/database/database.schema'
import type { Database } from '@/database/database.service'
import { reliableHistoryStart, resolveShareAdjustments } from '@/modules/markets/b3/share-adjustments'
import type { InferenceContext, ShareAdjustment } from '@/modules/markets/b3/share-adjustments'

const CONCURRENT_TICKERS = 4
const SAME_MULTIPLIER_TOLERANCE = 1e-9
const RECENT_JUMP_LOOKBACK_DAYS = 21
const PREVIOUS_SESSION_MARGIN_DAYS = 10
const JUMP_RATIO = 1.8
const CRASH_RATIO = 0.55
const MIN_CRASHES_FOR_MARKET_SHOCK = 5

export type ReadjustSummary = { tickers: number; changed: number; adjustments: number }

function sameAdjustments(current: ShareAdjustment[], stored: ShareAdjustment[]): boolean {
  return (
    current.length === stored.length &&
    current.every((adjustment, index) => {
      const other = stored[index]!
      return (
        adjustment.lastDateWith === other.lastDateWith &&
        adjustment.source === other.source &&
        Math.abs(adjustment.sharesMultiplier / other.sharesMultiplier - 1) < SAME_MULTIPLIER_TOLERANCE
      )
    })
  )
}

async function allTickers(db: Database): Promise<string[]> {
  const rows = await db.selectDistinct({ ticker: dailyCloses.ticker }).from(dailyCloses)
  return rows.map((row) => row.ticker)
}

async function marketShockDates(db: Database): Promise<Set<string>> {
  const rows = await db.execute<{ date: string }>(sql`
    select date::text as date from (
      select date, close / lag(close) over (partition by ticker order by date) as ratio from ${dailyCloses}
    ) moves
    where ratio < ${CRASH_RATIO}
    group by date
    having count(*) >= ${MIN_CRASHES_FOR_MARKET_SHOCK}
  `)
  return new Set(rows.map((row) => row.date))
}

async function saveHistoryWindow(db: Database, ticker: string, reliableFrom: string | null): Promise<void> {
  if (reliableFrom === null) {
    await db.delete(historyWindows).where(eq(historyWindows.ticker, ticker))
    return
  }
  await db.insert(historyWindows).values({ ticker, reliableFrom }).onConflictDoUpdate({ target: historyWindows.ticker, set: { reliableFrom } })
}

async function readjustTicker(
  db: Database,
  ticker: string,
  force: boolean,
  context: InferenceContext,
): Promise<{ changed: boolean; adjustments: number }> {
  const [closes, events, stored] = await Promise.all([
    db
      .select({ date: dailyCloses.date, close: dailyCloses.close, financialVolume: dailyCloses.financialVolume })
      .from(dailyCloses)
      .where(eq(dailyCloses.ticker, ticker))
      .orderBy(asc(dailyCloses.date)),
    db
      .select({ lastDateWith: b3ShareEvents.lastDateWith, sharesMultiplier: b3ShareEvents.sharesMultiplier })
      .from(b3ShareEvents)
      .where(eq(b3ShareEvents.ticker, ticker)),
    db
      .select({ lastDateWith: shareAdjustments.lastDateWith, sharesMultiplier: shareAdjustments.sharesMultiplier, source: shareAdjustments.source })
      .from(shareAdjustments)
      .where(eq(shareAdjustments.ticker, ticker))
      .orderBy(asc(shareAdjustments.lastDateWith)),
  ])
  const adjustments = resolveShareAdjustments(closes, events, context)
  await saveHistoryWindow(db, ticker, reliableHistoryStart(closes, adjustments, context))
  if (!force && sameAdjustments(adjustments, stored)) return { changed: false, adjustments: adjustments.length }
  await db.transaction(async (tx) => {
    await tx.delete(shareAdjustments).where(eq(shareAdjustments.ticker, ticker))
    if (adjustments.length > 0) await tx.insert(shareAdjustments).values(adjustments.map((adjustment) => ({ ticker, ...adjustment })))
    if (adjustments.length === 0) {
      await tx
        .update(dailyCloses)
        .set({ adjustedClose: dailyCloses.close })
        .where(and(eq(dailyCloses.ticker, ticker), ne(dailyCloses.adjustedClose, dailyCloses.close)))
    } else {
      await tx
        .update(dailyCloses)
        .set({
          adjustedClose: sql`${dailyCloses.close} / coalesce((
            select exp(sum(ln(${shareAdjustments.sharesMultiplier})))
            from ${shareAdjustments}
            where ${shareAdjustments.ticker} = ${dailyCloses.ticker} and ${shareAdjustments.lastDateWith} >= ${dailyCloses.date}
          ), 1)`,
        })
        .where(eq(dailyCloses.ticker, ticker))
    }
  })
  return { changed: true, adjustments: adjustments.length }
}

export async function readjustShareHistory(
  db: Database,
  { tickers, force = false }: { tickers?: string[]; force?: boolean } = {},
): Promise<ReadjustSummary> {
  const targets = tickers ?? (await allTickers(db))
  const context = { marketShockDates: await marketShockDates(db) }
  const summary: ReadjustSummary = { tickers: targets.length, changed: 0, adjustments: 0 }
  for (let start = 0; start < targets.length; start += CONCURRENT_TICKERS) {
    const results = await Promise.all(targets.slice(start, start + CONCURRENT_TICKERS).map((ticker) => readjustTicker(db, ticker, force, context)))
    for (const result of results) {
      if (result.changed) summary.changed++
      summary.adjustments += result.adjustments
    }
  }
  return summary
}

export async function tickersWithRecentJumps(db: Database, today: string): Promise<string[]> {
  const lookbackStart = addDays(today, -RECENT_JUMP_LOOKBACK_DAYS)
  const rows = await db.execute<{ ticker: string }>(sql`
    select distinct ticker from (
      select ticker, date, close / lag(close) over (partition by ticker order by date) as ratio
      from ${dailyCloses}
      where date >= ${addDays(lookbackStart, -PREVIOUS_SESSION_MARGIN_DAYS)}
    ) recent
    where date >= ${lookbackStart} and (ratio > ${JUMP_RATIO} or ratio < ${1 / JUMP_RATIO})
  `)
  return rows.map((row) => row.ticker)
}
