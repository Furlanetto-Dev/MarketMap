import type { HistoryPoint } from '@hypeinvest/contracts'

export type SaveCloses = { syncedOn: string; replaceAll: boolean }

export type UsCloseStore = {
  closes(ticker: string): Promise<HistoryPoint[]>
  lastSyncedOn(ticker: string): Promise<string | null>
  save(ticker: string, points: HistoryPoint[], options: SaveCloses): Promise<void>
}

export const US_CLOSE_STORE = Symbol('US_CLOSE_STORE')

function byDate(a: HistoryPoint, b: HistoryPoint): number {
  return a.date.localeCompare(b.date)
}

export function createMemoryUsCloseStore(): UsCloseStore {
  const closesByTicker = new Map<string, Map<string, number>>()
  const syncedOnByTicker = new Map<string, string>()
  return {
    async closes(ticker) {
      return [...(closesByTicker.get(ticker) ?? new Map<string, number>())].map(([date, close]) => ({ date, close })).sort(byDate)
    },
    async lastSyncedOn(ticker) {
      return syncedOnByTicker.get(ticker) ?? null
    },
    async save(ticker, points, { syncedOn, replaceAll }) {
      const stored = replaceAll ? new Map<string, number>() : (closesByTicker.get(ticker) ?? new Map<string, number>())
      for (const { date, close } of points) stored.set(date, close)
      closesByTicker.set(ticker, stored)
      syncedOnByTicker.set(ticker, syncedOn)
    },
  }
}
