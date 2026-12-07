import { changeFor, totalSize, universeInfo, weightedChangePercent } from '@hypeinvest/contracts'
import type { HeatmapSector, HeatmapSnapshot, HeatmapStock, Period } from '@hypeinvest/contracts'
import { insetRect, squarify } from '@/modules/markets/embed/treemap-squarify'

export const EMBED_THEMES = ['dark', 'light', 'auto'] as const
export type EmbedTheme = (typeof EMBED_THEMES)[number]

export type RenderHeatmapSvgOptions = {
  period: Period
  theme: EmbedTheme
  width: number
  height: number
}

type Rgb = readonly [number, number, number]

const COLOR_STOPS: ReadonlyArray<readonly [number, Rgb]> = [
  [-1, [246, 53, 56]],
  [-2 / 3, [191, 64, 69]],
  [-1 / 3, [139, 68, 78]],
  [0, [65, 69, 84]],
  [1 / 3, [53, 118, 78]],
  [2 / 3, [47, 158, 79]],
  [1, [48, 204, 90]],
]

const SCALE_LIMIT_PERCENT: Record<Period, number> = {
  '1d': 3,
  '30d': 10,
  ytd: 25,
  '1y': 40,
  all: 300,
}

const PERIOD_LABELS: Record<Period, string> = {
  '1d': '1D',
  '30d': '30D',
  ytd: 'YTD',
  '1y': '1A',
  all: 'Tudo',
}

const HEADER_HEIGHT = 28
const OUTER_PADDING = 2
const SECTOR_GAP = 2
const TILE_GAP = 1
const SECTOR_HEADER_HEIGHT = 14
const MIN_SECTOR_WIDTH_FOR_HEADER = 60
const MIN_SECTOR_HEIGHT_FOR_HEADER = 34
const MISSING_CHANGE_FILL = '#2b2f38'

const BRAZIL_TIMESTAMP_FORMAT = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function round(value: number): string {
  return (Math.round(value * 10) / 10).toString()
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return [from[0] + (to[0] - from[0]) * amount, from[1] + (to[1] - from[1]) * amount, from[2] + (to[2] - from[2]) * amount]
}

function rgbHex([red, green, blue]: Rgb): string {
  const hex = (channel: number) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0')
  return `#${hex(red)}${hex(green)}${hex(blue)}`
}

export function colorForChangeHex(changePercent: number | null, period: Period): string {
  if (changePercent === null) return MISSING_CHANGE_FILL
  const limit = SCALE_LIMIT_PERCENT[period]
  const position = Math.max(-1, Math.min(1, Math.log1p(Math.max(-0.9999, changePercent / 100)) / Math.log1p(limit / 100)))
  for (let index = 1; index < COLOR_STOPS.length; index++) {
    const [upperAt, upperColor] = COLOR_STOPS[index]!
    if (position <= upperAt) {
      const [lowerAt, lowerColor] = COLOR_STOPS[index - 1]!
      return rgbHex(mix(lowerColor, upperColor, (position - lowerAt) / (upperAt - lowerAt)))
    }
  }
  return rgbHex(COLOR_STOPS[COLOR_STOPS.length - 1]![1])
}

function formatPercent(value: number): string {
  const sign = value > 0 ? '+' : ''
  const abs = Math.abs(value)
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2
  return `${sign}${value.toFixed(digits).replace('.', ',')}%`
}

function formatUpdatedAt(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp)
  if (Number.isNaN(parsed.getTime())) return ''
  return `${BRAZIL_TIMESTAMP_FORMAT.format(parsed).replace(',', '')} BRT`
}

function truncateText(text: string, maxPixels: number, charWidth: number): string {
  const maxChars = Math.floor(maxPixels / charWidth)
  if (maxChars <= 0) return ''
  if (text.length <= maxChars) return text
  if (maxChars <= 2) return text.slice(0, maxChars)
  return `${text.slice(0, maxChars - 1)}…`
}

type ThemePalette = {
  bg: string
  surface: string
  border: string
  sectorBg: string
  sectorLabel: string
  text: string
  muted: string
}

