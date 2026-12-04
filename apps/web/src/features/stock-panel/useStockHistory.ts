import { useEffect, useState } from 'react'
import type { HistoryRange, StockHistory } from '@hypeinvest/contracts/heatmap'
import type { Universe } from '@hypeinvest/contracts/universes'
import { track } from '../../shared/api/analytics'
import { fetchJson, messageOf } from '../../shared/api/api'

export type StockHistoryState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; history: StockHistory }

function historyUrl(ticker: string, range: HistoryRange, universe: Universe): string {
  return `/api/history/${encodeURIComponent(ticker)}?${new URLSearchParams({ range, universe })}`
}

export function useStockHistory(ticker: string, range: HistoryRange, universe: Universe): StockHistoryState {
  const [state, setState] = useState<StockHistoryState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    const startedAt = performance.now()
    setState({ status: 'loading' })
    fetchJson<StockHistory>(historyUrl(ticker, range, universe), controller.signal)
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
  }, [ticker, range, universe])

  return state
}
