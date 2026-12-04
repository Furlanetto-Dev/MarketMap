import { z } from 'zod'
import type { Fetcher } from '@/common/http/provider-http'
import { readJson, requestProvider } from '@/common/http/provider-http'
import { numberFromBrazilianDecimal } from '@/modules/markets/b3/b3-ibovespa.client'

const PROVIDER_LABEL = 'B3 (eventos em ações)'
const SUPPLEMENT_URL = 'https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall/GetListedSupplementCompany/'
const REQUEST_TIMEOUT_MS = 20_000
const LISTED_TICKER = /^([A-Z0-9]{4})\d{1,2}$/
const BRAZILIAN_DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/
const TO_BE_DEFINED_YEAR = '9999'
const PERCENT = 100
const UNIT_ISIN_KIND = 'CDA'
const UNIT_DIGITS = '11'

export const SHARE_EVENT_KINDS = ['split', 'reverse-split', 'bonus'] as const

export type ShareEventKind = (typeof SHARE_EVENT_KINDS)[number]

export type TickerShareEvent = {
  ticker: string
  lastDateWith: string
  kind: ShareEventKind
  sharesMultiplier: number
}

const KIND_BY_LABEL: Record<string, ShareEventKind> = {
  DESDOBRAMENTO: 'split',
  GRUPAMENTO: 'reverse-split',
  BONIFICACAO: 'bonus',
}

const SHARE_CLASS_DIGITS_BY_ISIN_KIND: Record<string, string> = {
  ACNOR: '3',
  ACNPR: '4',
  ACNPA: '5',
  ACNPB: '6',
  ACNPC: '7',
  ACNPD: '8',
}

const stockEvent = z.object({
  isinCode: z.string(),
  label: z.string(),
  factor: z.string(),
  lastDatePrior: z.string(),
})

const supplement = z.array(z.object({ stockDividends: z.array(z.unknown()).nullish() }).passthrough())

export function issuerOfTicker(ticker: string): string | null {
  return LISTED_TICKER.exec(ticker.trim().toUpperCase())?.[1] ?? null
}

export function tickerOfIsin(isin: string): string | null {
  const normalized = isin.trim().toUpperCase()
  const issuer = normalized.slice(2, 6)
  if (normalized.slice(6, 9) === UNIT_ISIN_KIND) return issuer + UNIT_DIGITS
  const classDigits = SHARE_CLASS_DIGITS_BY_ISIN_KIND[normalized.slice(6, 11)]
  return classDigits ? issuer + classDigits : null
}

function isoFromBrazilianDate(raw: string): string | null {
  const match = BRAZILIAN_DATE.exec(raw.trim())
  if (!match || match[3] === TO_BE_DEFINED_YEAR) return null
  return `${match[3]}-${match[2]}-${match[1]}`
}

function sharesMultiplierOf(kind: ShareEventKind, factor: number): number {
  return kind === 'reverse-split' ? factor : 1 + factor / PERCENT
}

function shareEventOf(item: unknown): TickerShareEvent | null {
  const event = stockEvent.safeParse(item)
  if (!event.success) return null
  const kind = KIND_BY_LABEL[event.data.label.trim().toUpperCase()]
  const ticker = tickerOfIsin(event.data.isinCode)
  const lastDateWith = isoFromBrazilianDate(event.data.lastDatePrior)
  const factor = numberFromBrazilianDecimal(event.data.factor)
  if (!kind || !ticker || !lastDateWith || factor === null || factor <= 0) return null
  return { ticker, lastDateWith, kind, sharesMultiplier: sharesMultiplierOf(kind, factor) }
}

function eventKey(event: TickerShareEvent): string {
  return `${event.ticker}|${event.lastDateWith}|${event.kind}`
}

export function shareEventsOf(payload: unknown): TickerShareEvent[] {
  const parsed = supplement.safeParse(payload)
  if (!parsed.success) throw new Error(`${PROVIDER_LABEL}: resposta inesperada`)
  const events = new Map<string, TickerShareEvent>()
  for (const company of parsed.data) {
    for (const item of company.stockDividends ?? []) {
      const event = shareEventOf(item)
      if (event) events.set(eventKey(event), event)
    }
  }
  return [...events.values()]
}

export async function fetchB3ShareEvents(fetcher: Fetcher, issuer: string): Promise<TickerShareEvent[]> {
  const url = SUPPLEMENT_URL + Buffer.from(JSON.stringify({ issuingCompany: issuer, language: 'pt-br' })).toString('base64')
  const response = await requestProvider(fetcher, PROVIDER_LABEL, url, { timeoutMs: REQUEST_TIMEOUT_MS })
  return shareEventsOf(await readJson(response, PROVIDER_LABEL))
}
