import type { HistoryRange } from '@hypeinvest/contracts'

const B3_TIME_ZONE = 'America/Sao_Paulo'
const NEW_YORK_TIME_ZONE = 'America/New_York'
const MILLISECONDS_PER_DAY = 86_400_000

function isoDateFormat(timeZone: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
}

const brazilMarketDateFormat = isoDateFormat(B3_TIME_ZONE)
const usMarketDateFormat = isoDateFormat(NEW_YORK_TIME_ZONE)

function isoDateIn(format: Intl.DateTimeFormat, instant: Date): string {
  const parts = Object.fromEntries(format.formatToParts(instant).map((part) => [part.type, part.value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

function utcMidnight(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`)
}

export function brazilMarketDateOf(instant: Date): string {
  return isoDateIn(brazilMarketDateFormat, instant)
}

export function usMarketDateOf(instant: Date): string {
  return isoDateIn(usMarketDateFormat, instant)
}

export function addDays(isoDate: string, days: number): string {
  return new Date(utcMidnight(isoDate).getTime() + days * MILLISECONDS_PER_DAY).toISOString().slice(0, 10)
}

export function addYears(isoDate: string, years: number): string {
  const date = utcMidnight(isoDate)
  date.setUTCFullYear(date.getUTCFullYear() + years)
  return date.toISOString().slice(0, 10)
}

export function isWeekday(isoDate: string): boolean {
  const weekday = utcMidnight(isoDate).getUTCDay()
  return weekday !== 0 && weekday !== 6
}

export function lastWeekdayOnOrBefore(isoDate: string): string {
  const weekday = utcMidnight(isoDate).getUTCDay()
  if (weekday === 6) return addDays(isoDate, -1)
  if (weekday === 0) return addDays(isoDate, -2)
  return isoDate
}

export function rangeBaseDate(range: HistoryRange, today: string): string | null {
  switch (range) {
    case '30d':
      return addDays(today, -30)
    case '1y':
      return addYears(today, -1)
    case 'ytd':
      return `${Number(today.slice(0, 4)) - 1}-12-31`
    case 'all':
      return null
  }
}