const DARK_PALETTE: ThemePalette = {
  bg: '#0d1117',
  surface: '#161b22',
  border: '#30363d',
  sectorBg: '#161b22',
  sectorLabel: '#c9d1d9',
  text: '#f0f6fc',
  muted: '#8b949e',
}

const LIGHT_PALETTE: ThemePalette = {
  bg: '#ffffff',
  surface: '#f6f8fa',
  border: '#d0d7de',
  sectorBg: '#eaeef2',
  sectorLabel: '#24292f',
  text: '#1f2328',
  muted: '#57606a',
}

function paletteRules(palette: ThemePalette): string {
  return `
    .bg { fill: ${palette.bg}; }
    .chrome { fill: ${palette.surface}; }
    .border { stroke: ${palette.border}; fill: none; }
    .sector { fill: ${palette.sectorBg}; }
    .sector-label { fill: ${palette.sectorLabel}; }
    .title { fill: ${palette.text}; }
    .muted { fill: ${palette.muted}; }
  `
}

function themeStyles(theme: EmbedTheme): string {
  const basePalette = theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE
  const darkOverride = theme === 'auto' ? `@media (prefers-color-scheme: dark) { ${paletteRules(DARK_PALETTE)} }` : ''

  return `<style>
    svg { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Helvetica, Arial, 'Liberation Sans', sans-serif; }
    ${paletteRules(basePalette)}
    ${darkOverride}
    .sector-label { font-size: 9px; font-weight: 700; letter-spacing: 0.3px; }
    .title { font-size: 12px; font-weight: 700; }
    .muted { font-size: 10px; }
    .tile-ticker { fill: #ffffff; font-weight: 700; text-anchor: middle; dominant-baseline: central; }
    .tile-change { fill: rgba(255, 255, 255, 0.92); font-weight: 600; text-anchor: middle; dominant-baseline: central; }
  </style>`
}

function renderStockTile(stock: HeatmapStock, rect: { x: number; y: number; width: number; height: number }, period: Period): string {
  const { x, y, width, height } = rect
  if (width < 0.8 || height < 0.8) return ''

  const change = changeFor(stock, period)
  const fill = colorForChangeHex(change, period)
  const parts: string[] = [
    `<rect x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" rx="1" fill="${fill}"/>`,
  ]

  const cx = x + width / 2
  const cy = y + height / 2

  const maxFontForWidth = (width - 6) / (Math.max(3, stock.ticker.length) * 0.68)
  const maxFontForHeight = height * 0.42
  const tickerFont = Math.min(22, maxFontForWidth, maxFontForHeight)

  if (tickerFont >= 6.0 && height >= 11) {
    const changeFont = Math.max(6.0, Math.min(13, tickerFont * 0.72))
    const changeText = change !== null ? formatPercent(change) : ''
    const showChange =
      change !== null &&
      height >= tickerFont + changeFont + 6 &&
      changeText.length * changeFont * 0.62 <= width - 6

    if (showChange) {
      const tickerY = cy - changeFont * 0.54
      const changeY = cy + tickerFont * 0.56
      parts.push(`<text class="tile-ticker" x="${round(cx)}" y="${round(tickerY)}" font-size="${round(tickerFont)}">${escapeXml(stock.ticker)}</text>`)
      parts.push(`<text class="tile-change" x="${round(cx)}" y="${round(changeY)}" font-size="${round(changeFont)}">${escapeXml(changeText)}</text>`)
    } else {
      parts.push(`<text class="tile-ticker" x="${round(cx)}" y="${round(cy)}" font-size="${round(tickerFont)}">${escapeXml(stock.ticker)}</text>`)
    }
  }

  return parts.join('')
}

