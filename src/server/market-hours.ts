const B3_TIME_ZONE = 'America/Sao_Paulo'
const TRADING_WINDOW_START_MINUTES = 9 * 60 + 45
const TRADING_WINDOW_END_MINUTES = 18 * 60 + 30
const DAILY_CLOSE_SETTLED_MINUTES = 19 * 60
const WEEKEND_DAYS = new Set(['Sat', 'Sun'])

const saoPauloClock = new Intl.DateTimeFormat('en-US', {
  timeZone: B3_TIME_ZONE,
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function saoPauloTimeOf(instant: Date): { isWeekday: boolean; minutesSinceMidnight: number } {
  const parts = Object.fromEntries(saoPauloClock.formatToParts(instant).map((part) => [part.type, part.value]))
  return {
    isWeekday: !WEEKEND_DAYS.has(parts.weekday ?? ''),
    minutesSinceMidnight: Number(parts.hour) * 60 + Number(parts.minute),
  }
}

export function isWithinTradingWindow(instant: Date): boolean {
  const { isWeekday, minutesSinceMidnight } = saoPauloTimeOf(instant)
  return isWeekday && minutesSinceMidnight >= TRADING_WINDOW_START_MINUTES && minutesSinceMidnight <= TRADING_WINDOW_END_MINUTES
}

export function isAfterDailyClose(instant: Date): boolean {
  const { isWeekday, minutesSinceMidnight } = saoPauloTimeOf(instant)
  return isWeekday && minutesSinceMidnight >= DAILY_CLOSE_SETTLED_MINUTES
}
