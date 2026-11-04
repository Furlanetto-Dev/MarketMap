import type { HeatmapSnapshot } from '../shared/heatmap'
import { brazilMarketDateOf } from './dates'
import { buildHeatmap, heatmapTickers } from './heatmap'
import { messageOf } from './http'
import type { IndexMember, MarketSource, Quote } from './market'
import { isWithinTradingWindow } from './market-hours'
import { rangeBasesFor } from './price-history'
import type { PriceHistory, RangeBases } from './price-history'

const SNAPSHOT_TTL_IN_SESSION_MS = 50_000
const SNAPSHOT_TTL_OFF_SESSION_MS = 30 * 60_000
const RETRY_AFTER_FAILURE_MS = 30_000
const INDEX_MEMBERS_TTL_MS = 6 * 60 * 60_000
const PERIOD_BASES_TTL_MS = 15 * 60_000

type Timed<T> = { value: T; at: number }

export type HeatmapService = {
  snapshot(): Promise<HeatmapSnapshot>
}

export type HeatmapServiceOptions = {
  source: MarketSource
  history?: PriceHistory | null
  now?: () => Date
  isTradingWindow?: (instant: Date) => boolean
}

function isYoungerThan(entry: Timed<unknown>, maxAgeMs: number, nowMs: number): boolean {
  return nowMs - entry.at < maxAgeMs
}

function createPeriodBasesCache(history: PriceHistory) {
  let day: string | null = null
  let computedAt = 0
  let byTicker = new Map<string, RangeBases>()
  return async function basesOn(instant: Date, tickers: string[]): Promise<Map<string, RangeBases>> {
    const today = brazilMarketDateOf(instant)
    if (day !== today || instant.getTime() - computedAt >= PERIOD_BASES_TTL_MS) {
      day = today
      computedAt = instant.getTime()
      byTicker = new Map()
    }
    const missing = tickers.filter((ticker) => !byTicker.has(ticker))
    if (missing.length > 0) {
      for (const [ticker, bases] of await rangeBasesFor(history, missing, today)) byTicker.set(ticker, bases)
    }
    return byTicker
  }
}

export function createHeatmapService({
  source,
  history = null,
  now = () => new Date(),
  isTradingWindow = isWithinTradingWindow,
}: HeatmapServiceOptions): HeatmapService {
  let members: Timed<IndexMember[]> | null = null
  let latest: Timed<HeatmapSnapshot> | null = null
  let lastFailureAt: number | null = null
  let inFlight: Promise<HeatmapSnapshot> | null = null
  const basesOn = history ? createPeriodBasesCache(history) : null

  async function periodBases(instant: Date, indexMembers: IndexMember[], quotes: Map<string, Quote>): Promise<Map<string, RangeBases> | null> {
    if (!basesOn) return null
    try {
      return await basesOn(instant, heatmapTickers(indexMembers, quotes))
    } catch (error) {
      console.error(`Histórico indisponível nesta atualização: ${messageOf(error)}`)
      return null
    }
  }

  async function currentMembers(instant: Date): Promise<IndexMember[]> {
    if (members && isYoungerThan(members, INDEX_MEMBERS_TTL_MS, instant.getTime())) return members.value
    try {
      members = { value: await source.fetchIndexMembers(), at: instant.getTime() }
      return members.value
    } catch (error) {
      if (!members) throw error
      console.error(`Carteira do Ibovespa não atualizou, segue a anterior: ${messageOf(error)}`)
      return members.value
    }
  }

  async function refresh(instant: Date): Promise<HeatmapSnapshot> {
    const [indexMembers, quotes] = await Promise.all([currentMembers(instant), source.fetchQuotes()])
    const bases = await periodBases(instant, indexMembers, quotes)
    const snapshot = buildHeatmap({
      members: indexMembers,
      quotes,
      basesOf: (ticker) => bases?.get(ticker) ?? {},
      source: source.id,
      historyAvailable: bases !== null,
      fetchedAt: instant,
    })
    if (snapshot.universes.ibov.length === 0) throw new Error('nenhuma ação do Ibovespa veio com cotação')
    latest = { value: snapshot, at: instant.getTime() }
    return snapshot
  }

  function refreshOnce(instant: Date): Promise<HeatmapSnapshot> {
    inFlight ??= refresh(instant).finally(() => {
      inFlight = null
    })
    return inFlight
  }

  function snapshotTtl(instant: Date): number {
    return isTradingWindow(instant) ? SNAPSHOT_TTL_IN_SESSION_MS : SNAPSHOT_TTL_OFF_SESSION_MS
  }

  function failedRecently(nowMs: number): boolean {
    return lastFailureAt !== null && nowMs - lastFailureAt < RETRY_AFTER_FAILURE_MS
  }

  return {
    async snapshot() {
      const instant = now()
      const nowMs = instant.getTime()
      if (latest && isYoungerThan(latest, snapshotTtl(instant), nowMs)) return latest.value
      if (latest && failedRecently(nowMs)) return latest.value
      try {
        return await refreshOnce(instant)
      } catch (error) {
        lastFailureAt = nowMs
        if (!latest) throw error
        console.error(`Cotações não atualizaram, seguem as de ${latest.value.fetchedAt}: ${messageOf(error)}`)
        return latest.value
      }
    },
  }
}
