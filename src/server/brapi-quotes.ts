import { z } from 'zod'
import { readJson, requestProvider } from './http'
import type { Fetcher } from './http'
import type { Quote } from './market'

const PROVIDER_LABEL = 'brapi'
const LIST_URL = 'https://brapi.dev/api/quote/list?type=stock&limit=2000'
const REQUEST_TIMEOUT_MS = 30_000
const OTHER_SECTOR = 'Outros'

const SECTOR_NAMES: Record<string, string> = {
  'Retail Trade': 'Varejo',
  'Energy Minerals': 'Petróleo, gás e carvão',
  'Health Services': 'Serviços de saúde',
  Utilities: 'Utilidade pública',
  Finance: 'Financeiro',
  'Consumer Services': 'Serviços ao consumidor',
  'Consumer Non-Durables': 'Consumo não duráveis',
  'Non-Energy Minerals': 'Mineração',
  'Commercial Services': 'Serviços comerciais',
  'Distribution Services': 'Distribuição',
  Transportation: 'Transporte',
  'Technology Services': 'Serviços de tecnologia',
  'Process Industries': 'Indústria de transformação',
  Communications: 'Comunicações',
  'Producer Manufacturing': 'Bens industriais',
  'Electronic Technology': 'Tecnologia eletrônica',
  'Industrial Services': 'Serviços industriais',
  'Health Technology': 'Tecnologia em saúde',
  'Consumer Durables': 'Consumo duráveis',
}

const FRACTIONAL_TICKER = /\d+F$/

const listedStock = z.object({
  stock: z.string().trim().min(1),
  name: z.string().nullish(),
  close: z.number().finite().nullish(),
  volume: z.number().finite().nullish(),
  market_cap: z.number().finite().nullish(),
  change: z.number().finite().nullish(),
  sector: z.string().nullish(),
  logo: z.string().nullish(),
})

const listPage = z.object({ stocks: z.array(z.unknown()) })

function sectorName(raw: string | null | undefined): string {
  const trimmed = raw?.trim()
  return (trimmed && SECTOR_NAMES[trimmed]) || OTHER_SECTOR
}

function isFractionalTicker(ticker: string): boolean {
  return FRACTIONAL_TICKER.test(ticker)
}

function quoteEntry(item: unknown): [string, Quote] | null {
  const parsed = listedStock.safeParse(item)
  if (!parsed.success) return null
  const { stock, name, close, volume, market_cap: marketCap, change, sector, logo } = parsed.data
  const ticker = stock.toUpperCase()
  if (isFractionalTicker(ticker) || close == null || close <= 0 || change == null) return null
  return [
    ticker,
    {
      companyName: name?.trim() || ticker,
      price: close,
      changePercent: change,
      sector: sectorName(sector),
      logoUrl: logo || null,
      marketCap: marketCap != null && marketCap > 0 ? marketCap : null,
      financialVolume: Math.max(0, (volume ?? 0) * close),
    },
  ]
}

export async function fetchBrapiQuotes(fetcher: Fetcher, token: string | undefined): Promise<Map<string, Quote>> {
  const headers = token ? { Authorization: `Bearer ${token}` } : undefined
  const response = await requestProvider(fetcher, PROVIDER_LABEL, LIST_URL, { headers, timeoutMs: REQUEST_TIMEOUT_MS })
  const parsed = listPage.safeParse(await readJson(response, PROVIDER_LABEL))
  if (!parsed.success) throw new Error(`${PROVIDER_LABEL}: resposta inesperada da lista de ações`)
  return new Map(parsed.data.stocks.map(quoteEntry).filter((entry): entry is [string, Quote] => entry !== null))
}
