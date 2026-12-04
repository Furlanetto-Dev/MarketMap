import { useEffect, useRef, useState } from 'react'
import type { HeatmapSnapshot } from '@hypeinvest/contracts/heatmap'
import type { Universe } from '@hypeinvest/contracts/universes'
import { track } from '../../shared/api/analytics'
import { fetchJson, messageOf } from '../../shared/api/api'

const REFRESH_INTERVAL_MS = 60_000

type Loaded = { snapshot: HeatmapSnapshot; loadedAt: number }

const reportedUniverses = new Set<Universe>()

function stockCount(snapshot: HeatmapSnapshot): number {
  return snapshot.sectors.reduce((total, sector) => total + sector.stocks.length, 0)
}

function reportFirstLoad(snapshot: HeatmapSnapshot, requestMs: number) {
  if (reportedUniverses.has(snapshot.universe)) return
  const firstOfSession = reportedUniverses.size === 0
  reportedUniverses.add(snapshot.universe)
  track('heatmap_loaded', {
    ms: firstOfSession ? Math.round(performance.now()) : requestMs,
    request_ms: requestMs,
    first: firstOfSession,
    stocks: stockCount(snapshot),
    source: snapshot.source,
    history: snapshot.historyAvailable,
  })
}

export type HeatmapState = {
  snapshot: HeatmapSnapshot | null
  error: string | null
}

export function useHeatmap(universe: Universe): HeatmapState {
  const [state, setState] = useState<HeatmapState>({ snapshot: null, error: null })
  const loadedRef = useRef(new Map<Universe, Loaded>())

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let controller: AbortController | null = null
    const cached = loadedRef.current.get(universe)
    setState({ snapshot: cached?.snapshot ?? null, error: null })

    async function load() {
      clearTimeout(timer)
      controller?.abort()
      const current = new AbortController()
      controller = current
      const startedAt = performance.now()
      try {
        const snapshot = await fetchJson<HeatmapSnapshot>(`/api/heatmap?universe=${encodeURIComponent(universe)}`, current.signal)
        loadedRef.current.set(universe, { snapshot, loadedAt: Date.now() })
        setState({ snapshot, error: null })
        reportFirstLoad(snapshot, Math.round(performance.now() - startedAt))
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

    const age = cached ? Date.now() - cached.loadedAt : Infinity
    if (age < REFRESH_INTERVAL_MS) timer = setTimeout(load, REFRESH_INTERVAL_MS - age)
    else void load()
    document.addEventListener('visibilitychange', reloadWhenVisible)
    return () => {
      clearTimeout(timer)
      controller?.abort()
      document.removeEventListener('visibilitychange', reloadWhenVisible)
    }
  }, [universe])

  return { snapshot: state.snapshot?.universe === universe ? state.snapshot : null, error: state.error }
}
