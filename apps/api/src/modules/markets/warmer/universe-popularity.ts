import { Inject, Injectable } from '@nestjs/common'
import { isB3Universe, isUniverse } from '@hypeinvest/contracts'
import type { Universe } from '@hypeinvest/contracts'
import { EnvService } from '@/config/env.service'
import type { UniversePopularity } from '@/modules/analytics/analytics.service'

export function canonicalWarmUniverse(universe: Universe): Universe {
  return isB3Universe(universe) ? 'b3' : universe
}

@Injectable()
export class UniversePopularityTracker {
  private readonly seedUniverses: Universe[]
  private readonly liveCounts = new Map<Universe, number>()
  private historicalCounts = new Map<Universe, number>()

  constructor(@Inject(EnvService) env: EnvService) {
    this.seedUniverses = [...new Set(env.warmer.seedUniverses.map(canonicalWarmUniverse))]
  }

  recordAccess(universe: Universe): void {
    const key = canonicalWarmUniverse(universe)
    this.liveCounts.set(key, (this.liveCounts.get(key) ?? 0) + 1)
  }

  setHistoricalCounts(rows: readonly UniversePopularity[]): void {
    const next = new Map<Universe, number>()
    for (const row of rows) {
      if (!isUniverse(row.universe) || !Number.isFinite(row.hits) || row.hits <= 0) continue
      const key = canonicalWarmUniverse(row.universe)
      next.set(key, (next.get(key) ?? 0) + row.hits)
    }
    this.historicalCounts = next
  }

  top(limit: number): Universe[] {
    if (limit <= 0) return []

    const combined = new Map<Universe, number>()
    for (const [universe, hits] of this.historicalCounts) {
      combined.set(universe, (combined.get(universe) ?? 0) + hits)
    }
    for (const [universe, hits] of this.liveCounts) {
      combined.set(universe, (combined.get(universe) ?? 0) + hits)
    }

    const ranked = [...combined.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([universe]) => universe)

    const result: Universe[] = []
    const seen = new Set<Universe>()

    for (const universe of ranked) {
      if (result.length >= limit) break
      if (seen.has(universe)) continue
      seen.add(universe)
      result.push(universe)
    }

    for (const universe of this.seedUniverses) {
      if (result.length >= limit) break
      if (seen.has(universe)) continue
      seen.add(universe)
      result.push(universe)
    }

    return result
  }
}
