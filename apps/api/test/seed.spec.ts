import { describe, expect, it, vi } from 'vitest'
import type { Database } from '@/database/database.service'
import { csvCopyLineOf, runSeed } from '@/database/seed'

const fakeDb = {} as Database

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
  it('skips all stages when ifEmpty is true and seed was previously completed', async () => {
    const loadCloses = vi.fn()
    const replaceShareEvents = vi.fn()
    const readjustHistory = vi.fn()
    const markCompleted = vi.fn()

    const ran = await runSeed(fakeDb, {
      ifEmpty: true,
      deps: {
        isCompleted: async () => true,
        loadCloses,
        replaceShareEvents,
        readjustHistory,
        markCompleted,
      },
    })

    expect(ran).toBe(false)
    expect(loadCloses).not.toHaveBeenCalled()
    expect(replaceShareEvents).not.toHaveBeenCalled()
    expect(readjustHistory).not.toHaveBeenCalled()
    expect(markCompleted).not.toHaveBeenCalled()
  })

  it('runs all stages in order and marks completed only at the end when ifEmpty is true and seed is incomplete', async () => {
    const order: string[] = []

    const ran = await runSeed(fakeDb, {
      ifEmpty: true,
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
        markCompleted: async () => {
          order.push('markCompleted')
        },
      },
    })

    expect(ran).toBe(true)
    expect(order).toEqual(['loadCloses', 'replaceShareEvents', 'readjustHistory', 'markCompleted'])
  })

  it('never marks seed completed when readjustment fails mid-run', async () => {
    const markCompleted = vi.fn()

    await expect(
      runSeed(fakeDb, {
        ifEmpty: true,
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
    expect(markCompleted).toHaveBeenCalledTimes(1)
  })
})
