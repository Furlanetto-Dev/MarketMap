const B3_TIME_ZONE = 'America/Sao_Paulo'
const NEW_YORK_TIME_ZONE = 'America/New_York'
const B3_TRADING_WINDOW = { startMinutes: 9 * 60 + 45, endMinutes: 18 * 60 + 30 }
const NEW_YORK_TRADING_WINDOW = { startMinutes: 9 * 60 + 25, endMinutes: 16 * 60 + 15 }
const DAILY_CLOSE_SETTLED_MINUTES = 19 * 60
const WEEKEND_DAYS = new Set(['Sat', 'Sun'])

type LocalTime = { isWeekday: boolean; minutesSinceMidnight: number }
type TradingWindow = { startMinutes: number; endMinutes: number }

function localClock(timeZone: string): (instant: Date) => LocalTime {
  const clock = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
  return (instant) => {
    const parts = Object.fromEntries(clock.formatToParts(instant).map((part) => [part.type, part.value]))
    return {
      isWeekday: !WEEKEND_DAYS.has(parts.weekday ?? ''),
      minutesSinceMidnight: Number(parts.hour) * 60 + Number(parts.minute),
    }
  }
}

const saoPauloTimeOf = localClock(B3_TIME_ZONE)
const newYorkTimeOf = localClock(NEW_YORK_TIME_ZONE)

function isInside({ isWeekday, minutesSinceMidnight }: LocalTime, { startMinutes, endMinutes }: TradingWindow): boolean {
  return isWeekday && minutesSinceMidnight >= startMinutes && minutesSinceMidnight <= endMinutes
}

export function isWithinTradingWindow(instant: Date): boolean {
  return isInside(saoPauloTimeOf(instant), B3_TRADING_WINDOW)
}

export function isWithinUsTradingWindow(instant: Date): boolean {
  return isInside(newYorkTimeOf(instant), NEW_YORK_TRADING_WINDOW)
}

export function isAfterDailyClose(instant: Date): boolean {
  const { isWeekday, minutesSinceMidnight } = saoPauloTimeOf(instant)
  return isWeekday && minutesSinceMidnight >= DAILY_CLOSE_SETTLED_MINUTES
}
