import { isPeriod, isUniverse, universeInfo } from '@hypeinvest/contracts'
import type { Period, Universe } from '@hypeinvest/contracts'

const DEFAULT_OG_UNIVERSE: Universe = 'ibov'
const DEFAULT_OG_PERIOD: Period = '1d'
const OG_IMAGE_WIDTH = 1200
const OG_IMAGE_HEIGHT = 630
const VALID_HOST = /^[a-z0-9.-]+(?::\d{1,5})?$/i

const PERIOD_TITLES: Record<Period, string> = {
  '1d': '1D',
  '30d': '30D',
  ytd: 'YTD',
  '1y': '1A',
  all: 'Tudo',
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function firstHeaderValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0]?.split(',')[0]?.trim() ?? ''
  return value?.split(',')[0]?.trim() ?? ''
}

export function resolveRequestOrigin(headers: Record<string, string | string[] | undefined>, fallbackProtocol = 'https'): string {
  const protoRaw = firstHeaderValue(headers['x-forwarded-proto']).toLowerCase()
  const protocol = protoRaw === 'http' || protoRaw === 'https' ? protoRaw : fallbackProtocol
  const hostRaw = firstHeaderValue(headers['x-forwarded-host']) || firstHeaderValue(headers.host)
  const host = VALID_HOST.test(hostRaw) ? hostRaw : 'market-map.furlanetto.me'
  return `${protocol}://${host}`
}

export function injectOpenGraphMeta(indexHtml: string, rawUrl: string, origin: string): string {
  const parsed = new URL(rawUrl, 'http://localhost')
  const rawUniverse = parsed.searchParams.get('universe') ?? ''
  const rawPeriod = parsed.searchParams.get('period') ?? ''

  const universe: Universe = rawUniverse && isUniverse(rawUniverse) ? rawUniverse : DEFAULT_OG_UNIVERSE
  const period: Period = rawPeriod && isPeriod(rawPeriod) ? rawPeriod : DEFAULT_OG_PERIOD
  const info = universeInfo(universe)

  const title = period === '1d' ? `MarketMap · ${info.title}` : `MarketMap · ${info.title} (${PERIOD_TITLES[period]})`
  const description = `Mapa de calor ao vivo de ${info.title} — B3 e bolsas globais.`
  const pageUrl = `${origin}${parsed.pathname}${parsed.search}`
  const imageUrl = `${origin}/api/embed/heatmap.png?universe=${encodeURIComponent(universe)}&period=${encodeURIComponent(period)}&width=${OG_IMAGE_WIDTH}&height=${OG_IMAGE_HEIGHT}`

  const metaTags = [
    `<meta name="description" content="${escapeHtmlAttr(description)}" />`,
    `<meta name="theme-color" content="#30cc5a" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="MarketMap" />`,
    `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`,
    `<meta property="og:description" content="${escapeHtmlAttr(description)}" />`,
    `<meta property="og:url" content="${escapeHtmlAttr(pageUrl)}" />`,
    `<meta property="og:image" content="${escapeHtmlAttr(imageUrl)}" />`,
    `<meta property="og:image:type" content="image/png" />`,
    `<meta property="og:image:width" content="${OG_IMAGE_WIDTH}" />`,
    `<meta property="og:image:height" content="${OG_IMAGE_HEIGHT}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`,
    `<meta name="twitter:image" content="${escapeHtmlAttr(imageUrl)}" />`,
  ].join('\n    ')

  const withTitle = indexHtml.replace(/<title>.*?<\/title>/i, `<title>${escapeHtmlAttr(title)}</title>`)
  return withTitle.replace(/<\/head>/i, `    ${metaTags}\n  </head>`)
}
