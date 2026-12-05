import { deflateRawSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import type { Fetcher } from '@/common/http/provider-http'
import type { EnvService } from '@/config/env.service'
import type { CloseSource } from '@/database/database.schema'
import { B3CloseRecorderService } from '@/modules/markets/b3/b3-close-recorder.service'
import type { B3HeatmapService } from '@/modules/markets/b3/b3-heatmap.service'
import type { DailyCloseWriter, TickerClose } from '@/modules/markets/b3/b3.types'

function makeCotahistLine(dateYyyymmdd: string, ticker: string, closeCents: number): string {
  const chars = Array.from({ length: 245 }, () => ' ')
  const write = (start: number, value: string) => {
    for (let i = 0; i < value.length; i++) chars[start + i] = value[i]!
  }
  write(0, '01')
  write(2, dateYyyymmdd)
  write(10, '02')
  write(12, ticker.padEnd(12, ' '))
  write(24, '010')
  write(108, String(closeCents).padStart(13, '0'))
  write(170, '000000100000000000')
  return chars.join('')
}

function makeZipResponse(lines: string[]): Response {
  const content = Buffer.from(`${lines.join('\r\n')}\r\n`, 'latin1')
  const nameBuf = Buffer.from('COTAHIST.TXT', 'utf8')
  const compressed = deflateRawSync(content)

  const localHeader = Buffer.alloc(30 + nameBuf.length)
  localHeader.writeUInt32LE(0x04034b50, 0)
  localHeader.writeUInt16LE(20, 4)
  localHeader.writeUInt16LE(8, 8)
  localHeader.writeUInt32LE(compressed.length, 18)
  localHeader.writeUInt32LE(content.length, 22)
  localHeader.writeUInt16LE(nameBuf.length, 26)
  nameBuf.copy(localHeader, 30)

  const centralOffset = localHeader.length + compressed.length
  const centralHeader = Buffer.alloc(46 + nameBuf.length)
  centralHeader.writeUInt32LE(0x02014b50, 0)
  centralHeader.writeUInt16LE(20, 4)
  centralHeader.writeUInt16LE(20, 6)
  centralHeader.writeUInt16LE(8, 10)
  centralHeader.writeUInt32LE(compressed.length, 20)
  centralHeader.writeUInt32LE(content.length, 24)
  centralHeader.writeUInt16LE(nameBuf.length, 28)
  centralHeader.writeUInt32LE(0, 42)
  nameBuf.copy(centralHeader, 46)

  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(1, 8)
  eocd.writeUInt16LE(1, 10)
  eocd.writeUInt32LE(centralHeader.length, 12)
  eocd.writeUInt32LE(centralOffset, 16)

  return new Response(new Uint8Array(Buffer.concat([localHeader, compressed, centralHeader, eocd])), { status: 200 })
}

function createRecorder(writer: DailyCloseWriter, fetcher: Fetcher) {
  const env = { nodeEnv: 'production', fakeQuotes: false } as EnvService
  const heatmap = {
    marketSource: {
      fetchQuotes: vi.fn(async () => new Map()),
    },
  } as unknown as B3HeatmapService
  return new B3CloseRecorderService(env, heatmap, writer, fetcher)
}

describe('B3CloseRecorderService COTAHIST backfill', () => {
  it('does nothing when database is already caught up to the latest completed trading day', async () => {
    const fetcher = vi.fn<Fetcher>()
    const recordCloses = vi.fn()
    const readjustRecentJumps = vi.fn()
    const recorder = createRecorder(
      {
        latestRecordedDate: async () => '2026-12-04',
        recordCloses,
        readjustRecentJumps,
      },
      fetcher,
    )

    // Saturday Dec 5, 2026 -> expectedLatest is Friday Dec 4, 2026
    const sessions = await recorder.backfillMissingSessions(new Date('2026-12-05T15:00:00Z'))
    expect(sessions).toBe(0)
    expect(fetcher).not.toHaveBeenCalled()
    expect(recordCloses).not.toHaveBeenCalled()
    expect(readjustRecentJumps).not.toHaveBeenCalled()
  })

  it('backfills missing weekdays, skips holidays (404), readjusts jumps, and caches completion for the day', async () => {
    const recorded: { date: string; closes: TickerClose[]; source?: CloseSource }[] = []
    const readjustRecentJumps = vi.fn(async () => 1)
    const requestedUrls: string[] = []

    const fetcher: Fetcher = async (url) => {
      requestedUrls.push(url)
      if (url.includes('COTAHIST_D19112026.ZIP')) return makeZipResponse([makeCotahistLine('20261119', 'PETR4', 4100)])
      if (url.includes('COTAHIST_D20112026.ZIP')) return new Response('holiday', { status: 404 })
      if (url.includes('COTAHIST_D23112026.ZIP')) return makeZipResponse([makeCotahistLine('20261123', 'PETR4', 4130)])
      return new Response('unexpected', { status: 500 })
    }

    const recorder = createRecorder(
      {
        latestRecordedDate: async () => '2026-11-18',
        recordCloses: async (date, closes, source) => {
          recorded.push({ date, closes, source })
        },
        readjustRecentJumps,
      },
      fetcher,
    )

    // Tuesday Nov 24, 2026 -> expectedLatest is Monday Nov 23, 2026 (missing Thu 19, Fri 20 holiday, Mon 23)
    const count = await recorder.backfillMissingSessions(new Date('2026-11-24T15:00:00Z'))

    expect(count).toBe(2)
    expect(requestedUrls).toEqual([
      'https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_D19112026.ZIP',
      'https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_D20112026.ZIP',
      'https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_D23112026.ZIP',
    ])
    expect(recorded).toEqual([
      { date: '2026-11-19', closes: [{ ticker: 'PETR4', date: '2026-11-19', close: 41, financialVolume: 1_000_000_000 }], source: 'cotahist' },
      { date: '2026-11-23', closes: [{ ticker: 'PETR4', date: '2026-11-23', close: 41.3, financialVolume: 1_000_000_000 }], source: 'cotahist' },
    ])
    expect(readjustRecentJumps).toHaveBeenCalledWith('2026-11-23')

    // Second call on the same day skips without hitting COTAHIST again
    const secondCount = await recorder.backfillMissingSessions(new Date('2026-11-24T16:00:00Z'))
    expect(secondCount).toBe(0)
    expect(requestedUrls).toHaveLength(3)
  })

  it('retries on the next call when a day fails with a transient HTTP error', async () => {
    let attempt = 0
    const recorded: string[] = []
    const fetcher: Fetcher = async (url) => {
      attempt++
      if (attempt === 1) return new Response('gateway error', { status: 502 })
      if (url.includes('COTAHIST_D04122026.ZIP')) return makeZipResponse([makeCotahistLine('20261204', 'PETR4', 4178)])
      return new Response('not found', { status: 404 })
    }

    let latest = '2026-12-03'
    const recorder = createRecorder(
      {
        latestRecordedDate: async () => latest,
        recordCloses: async (date) => {
          recorded.push(date)
          latest = date
        },
        readjustRecentJumps: async () => 0,
      },
      fetcher,
    )

    expect(await recorder.backfillMissingSessions(new Date('2026-12-05T15:00:00Z'))).toBe(0)
    expect(await recorder.backfillMissingSessions(new Date('2026-12-05T15:15:00Z'))).toBe(1)
    expect(recorded).toEqual(['2026-12-04'])
  })
})
