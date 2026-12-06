import { describe, expect, it, vi } from 'vitest'
import { createRefreshingCache } from '@/common/cache/refreshing-cache'
import { parseEnv } from '@/config/env.schema'
import { EnvService } from '@/config/env.service'
import type { AnalyticsService } from '@/modules/analytics/analytics.service'
import type { MarketsService } from '@/modules/markets/markets.service'
import { MarketWarmerService } from '@/modules/markets/warmer/market-warmer.service'
import { UniversePopularityTracker, canonicalWarmUniverse } from '@/modules/markets/warmer/universe-popularity'

function createEnvService(overrides: Record<string, string | undefined> = {}): EnvService {
  return new EnvService(parseEnv({ NODE_ENV: 'production', QUOTES_FAKE: 'false', ...overrides }))
}

describe('createRefreshingCache stale-while-revalidate', () => {
  it('returns stale value immediately while refreshing in background, and awaits refresh when requested', async () => {
    let clock = 1_000
    let version = 0
    let resolveSecond!: (value: string) => void

    const cache = createRefreshingCache<string>({
      label: 'test-cache',
      ttlMs: () => 500,
      retryAfterFailureMs: 200,
      now: () => new Date(clock),
      load: () => {
        version++
        if (version === 1) return Promise.resolve('v1')
        if (version === 2) {
          return new Promise<string>((resolve) => {
            resolveSecond = resolve
          })
        }
        return Promise.resolve(`v${version}`)
      },
    })

    expect(await cache()).toBe('v1')

    // Advance past TTL: regular reader gets v1 immediately while v2 loads in background
    clock += 600
    expect(await cache()).toBe('v1')

    resolveSecond('v2')
    await Promise.resolve()
    await Promise.resolve()
    expect(await cache()).toBe('v2')

    // Advance past TTL again: warmer mode awaits v3 directly
    clock += 600
    expect(await cache({ awaitRefresh: true })).toBe('v3')
  })

  it('keeps serving stale value without throwing if background refresh fails', async () => {
    let clock = 1_000
    let attempt = 0
    const errorLog = vi.fn()

    const cache = createRefreshingCache<string>({
      label: 'failing-cache',
      ttlMs: () => 500,
      retryAfterFailureMs: 200,
      now: () => new Date(clock),
      logger: { error: errorLog },
      load: async () => {
        attempt++
        if (attempt === 1) return 'v1'
        throw new Error('upstream down')
      },
    })

    expect(await cache()).toBe('v1')
    clock += 600
    expect(await cache()).toBe('v1')
    await vi.waitFor(() => expect(errorLog).toHaveBeenCalledTimes(1))
  })
})

describe('UniversePopularityTracker', () => {
  it('collapses ibov and b3 into one canonical b3 slot, merges historical + live hits, and backfills seeds', () => {
    const tracker = new UniversePopularityTracker(
      createEnvService({ WARMER_SEED_UNIVERSES: 'b3,sp500,nasdaq100,dj-industrial' }),
    )

    expect(canonicalWarmUniverse('ibov')).toBe('b3')
    expect(canonicalWarmUniverse('sp500')).toBe('sp500')

    tracker.setHistoricalCounts([
      { universe: 'ibov', hits: 30 },
      { universe: 'b3', hits: 20 },
      { universe: 'sp500', hits: 40 },
      { universe: 'invalid-garbage', hits: 999 },
    ])

    // Live hits push russell1000 above seeds and add to sp500
    for (let i = 0; i < 15; i++) tracker.recordAccess('russell1000')
    for (let i = 0; i < 15; i++) tracker.recordAccess('sp500')

    // Combined: sp500 (55), b3 (50), russell1000 (15), then seed backfill nasdaq100, dj-industrial
    expect(tracker.top(5)).toEqual(['sp500', 'b3', 'russell1000', 'nasdaq100', 'dj-industrial'])
    expect(tracker.top(3)).toEqual(['sp500', 'b3', 'russell1000'])
    expect(tracker.top(0)).toEqual([])
  })
})

describe('MarketWarmerService', () => {
  it('syncs ClickHouse popularity periodically, warms top X universes, and isolates per-universe failures', async () => {
    let nowMs = 10_000
    const env = createEnvService({
      WARMER_TOP_UNIVERSES: '3',
      WARMER_SEED_UNIVERSES: 'b3,sp500,nasdaq100',
    })
    const popularity = new UniversePopularityTracker(env)
    const topHeatmapUniverses = vi.fn(async () => [
      { universe: 'sp500', hits: 100 },
      { universe: 'ibov', hits: 80 },
      { universe: 'dj-industrial', hits: 40 },
    ])
    const analytics = { topHeatmapUniverses } as unknown as AnalyticsService

    const warmedCalls: string[] = []
    const markets = {
      warmHeatmap: vi.fn(async (universe: string) => {
        warmedCalls.push(universe)
        if (universe === 'sp500') throw new Error('429 rate limited')
        return {}
      }),
    } as unknown as MarketsService

    const warmer = new MarketWarmerService(env, markets, analytics, popularity, {
      staggerMs: 0,
      popularitySyncIntervalMs: 60_000,
      now: () => nowMs,
    })

    const first = await warmer.runCycle()
    expect(first).toEqual({
      targets: ['sp500', 'b3', 'dj-industrial'],
      warmed: ['b3', 'dj-industrial'],
      failed: ['sp500'],
    })
    expect(topHeatmapUniverses).toHaveBeenCalledTimes(1)

    // Within popularitySyncIntervalMs: does not query ClickHouse again
    nowMs += 30_000
    await warmer.runCycle()
    expect(topHeatmapUniverses).toHaveBeenCalledTimes(1)

    // After popularitySyncIntervalMs: refreshes ranking from ClickHouse
    nowMs += 40_000
    await warmer.runCycle()
    expect(topHeatmapUniverses).toHaveBeenCalledTimes(2)

    // After destroy: stops running cycles
    warmer.onModuleDestroy()
    const afterDestroy = await warmer.runCycle()
    expect(afterDestroy).toEqual({ targets: [], warmed: [], failed: [] })
  })
})
