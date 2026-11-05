import type { HistoryRange } from '../shared/heatmap'
import type { Currency } from '../shared/universes'

const B3_TIME_ZONE = 'America/Sao_Paulo'

const changeFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: 'exceptZero',
})

const largeChangeFormat = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0, signDisplay: 'exceptZero' })

const LARGE_CHANGE_PERCENT = 1000

const priceFormats: Record<Currency, Intl.NumberFormat> = {
  BRL: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }),
  USD: new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD' }),
}

const weightFormat = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

function compactCurrencyFormat(currency: Currency): Intl.NumberFormat {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 })
}

const marketCapFormats: Record<Currency, Intl.NumberFormat> = { BRL: compactCurrencyFormat('BRL'), USD: compactCurrencyFormat('USD') }

const timeFormat = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  timeZone: B3_TIME_ZONE,
})

const fullDateFormat = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })

const AXIS_DATE_FORMATS: Record<HistoryRange, Intl.DateTimeFormat> = {
  '30d': new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' }),
  ytd: new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' }),
  '1y': new Intl.DateTimeFormat('pt-BR', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
  all: new Intl.DateTimeFormat('pt-BR', { year: 'numeric', timeZone: 'UTC' }),
}

function utcDate(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`)
}

export function formatChange(changePercent: number | null): string {
  if (changePercent === null) return '—'
  const format = Math.abs(changePercent) >= LARGE_CHANGE_PERCENT ? largeChangeFormat : changeFormat
  return `${format.format(changePercent)}%`
}

export function formatPrice(price: number, currency: Currency): string {
  return priceFormats[currency].format(price)
}

export function formatWeight(weight: number): string {
  return `${weightFormat.format(weight)}%`
}

export function formatMarketCap(marketCap: number, currency: Currency): string {
  return marketCapFormats[currency].format(marketCap)
}

export function formatTime(isoInstant: string): string {
  return timeFormat.format(new Date(isoInstant))
}

export function formatDate(isoDate: string): string {
  return fullDateFormat.format(utcDate(isoDate))
}

export function formatAxisDate(isoDate: string, range: HistoryRange): string {
  return AXIS_DATE_FORMATS[range].format(utcDate(isoDate)).replace('.', '')
}
