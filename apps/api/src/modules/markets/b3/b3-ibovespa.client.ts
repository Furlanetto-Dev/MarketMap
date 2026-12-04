import { z } from 'zod'
import type { Fetcher } from '@/common/http/provider-http'
import { readJson, requestProvider } from '@/common/http/provider-http'
import type { IndexMember } from '@/modules/markets/b3/b3.types'

const PROVIDER_LABEL = 'B3 (carteira do Ibovespa)'
const PORTFOLIO_URL = 'https://sistemaswebb3-listados.b3.com.br/indexProxy/indexCall/GetPortfolioDay/'
const PAGE_SIZE = 120
const REQUEST_TIMEOUT_MS = 20_000

const portfolio = z.object({
  results: z
    .array(
      z.object({
        cod: z.string().trim().min(1),
        asset: z.string(),
        part: z.string(),
      }),
    )
    .min(1),
})

function portfolioUrl(): string {
  const query = { language: 'pt-br', pageNumber: 1, pageSize: PAGE_SIZE, index: 'IBOV', segment: '1' }
  return PORTFOLIO_URL + Buffer.from(JSON.stringify(query)).toString('base64')
}

export function numberFromBrazilianDecimal(raw: string): number | null {
  const normalized = raw.trim().replaceAll('.', '').replace(',', '.')
  if (normalized === '') return null
  const value = Number(normalized)
  return Number.isFinite(value) ? value : null
}

function collapseSpaces(text: string): string {
  return text.trim().replace(/\s+/g, ' ')
}

export async function fetchIbovespaMembers(fetcher: Fetcher): Promise<IndexMember[]> {
  const response = await requestProvider(fetcher, PROVIDER_LABEL, portfolioUrl(), { timeoutMs: REQUEST_TIMEOUT_MS })
  const parsed = portfolio.safeParse(await readJson(response, PROVIDER_LABEL))
  if (!parsed.success) throw new Error(`${PROVIDER_LABEL}: resposta inesperada`)
  return parsed.data.results.flatMap(({ cod, asset, part }) => {
    const weight = numberFromBrazilianDecimal(part)
    if (weight === null || weight <= 0) return []
    return [{ ticker: cod.toUpperCase(), name: collapseSpaces(asset), weight }]
  })
}
