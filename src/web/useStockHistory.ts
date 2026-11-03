import { useEffect, useState } from 'react'
import type { HistoryRange, StockHistory } from '../shared/heatmap'
import { fetchJson, messageOf } from './api'

export type StockHistoryState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; history: StockHistory }

export function useStockHistory(ticker: string, range: HistoryRange): StockHistoryState {
  const [state, setState] = useState<StockHistoryState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    fetchJson<StockHistory>(`/api/history/${encodeURIComponent(ticker)}?range=${range}`, controller.signal)
      .then((history) => setState({ status: 'ready', history }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ status: 'error', message: messageOf(error) })
      })
    return () => controller.abort()
  }, [ticker, range])

  return state
}
