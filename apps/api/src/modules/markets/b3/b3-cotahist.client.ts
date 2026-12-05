import { inflateRawSync } from 'node:zlib'
import type { Fetcher } from '@/common/http/provider-http'
import type { TickerClose } from '@/modules/markets/b3/b3.types'

const COTAHIST_BASE_URL = 'https://bvmf.bmfbovespa.com.br/InstDados/SerHist'
const REQUEST_TIMEOUT_MS = 60_000
const ANNUAL_TIMEOUT_MS = 180_000

const ZIP_EOCD_SIGNATURE = 0x06054b50
const ZIP_CENTRAL_SIGNATURE = 0x02014b50
const ZIP_LOCAL_SIGNATURE = 0x04034b50
const ZIP_METHOD_STORE = 0
const ZIP_METHOD_DEFLATE = 8
const ZIP_EOCD_MIN_SIZE = 22
const ZIP_MAX_COMMENT_SIZE = 65_535

const STOCK_BDI_CODES = new Set(['02', '05', '06', '07', '08'])
const SPOT_MARKET_TYPE = '010'
const MIN_QUOTE_LINE_LENGTH = 188

export type CotahistClose = TickerClose & {
  date: string
}

export type ParseCotahistOptions = {
  fromDate?: string
  toDate?: string
}

function findEocdOffset(zip: Buffer): number {
  const minOffset = Math.max(0, zip.length - ZIP_EOCD_MIN_SIZE - ZIP_MAX_COMMENT_SIZE)
  for (let offset = zip.length - ZIP_EOCD_MIN_SIZE; offset >= minOffset; offset--) {
    if (zip.readUInt32LE(offset) === ZIP_EOCD_SIGNATURE) return offset
  }
  throw new Error('COTAHIST: arquivo ZIP inválido (EOCD ausente)')
}

export function extractFirstZipEntry(zip: Buffer): Buffer {
  if (zip.length < ZIP_EOCD_MIN_SIZE) throw new Error('COTAHIST: arquivo ZIP truncado')
  const eocdOffset = findEocdOffset(zip)
  const centralDirOffset = zip.readUInt32LE(eocdOffset + 16)
  if (centralDirOffset + 46 > zip.length || zip.readUInt32LE(centralDirOffset) !== ZIP_CENTRAL_SIGNATURE) {
    throw new Error('COTAHIST: diretório central ZIP inválido')
  }

  const compressionMethod = zip.readUInt16LE(centralDirOffset + 10)
  const compressedSize = zip.readUInt32LE(centralDirOffset + 20)
  const localHeaderOffset = zip.readUInt32LE(centralDirOffset + 42)
  if (localHeaderOffset + 30 > zip.length || zip.readUInt32LE(localHeaderOffset) !== ZIP_LOCAL_SIGNATURE) {
    throw new Error('COTAHIST: cabeçalho local ZIP inválido')
  }

  const fileNameLength = zip.readUInt16LE(localHeaderOffset + 26)
  const extraFieldLength = zip.readUInt16LE(localHeaderOffset + 28)
  const dataStart = localHeaderOffset + 30 + fileNameLength + extraFieldLength
  const dataEnd = dataStart + compressedSize
  if (dataEnd > zip.length) throw new Error('COTAHIST: payload ZIP truncado')

  const payload = zip.subarray(dataStart, dataEnd)
  if (compressionMethod === ZIP_METHOD_STORE) return Buffer.from(payload)
  if (compressionMethod === ZIP_METHOD_DEFLATE) return inflateRawSync(payload)
  throw new Error(`COTAHIST: método de compressão ZIP não suportado (${compressionMethod})`)
}

function isoDateOf(yyyymmdd: string): string | null {
  if (!/^\d{8}$/.test(yyyymmdd)) return null
  return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`
}

function centsToDecimal(raw: string): number | null {
  if (!/^\d+$/.test(raw.trim())) return null
  const value = Number(raw) / 100
  return Number.isFinite(value) && value > 0 ? value : null
}

export function parseCotahistLine(line: string): CotahistClose | null {
  if (line.length < MIN_QUOTE_LINE_LENGTH) return null
  if (!line.startsWith('01')) return null
  if (line.slice(24, 27) !== SPOT_MARKET_TYPE) return null
  if (!STOCK_BDI_CODES.has(line.slice(10, 12))) return null

  const date = isoDateOf(line.slice(2, 10))
  const ticker = line.slice(12, 24).trim().toUpperCase()
  const close = centsToDecimal(line.slice(108, 121))
  if (!date || !ticker || close === null) return null

  const financialVolume = centsToDecimal(line.slice(170, 188))
  return { ticker, date, close, financialVolume }
}

export function parseCotahistText(text: string, options: ParseCotahistOptions = {}): CotahistClose[] {
  const results: CotahistClose[] = []
  let start = 0
  while (start < text.length) {
    let end = text.indexOf('\n', start)
    if (end === -1) end = text.length
    const lineEnd = end > start && text.charCodeAt(end - 1) === 13 ? end - 1 : end
    if (lineEnd - start >= MIN_QUOTE_LINE_LENGTH && text.charCodeAt(start) === 48 && text.charCodeAt(start + 1) === 49) {
      const parsed = parseCotahistLine(text.slice(start, lineEnd))
      if (
        parsed &&
        (!options.fromDate || parsed.date >= options.fromDate) &&
        (!options.toDate || parsed.date <= options.toDate)
      ) {
        results.push(parsed)
      }
    }
    start = end + 1
  }
  return results
}

export function cotahistDailyUrl(isoDate: string): string {
  const [year, month, day] = isoDate.split('-')
  return `${COTAHIST_BASE_URL}/COTAHIST_D${day}${month}${year}.ZIP`
}

export function cotahistAnnualUrl(year: number): string {
  return `${COTAHIST_BASE_URL}/COTAHIST_A${year}.ZIP`
}

async function fetchZip(fetcher: Fetcher, url: string, timeoutMs: number): Promise<Buffer | null> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(timeoutMs) })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`COTAHIST retornou HTTP ${response.status} para ${url}`)
  return Buffer.from(await response.arrayBuffer())
}

export async function fetchCotahistDaily(fetcher: Fetcher, isoDate: string): Promise<CotahistClose[] | null> {
  const zip = await fetchZip(fetcher, cotahistDailyUrl(isoDate), REQUEST_TIMEOUT_MS)
  if (!zip) return null
  const text = extractFirstZipEntry(zip).toString('latin1')
  return parseCotahistText(text, { fromDate: isoDate, toDate: isoDate })
}

export async function fetchCotahistAnnual(
  fetcher: Fetcher,
  year: number,
  options: ParseCotahistOptions = {},
): Promise<CotahistClose[]> {
  const zip = await fetchZip(fetcher, cotahistAnnualUrl(year), ANNUAL_TIMEOUT_MS)
  if (!zip) throw new Error(`COTAHIST anual de ${year} não encontrado`)
  const text = extractFirstZipEntry(zip).toString('latin1')
  return parseCotahistText(text, options)
}
