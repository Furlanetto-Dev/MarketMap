import { deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  cotahistAnnualUrl,
  cotahistDailyUrl,
  extractFirstZipEntry,
  fetchCotahistDaily,
  parseCotahistLine,
  parseCotahistText,
} from '@/modules/markets/b3/b3-cotahist.client'

function makeCotahistLine({
  tipreg = '01',
  date = '20261204',
  codbdi = '02',
  ticker = 'PETR4',
  tpmerc = '010',
  closeCents = 4178,
  volumeCents = 235694838600,
}: {
  tipreg?: string
  date?: string
  codbdi?: string
  ticker?: string
  tpmerc?: string
  closeCents?: number
  volumeCents?: number
} = {}): string {
  const chars = Array.from({ length: 245 }, () => ' ')
  const write = (start: number, value: string) => {
    for (let i = 0; i < value.length; i++) chars[start + i] = value[i]!
  }
  write(0, tipreg)
  write(2, date)
  write(10, codbdi)
  write(12, ticker.padEnd(12, ' '))
  write(24, tpmerc)
  write(108, String(closeCents).padStart(13, '0'))
  write(170, String(volumeCents).padStart(18, '0'))
  return chars.join('')
}

function makeSingleEntryZip(fileName: string, content: Buffer, method: 0 | 8 = 8): Buffer {
  const nameBuf = Buffer.from(fileName, 'utf8')
  const compressed = method === 8 ? deflateRawSync(content) : content

  const localHeader = Buffer.alloc(30 + nameBuf.length)
  localHeader.writeUInt32LE(0x04034b50, 0)
  localHeader.writeUInt16LE(20, 4)
  localHeader.writeUInt16LE(method, 8)
  localHeader.writeUInt32LE(compressed.length, 18)
  localHeader.writeUInt32LE(content.length, 22)
  localHeader.writeUInt16LE(nameBuf.length, 26)
  nameBuf.copy(localHeader, 30)

  const centralOffset = localHeader.length + compressed.length
  const centralHeader = Buffer.alloc(46 + nameBuf.length)
  centralHeader.writeUInt32LE(0x02014b50, 0)
  centralHeader.writeUInt16LE(20, 4)
  centralHeader.writeUInt16LE(20, 6)
  centralHeader.writeUInt16LE(method, 10)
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

  return Buffer.concat([localHeader, compressed, centralHeader, eocd])
}

describe('b3-cotahist client', () => {
  it('builds daily and annual COTAHIST URLs', () => {
    expect(cotahistDailyUrl('2026-12-04')).toBe('https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_D04122026.ZIP')
    expect(cotahistAnnualUrl(2026)).toBe('https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A2026.ZIP')
  })

  it('extracts both deflate and stored single-entry ZIP archives', () => {
    const payload = Buffer.from('hello cotahist\n', 'latin1')
    expect(extractFirstZipEntry(makeSingleEntryZip('test.txt', payload, 8)).toString('latin1')).toBe('hello cotahist\n')
    expect(extractFirstZipEntry(makeSingleEntryZip('test.txt', payload, 0)).toString('latin1')).toBe('hello cotahist\n')
  })

  it('parses standard, unit, and recovery stocks while filtering ETFs, FIIs, fractional, and options', () => {
    const text = [
      '00COTAHIST.2026BOVESPA 20261204',
      makeCotahistLine({ ticker: 'PETR4', codbdi: '02', closeCents: 4178, volumeCents: 235694838600 }),
      makeCotahistLine({ ticker: 'BRKM5', codbdi: '07', closeCents: 1234, volumeCents: 50000000 }),
      makeCotahistLine({ ticker: 'BPAC11', codbdi: '02', closeCents: 5695, volumeCents: 0 }),
      makeCotahistLine({ ticker: 'PETR4F', codbdi: '96', tpmerc: '020', closeCents: 4188 }),
      makeCotahistLine({ ticker: 'BOVA11', codbdi: '14', tpmerc: '010', closeCents: 16755 }),
      makeCotahistLine({ ticker: 'MXRF11', codbdi: '12', tpmerc: '010', closeCents: 876 }),
      makeCotahistLine({ ticker: 'PETRL420', codbdi: '78', tpmerc: '070', closeCents: 120 }),
      '99COTAHIST.2026BOVESPA 2026120400000000008',
    ].join('\r\n')

    expect(parseCotahistText(text)).toEqual([
      { ticker: 'PETR4', date: '2026-12-04', close: 41.78, financialVolume: 2356948386 },
      { ticker: 'BRKM5', date: '2026-12-04', close: 12.34, financialVolume: 500000 },
      { ticker: 'BPAC11', date: '2026-12-04', close: 56.95, financialVolume: null },
    ])
  })

  it('filters parsed records by date range and ignores zero prices', () => {
    expect(parseCotahistLine(makeCotahistLine({ closeCents: 0 }))).toBeNull()

    const text = [
      makeCotahistLine({ ticker: 'PETR4', date: '20261030', closeCents: 5271 }),
      makeCotahistLine({ ticker: 'PETR4', date: '20261103', closeCents: 4500 }),
      makeCotahistLine({ ticker: 'PETR4', date: '20261204', closeCents: 4178 }),
    ].join('\n')

    expect(parseCotahistText(text, { fromDate: '2026-11-01', toDate: '2026-11-30' })).toEqual([
      { ticker: 'PETR4', date: '2026-11-03', close: 45, financialVolume: 2356948386 },
    ])
  })

  it('returns null on HTTP 404 (holidays) and parses closes on HTTP 200', async () => {
    const holidayResult = await fetchCotahistDaily(async () => new Response('not found', { status: 404 }), '2026-11-20')
    expect(holidayResult).toBeNull()

    const zip = makeSingleEntryZip('COTAHIST_D04122026.TXT', Buffer.from(`${makeCotahistLine()}\r\n`, 'latin1'))
    const okResult = await fetchCotahistDaily(async () => new Response(new Uint8Array(zip), { status: 200 }), '2026-12-04')
    expect(okResult).toEqual([{ ticker: 'PETR4', date: '2026-12-04', close: 41.78, financialVolume: 2356948386 }])
  })
})
