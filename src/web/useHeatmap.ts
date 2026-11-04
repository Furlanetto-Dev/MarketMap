import { useEffect, useState } from 'react'
import type { HeatmapSnapshot } from '../shared/heatmap'
import { track } from './analytics'
import { fetchJson, messageOf } from './api'

const REFRESH_INTERVAL_MS = 60_000

function stockCount(snapshot: HeatmapSnapshot): number {
  return snapshot.universes.b3.reduce((total, sector) => total + sector.stocks.length, 0)
}

export type HeatmapState = {
  snapshot: HeatmapSnapshot | null
  error: string | null
}

export function useHeatmap(): HeatmapState {
  const [state, setState] = useState<HeatmapState>({ snapshot: null, error: null })

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | null = null
    let reportedFirstLoad = false

    async function load() {
      clearTimeout(timer)
      controller?.abort()
      const current = new AbortController()
      controller = current
      try {
        const snapshot = await fetchJson<HeatmapSnapshot>('/api/heatmap', current.signal)
        setState({ snapshot, error: null })
        if (!reportedFirstLoad) {
          reportedFirstLoad = true
          track('heatmap_loaded', { ms: Math.round(performance.now()), stocks: stockCount(snapshot), source: snapshot.source, history: snapshot.historyAvailable })
        }
      } catch (error) {
        if (current.signal.aborted) return
        setState((previous) => ({ snapshot: previous.snapshot, error: messageOf(error) }))
        track('api_failed', { endpoint: 'heatmap', message: messageOf(error) })
      }
      timer = setTimeout(load, REFRESH_INTERVAL_MS)
    }

    function reloadWhenVisible() {
      if (document.visibilityState === 'visible') void load()
    }

    void load()
    document.addEventListener('visibilitychange', reloadWhenVisible)
    return () => {
      clearTimeout(timer)
      controller?.abort()
      document.removeEventListener('visibilitychange', reloadWhenVisible)
    }
  }, [])

  return state
}
