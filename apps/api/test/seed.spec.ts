import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Database } from '@/database/database.service'
import { computeSeedVersion, csvCopyLineOf, runSeed } from '@/database/seed'

const fakeDb = {} as Database

describe('computeSeedVersion', () => {
  it('produces a stable version prefix and changes when seed file content changes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hypeinvest-seed-version-'))
    try {
      const closesFile = join(dir, 'closes.csv.gz')
      const eventsFile = join(dir, 'events.csv')
      writeFileSync(closesFile, 'v1-closes')
      writeFileSync(eventsFile, 'v1-events')

      const v1a = computeSeedVersion([closesFile, eventsFile])
      const v1b = computeSeedVersion([closesFile, eventsFile])
      expect(v1a).toMatch(/^b3-history:[0-9a-f]{16}$/)
      expect(v1a).toBe(v1b)

      writeFileSync(closesFile, 'v2-closes')
      const v2 = computeSeedVersion([closesFile, eventsFile])
      expect(v2).not.toBe(v1a)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('csvCopyLineOf', () => {
  it('formats daily close rows with and without financial volume', () => {
    expect(
      csvCopyLineOf({
        ticker: 'PETR4',
        date: '2026-10-30',
        close: 52.71,
        adjustedClose: 52.71,
        financialVolume: 3254484072,
        source: 'seed',
      }),
    ).toBe('PETR4,2026-10-30,52.71,52.71,3254484072,seed\n')

    expect(
      csvCopyLineOf({
        ticker: 'PETR4',
        date: '2026-10-29',
        close: 52.2,
        adjustedClose: 52.2,
        financialVolume: null,
        source: 'seed',
      }),
    ).toBe('PETR4,2026-10-29,52.2,52.2,,seed\n')
  })

  it('rejects tickers containing CSV control characters', () => {
    expect(() =>
      csvCopyLineOf({
        ticker: 'PETR,4',
        date: '2026-10-30',
        close: 52.71,
        adjustedClose: 52.71,
        financialVolume: null,
        source: 'seed',
      }),
    ).toThrow('ticker inválido para COPY')
  })
})

describe('runSeed completion safety', () => {
  it('skips all stages when ifEmpty is true and current seed version was already completed', async () => {
    const isCompleted = vi.fn(async () => true)
    const loadCloses = vi.fn()
    const replaceShareEvents = vi.fn()
    const readjustHistory = vi.fn()
    const markCompleted = vi.fn()

    const ran = await runSeed(fakeDb, {
      ifEmpty: true,
      seedName: 'b3-history:abc123',
      deps: {
        isCompleted,
        loadCloses,
        replaceShareEvents,
        readjustHistory,
        markCompleted,
      },
    })

    expect(ran).toBe(false)
    expect(isCompleted).toHaveBeenCalledWith(fakeDb, 'b3-history:abc123')
    expect(loadCloses).not.toHaveBeenCalled()
    expect(replaceShareEvents).not.toHaveBeenCalled()
    expect(readjustHistory).not.toHaveBeenCalled()
    expect(markCompleted).not.toHaveBeenCalled()
  })

  it('runs all stages in order and marks the version completed only at the end when incomplete', async () => {
    const order: string[] = []

    const ran = await runSeed(fakeDb, {
      ifEmpty: true,
      seedName: 'b3-history:def456',
      deps: {
        isCompleted: async () => false,
        loadCloses: async () => {
          order.push('loadCloses')
          return { loaded: 100, skipped: 0 }
        },
        replaceShareEvents: async () => {
          order.push('replaceShareEvents')
          return 12
        },
        readjustHistory: async () => {
          order.push('readjustHistory')
          return { tickers: 10, changed: 10, adjustments: 4 }
        },
        markCompleted: async (_db, name) => {
          order.push(`markCompleted:${name}`)
        },
      },
    })

    expect(ran).toBe(true)
    expect(order).toEqual(['loadCloses', 'replaceShareEvents', 'readjustHistory', 'markCompleted:b3-history:def456'])
  })

  it('never marks seed completed when readjustment fails mid-run', async () => {
    const markCompleted = vi.fn()

    await expect(
      runSeed(fakeDb, {
        ifEmpty: true,
        seedName: 'b3-history:def456',
        deps: {
          isCompleted: async () => false,
          loadCloses: async () => ({ loaded: 100, skipped: 0 }),
          replaceShareEvents: async () => 12,
          readjustHistory: async () => {
            throw new Error('connection terminated')
          },
          markCompleted,
        },
      }),
    ).rejects.toThrow('connection terminated')

    expect(markCompleted).not.toHaveBeenCalled()
  })

  it('forces a full re-seed when ifEmpty is false even if previously completed', async () => {
    const isCompleted = vi.fn(async () => true)
    const markCompleted = vi.fn(async () => {})

    const ran = await runSeed(fakeDb, {
      ifEmpty: false,
      seedName: 'b3-history:forced',
      deps: {
        isCompleted,
        loadCloses: async () => ({ loaded: 5, skipped: 0 }),
        replaceShareEvents: async () => 1,
        readjustHistory: async () => ({ tickers: 1, changed: 1, adjustments: 0 }),
        markCompleted,
      },
    })

    expect(ran).toBe(true)
    expect(isCompleted).not.toHaveBeenCalled()
    expect(markCompleted).toHaveBeenCalledWith(fakeDb, 'b3-history:forced')
  })
})
