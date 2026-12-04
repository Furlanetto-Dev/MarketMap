import { addDays } from '../../../common/time/dates'

export type RawClose = { date: string; close: number; financialVolume: number | null }

export type ShareEvent = { lastDateWith: string; sharesMultiplier: number }

export type ShareAdjustment = ShareEvent & { source: 'b3' | 'inferred' }

export type InferenceContext = { marketShockDates: ReadonlySet<string> }

const SPLIT_RATIOS = [2, 3, 4, 5, 6, 8, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 10000]
const INFERENCE_TOLERANCE = 0.06
const CONFIRMATION_TOLERANCE = 0.25
const PENNY_STOCK_PRICE = 1
const MINIMUM_TICK = 0.01
const PENNY_STOCK_CONFIRMATION_FACTOR = 2
const IMPLAUSIBLE_RISE = 1.9
const IMPLAUSIBLE_DROP = 0.52
const IMPOSSIBLE_DAILY_MOVE = 10
const UNVERIFIABLE_MULTIPLIER = 1.3
const LEVEL_TOLERANCE = 0.2
const LEVEL_SESSIONS = 5
const KNOWN_EVENT_MARGIN_DAYS = 10
const VOLUME_SPIKE_LIMIT = 4
const VOLUME_BASELINE_SESSIONS = 20
const MIN_VOLUME_BASELINE_SESSIONS = 5
const NEUTRAL_MULTIPLIER_TOLERANCE = 1e-9

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

function isWithin(value: number, reference: number, tolerance: number): boolean {
  return Math.abs(value / reference - 1) <= tolerance
}

function netEventsByDate(events: ShareEvent[]): ShareEvent[] {
  const multiplierByDate = new Map<string, number>()
  for (const event of events) {
    multiplierByDate.set(event.lastDateWith, (multiplierByDate.get(event.lastDateWith) ?? 1) * event.sharesMultiplier)
  }
  return [...multiplierByDate]
    .filter(([, multiplier]) => Math.abs(multiplier - 1) > NEUTRAL_MULTIPLIER_TOLERANCE)
    .map(([lastDateWith, sharesMultiplier]) => ({ lastDateWith, sharesMultiplier }))
}

function exSessionIndex(sessions: RawClose[], lastDateWith: string): number | null {
  const index = sessions.findIndex((session) => session.date > lastDateWith)
  return index > 0 ? index : null
}

function isTooSmallToSeeInPrices(event: ShareEvent): boolean {
  return Math.abs(Math.log(event.sharesMultiplier)) < Math.log(UNVERIFIABLE_MULTIPLIER)
}

function isPennyStockMove(previous: RawClose, current: RawClose): boolean {
  return Math.max(previous.close, current.close) < PENNY_STOCK_PRICE && Math.min(previous.close, current.close) >= MINIMUM_TICK
}

function isBelowMinimumTick(session: RawClose): boolean {
  return session.close < MINIMUM_TICK
}

function isWithinFactor(value: number, reference: number, factor: number): boolean {
  return Math.abs(Math.log(value / reference)) <= Math.log(factor)
}

function isConfirmedByPrices(sessions: RawClose[], event: ShareEvent): boolean {
  const index = exSessionIndex(sessions, event.lastDateWith)
  if (index === null) return false
  if (isTooSmallToSeeInPrices(event)) return true
  const previous = sessions[index - 1]!
  const observedMultiplier = previous.close / sessions[index]!.close
  if (previous.close < PENNY_STOCK_PRICE) return isWithinFactor(observedMultiplier, event.sharesMultiplier, PENNY_STOCK_CONFIRMATION_FACTOR)
  return isWithin(observedMultiplier, event.sharesMultiplier, CONFIRMATION_TOLERANCE)
}

function shareBasis(events: ShareEvent[]): (date: string) => number {
  return (date) => events.reduce((basis, event) => (date <= event.lastDateWith ? basis * event.sharesMultiplier : basis), 1)
}

function splitMultiplierOf(impliedMultiplier: number): number | null {
  for (const parts of SPLIT_RATIOS) {
    if (isWithin(impliedMultiplier, parts, INFERENCE_TOLERANCE)) return parts
    if (isWithin(impliedMultiplier, 1 / parts, INFERENCE_TOLERANCE)) return 1 / parts
  }
  return null
}

