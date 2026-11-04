import { useEffect, useState } from 'react'
import type { HistoryRange, StockHistory } from '../shared/heatmap'
import { track } from './analytics'
import { fetchJson, messageOf } from './api'

export type StockHistoryState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; history: StockHistory }

export function useStockHistory(ticker: string, range: HistoryRange): StockHistoryState {
  const [state, setState] = useState<StockHistoryState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    const startedAt = performance.now()
    setState({ status: 'loading' })
    fetchJson<StockHistory>(`/api/history/${encodeURIComponent(ticker)}?range=${range}`, controller.signal)
      .then((history) => {
        setState({ status: 'ready', history })
        track('history_loaded', { ticker, range, ms: Math.round(performance.now() - startedAt), points: history.points.length })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setState({ status: 'error', message: messageOf(error) })
        track('api_failed', { endpoint: 'history', ticker, range, message: messageOf(error) })
      })
    return () => controller.abort()
  }, [ticker, range])

  return state
}