function renderSector(sector: HeatmapSector, rect: { x: number; y: number; width: number; height: number }, period: Period): string {
  const { x, y, width, height } = rect
  if (width < 1.5 || height < 1.5) return ''

  const showHeader = width >= MIN_SECTOR_WIDTH_FOR_HEADER && height >= MIN_SECTOR_HEIGHT_FOR_HEADER
  const contentRect = insetRect(rect, showHeader ? SECTOR_HEADER_HEIGHT : 0.5, 0.5, 0.5, 0.5)
  const tiles = squarify(
    sector.stocks.map((stock) => ({ item: stock, value: stock.size })),
    contentRect,
    TILE_GAP,
  )

  const parts: string[] = [
    `<rect class="sector" x="${round(x)}" y="${round(y)}" width="${round(width)}" height="${round(height)}" rx="2"/>`,
  ]

  if (showHeader) {
    const sectorChange = weightedChangePercent(sector.stocks, period)
    const changeSuffix = sectorChange !== null && width >= 120 ? ` ${formatPercent(sectorChange)}` : ''
    const availableTitleWidth = width - 8 - changeSuffix.length * 6.0
    const title = truncateText(sector.name.toUpperCase(), availableTitleWidth, 6.2)
    if (title) {
      parts.push(`<text class="sector-label" x="${round(x + 3.5)}" y="${round(y + 10)}">${escapeXml(title)}</text>`)
    }
    if (changeSuffix) {
      const changeColor = sectorChange! > 0 ? '#3fb950' : sectorChange! < 0 ? '#f85149' : '#8b949e'
      parts.push(
        `<text x="${round(x + width - 3.5)}" y="${round(y + 10)}" text-anchor="end" font-size="9" font-weight="700" fill="${changeColor}">${escapeXml(changeSuffix.trim())}</text>`,
      )
    }
  }

  for (const tile of tiles) {
    parts.push(renderStockTile(tile.item, tile, period))
  }

  return parts.join('')
}

export function renderHeatmapSvg(snapshot: HeatmapSnapshot, options: RenderHeatmapSvgOptions): string {
  const { period, theme, width, height } = options
  const info = universeInfo(snapshot.universe)
  const periodLabel = PERIOD_LABELS[period]
  const updatedAt = formatUpdatedAt(snapshot.fetchedAt)

  const mapRect = {
    x: OUTER_PADDING,
    y: HEADER_HEIGHT + OUTER_PADDING,
    width: width - OUTER_PADDING * 2,
    height: height - HEADER_HEIGHT - OUTER_PADDING * 2,
  }

  const laidOutSectors = squarify(
    snapshot.sectors.map((sector) => ({ item: sector, value: totalSize(sector.stocks) })),
    mapRect,
    SECTOR_GAP,
  )

  const headerTitle = `MarketMap · ${info.title}`
  const renderedTitle = truncateText(headerTitle, width - 160, 6.8)

  const sectorsMarkup =
    laidOutSectors.length > 0
      ? laidOutSectors.map((sectorRect) => renderSector(sectorRect.item, sectorRect, period)).join('')
      : `<text class="muted" x="${round(width / 2)}" y="${round(height / 2)}" text-anchor="middle">Sem dados disponíveis para este mercado.</text>`

  const ariaLabel = `MarketMap ${info.title} (${periodLabel})`

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(ariaLabel)}">`,
    `<title>${escapeXml(ariaLabel)}</title>`,
    `<defs><clipPath id="hm-frame"><rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="8"/></clipPath></defs>`,
    themeStyles(theme),
    `<g clip-path="url(#hm-frame)">`,
    `<rect class="bg" x="0" y="0" width="${width}" height="${height}"/>`,
    `<rect class="chrome" x="0" y="0" width="${width}" height="${HEADER_HEIGHT}"/>`,
    `<line class="border" x1="0" y1="${HEADER_HEIGHT}" x2="${width}" y2="${HEADER_HEIGHT}"/>`,
    `<circle cx="13" cy="${round(HEADER_HEIGHT / 2)}" r="3.5" fill="#30cc5a"/>`,
    `<text class="title" x="23" y="${round(HEADER_HEIGHT / 2 + 4)}">${escapeXml(renderedTitle)}</text>`,
    updatedAt ? `<text class="muted" x="${width - 10}" y="${round(HEADER_HEIGHT / 2 + 3.5)}" text-anchor="end">${escapeXml(updatedAt)}</text>` : '',
    sectorsMarkup,
    `</g>`,
    `<rect class="border" x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="8"/>`,
    `</svg>`,
  ].join('')
}