function levelShiftHolds(levels: number[], firstAfter: number): boolean {
  const before = median(levels.slice(Math.max(0, firstAfter - LEVEL_SESSIONS), firstAfter))
  const after = median(levels.slice(firstAfter, firstAfter + LEVEL_SESSIONS))
  return isWithin(before, levels[firstAfter - 1]!, LEVEL_TOLERANCE) && isWithin(after, levels[firstAfter]!, LEVEL_TOLERANCE)
}

function volumeSpiked(sessions: RawClose[], index: number): boolean {
  const volume = sessions[index]!.financialVolume
  if (volume === null) return false
  const baseline = sessions
    .slice(Math.max(0, index - VOLUME_BASELINE_SESSIONS), index)
    .map((session) => session.financialVolume)
    .filter((value): value is number => value !== null && value > 0)
  if (baseline.length < MIN_VOLUME_BASELINE_SESSIONS) return false
  return volume > VOLUME_SPIKE_LIMIT * median(baseline)
}

function isNearAny(date: string, events: ShareEvent[]): boolean {
  return events.some(
    (event) => date >= addDays(event.lastDateWith, -KNOWN_EVENT_MARGIN_DAYS) && date <= addDays(event.lastDateWith, KNOWN_EVENT_MARGIN_DAYS),
  )
}

function isImpossibleDailyMove(ratio: number): boolean {
  return ratio > IMPOSSIBLE_DAILY_MOVE || ratio < 1 / IMPOSSIBLE_DAILY_MOVE
}

function looksLikeRealMove(sessions: RawClose[], index: number, levelRatio: number, { marketShockDates }: InferenceContext): boolean {
  if (isImpossibleDailyMove(levelRatio)) return false
  if (isPennyStockMove(sessions[index - 1]!, sessions[index]!)) return true
  return marketShockDates.has(sessions[index]!.date) || volumeSpiked(sessions, index)
}

function inferredEvents(sessions: RawClose[], confirmed: ShareEvent[], context: InferenceContext): ShareEvent[] {
  const basis = shareBasis(confirmed)
  const levels = sessions.map((session) => session.close / basis(session.date))
  const inferred: ShareEvent[] = []
  for (let index = 1; index < sessions.length; index++) {
    const levelRatio = levels[index]! / levels[index - 1]!
    const sharesMultiplier = splitMultiplierOf(1 / levelRatio)
    if (sharesMultiplier === null) continue
    const lastDateWith = sessions[index - 1]!.date
    if (isNearAny(lastDateWith, confirmed) || !levelShiftHolds(levels, index)) continue
    if (looksLikeRealMove(sessions, index, levelRatio, context)) continue
    inferred.push({ lastDateWith, sharesMultiplier })
  }
  return inferred
}

export function resolveShareAdjustments(
  closes: RawClose[],
  b3Events: ShareEvent[],
  context: InferenceContext = { marketShockDates: new Set() },
): ShareAdjustment[] {
  const sessions = closes.filter((session) => session.close > 0).sort((a, b) => a.date.localeCompare(b.date))
  const confirmed = netEventsByDate(b3Events).filter((event) => isConfirmedByPrices(sessions, event))
  const inferred = inferredEvents(sessions, confirmed, context)
  return [
    ...confirmed.map((event) => ({ ...event, source: 'b3' as const })),
    ...inferred.map((event) => ({ ...event, source: 'inferred' as const })),
  ].sort((a, b) => a.lastDateWith.localeCompare(b.lastDateWith))
}

export function adjustedClose(date: string, close: number, adjustments: ShareEvent[]): number {
  return close / shareBasis(adjustments)(date)
}

function isImplausibleJump(ratio: number): boolean {
  return ratio > IMPLAUSIBLE_RISE || ratio < IMPLAUSIBLE_DROP
}

export function reliableHistoryStart(closes: RawClose[], adjustments: ShareEvent[], context: InferenceContext): string | null {
  const sessions = closes.filter((session) => session.close > 0).sort((a, b) => a.date.localeCompare(b.date))
  const basis = shareBasis(adjustments)
  let start: string | null = null
  for (let index = 1; index < sessions.length; index++) {
    const previous = sessions[index - 1]!
    const current = sessions[index]!
    const ratio = current.close / basis(current.date) / (previous.close / basis(previous.date))
    if (isBelowMinimumTick(previous) || (isImplausibleJump(ratio) && !looksLikeRealMove(sessions, index, ratio, context))) {
      start = current.date
    }
  }
  return start
}
