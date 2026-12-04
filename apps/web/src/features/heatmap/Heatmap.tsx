import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent, Ref } from 'react'
import { changeFor, weightedChangePercent } from '@hypeinvest/contracts/heatmap'
import type { HeatmapSnapshot, HeatmapStock, Period } from '@hypeinvest/contracts/heatmap'
import { universeInfo } from '@hypeinvest/contracts/universes'
import type { Currency } from '@hypeinvest/contracts/universes'
import { setAnalyticsContext, track } from '@/shared/api/analytics'
import { colorForChange } from '@/features/heatmap/colors'
import { formatChange, formatDate, formatMarketCap, formatPrice, formatWeight } from '@/shared/format'
import { Minimap } from '@/features/heatmap/Minimap'
import { PERIOD_DESCRIPTIONS } from '@/features/heatmap/periods'
import { ShortcutHelp } from '@/shared/ui/ShortcutHelp'
import { hasRoomForSectorHeader, layoutHeatmap, rectStyle } from '@/features/heatmap/treemap-layout'
import type { LaidOutNode } from '@/features/heatmap/treemap-layout'
import { useElementSize } from '@/shared/hooks/useElementSize'
import { useWheelZoom } from '@/features/heatmap/useWheelZoom'
import type { Point, View } from '@/features/heatmap/zoom'

const MIN_LABEL_FONT_PX = 9
const MAX_LABEL_FONT_PX = 26
const MAX_ZOOMED_LABEL_FONT_PX = 44
const MIN_TILE_WIDTH_FOR_LABEL = 28
const TOOLTIP_WIDTH = 248
const TOOLTIP_ESTIMATED_HEIGHT = 170
const TOOLTIP_OFFSET = 14
const ZOOM_STEP = 1.6
const PAN_STEP_VIEWPORT_FRACTION = 0.2
const FOCUS_VIEWPORT_FRACTION = 0.22
const SPOTLIGHT_MS = 2_800
const HOVER_INTEREST_MS = 700
const ZOOM_SETTLE_MS = 1_200
const REPORTED_SCALE_DECIMALS = 100
const MIN_RENDERED_TILE_PX = 0.5
const OFFSCREEN_MARGIN_PX = 160

export type FocusRequest = { ticker: string; id: number }

export type HeatmapHandle = {
  zoomIn(): void
  zoomOut(): void
  reset(): void
  pan(direction: Point): void
  isZoomed(): boolean
}

type Hover = { ticker: string; x: number; y: number }

type Spotlight = { ticker: string; id: number }

type HeatmapProps = {
  snapshot: HeatmapSnapshot
  period: Period
  zoomedSector: string | null
  focusRequest: FocusRequest | null
  compact: boolean
  helpOpen: boolean
  onToggleHelp: () => void
  onZoomSector: (sector: string | null) => void
  onSelectStock: (ticker: string) => void
  ref?: Ref<HeatmapHandle>
}

function labelFontSize(width: number, height: number, maxFontPx: number): number {
  return Math.min(maxFontPx, width / 4.2, height / 2.4)
}

function maxLabelFontPx(scale: number, sectorZoomed: boolean): number {
  if (sectorZoomed) return MAX_ZOOMED_LABEL_FONT_PX
  return Math.min(MAX_ZOOMED_LABEL_FONT_PX, MAX_LABEL_FONT_PX * Math.sqrt(scale))
}

function isWorthRendering(node: LaidOutNode, view: View, viewport: { width: number; height: number }): boolean {
  if (node.x1 - node.x0 < MIN_RENDERED_TILE_PX || node.y1 - node.y0 < MIN_RENDERED_TILE_PX) return false
  return (
    node.x1 >= view.offsetX - OFFSCREEN_MARGIN_PX &&
    node.x0 <= view.offsetX + viewport.width + OFFSCREEN_MARGIN_PX &&
    node.y1 >= view.offsetY - OFFSCREEN_MARGIN_PX &&
    node.y0 <= view.offsetY + viewport.height + OFFSCREEN_MARGIN_PX
  )
}

function isKeyboardActivation(event: ReactMouseEvent): boolean {
  return event.detail === 0
}

function ZoomIcon({ zoomedIn }: { zoomedIn: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3 shrink-0 opacity-0 transition-opacity group-hover:opacity-100">
      <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10.5 10.5 14 14M5 7h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      {!zoomedIn && <path d="M7 5v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}
    </svg>
  )
}

type SectorBoxProps = { node: LaidOutNode; period: Period; zoomedIn: boolean; onZoomSector: (sector: string | null) => void }

function SectorBox({ node, period, zoomedIn, onZoomSector }: SectorBoxProps) {
  const sector = node.data.sector
  if (!sector) return null
  const change = weightedChangePercent(sector.stocks, period)
  return (
    <div className="absolute rounded-sm bg-panel" style={rectStyle(node)}>
      {hasRoomForSectorHeader(node) && (
        <button
          type="button"
          title={zoomedIn ? 'Voltar para todos os setores' : `Ampliar ${sector.name}`}
          className="group flex max-w-full cursor-zoom-in items-center gap-1.5 truncate px-1.5 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted hover:text-ink data-[zoomed=true]:cursor-zoom-out"
          data-zoomed={zoomedIn}
          onClick={(event) => {
            event.stopPropagation()
            onZoomSector(zoomedIn ? null : sector.name)
          }}
        >
          <span className="truncate">{sector.name}</span>
          {change !== null && <span className="tabular-nums">{formatChange(change)}</span>}
          <ZoomIcon zoomedIn={zoomedIn} />
        </button>
      )}
    </div>
  )
}

type StockTileProps = {
  node: LaidOutNode
  period: Period
  maxFontPx: number
  spotlighted: boolean
  onHover: (hover: Hover | null) => void
  onSelectStock: (ticker: string) => void
  wasDragged: () => boolean
}

function StockTile({ node, period, maxFontPx, spotlighted, onHover, onSelectStock, wasDragged }: StockTileProps) {
  const stock = node.data.stock
  if (!stock) return null
  const change = changeFor(stock, period)
  const width = node.x1 - node.x0
  const height = node.y1 - node.y0
  const fontSize = labelFontSize(width, height, maxFontPx)
  const showsLabel = fontSize >= MIN_LABEL_FONT_PX && width >= MIN_TILE_WIDTH_FOR_LABEL
  const showsChange = showsLabel && height >= fontSize * 2.5

  function hoverAt(event: ReactMouseEvent) {
    if (stock && event.buttons === 0) onHover({ ticker: stock.ticker, x: event.clientX, y: event.clientY })
  }

  return (
    <button
      type="button"
      aria-label={`${stock.ticker} ${formatChange(change)}, ver histórico`}
      className="absolute flex cursor-pointer flex-col items-center justify-center overflow-hidden rounded-[2px] leading-tight text-white transition-[background-color] duration-500 ease-out hover:brightness-110 data-[spotlight=true]:z-[3] data-[spotlight=true]:animate-spotlight data-[spotlight=true]:overflow-visible"
      data-spotlight={spotlighted}
      style={{ ...rectStyle(node), backgroundColor: colorForChange(change, period), fontSize }}
      onMouseMove={hoverAt}
      onMouseLeave={() => onHover(null)}
      onClick={(event) => {
        event.stopPropagation()
        onHover(null)
        const keyboard = isKeyboardActivation(event)
        if (!keyboard && wasDragged()) return
        track('stock_opened', { ticker: stock.ticker, method: keyboard ? 'keyboard' : 'click' })
        onSelectStock(stock.ticker)
      }}
    >
      {showsLabel && <span className="font-semibold">{stock.ticker}</span>}
      {showsChange && <span className="text-[0.8em] tabular-nums opacity-90">{formatChange(change)}</span>}
    </button>
  )
}

function tooltipPosition({ x, y }: Hover) {
  const fitsRight = x + TOOLTIP_OFFSET + TOOLTIP_WIDTH <= window.innerWidth
  const fitsBelow = y + TOOLTIP_OFFSET + TOOLTIP_ESTIMATED_HEIGHT <= window.innerHeight
  return {
    left: fitsRight ? x + TOOLTIP_OFFSET : Math.max(0, x - TOOLTIP_OFFSET - TOOLTIP_WIDTH),
    top: fitsBelow ? y + TOOLTIP_OFFSET : Math.max(0, y - TOOLTIP_OFFSET - TOOLTIP_ESTIMATED_HEIGHT),
  }
}

function changeCaption(stock: HeatmapStock, period: Period): string {
  const baseDate = stock.changes[period]?.baseDate
  return baseDate ? `desde ${formatDate(baseDate)}` : PERIOD_DESCRIPTIONS[period]
}

type StockTooltipProps = { stock: HeatmapStock; sectorName: string; period: Period; currency: Currency; hover: Hover }

function StockTooltip({ stock, sectorName, period, currency, hover }: StockTooltipProps) {
  const change = changeFor(stock, period)
  return (
    <div
      className="pointer-events-none fixed z-10 rounded-md border border-line bg-panel/95 p-3 text-sm shadow-xl backdrop-blur"
      style={{ ...tooltipPosition(hover), width: TOOLTIP_WIDTH }}
    >
      <div className="flex items-center gap-2">
        {stock.logoUrl && (
          <img
            src={stock.logoUrl}
            alt=""
            className="size-7 shrink-0 rounded bg-white/90 p-0.5"
            onError={(event) => {
              event.currentTarget.style.display = 'none'
            }}
          />
        )}
        <div className="min-w-0">
          <div className="font-semibold">{stock.ticker}</div>
          <div className="truncate text-xs text-ink-muted">{stock.name}</div>
        </div>
      </div>
      <dl className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 tabular-nums">
        <dt className="text-ink-muted">Preço</dt>
        <dd className="text-right">{formatPrice(stock.price, stock.currency ?? currency)}</dd>
        <dt className="text-ink-muted">Variação</dt>
        <dd className="text-right">
          <span className="rounded px-1.5 py-px font-semibold text-white" style={{ backgroundColor: colorForChange(change, period) }}>
            {formatChange(change)}
          </span>
          <div className="mt-0.5 text-[11px] text-ink-muted">{changeCaption(stock, period)}</div>
        </dd>
        {stock.indexWeight !== null && (
          <>
            <dt className="text-ink-muted">Peso no Ibovespa</dt>
            <dd className="text-right">{formatWeight(stock.indexWeight)}</dd>
          </>
        )}
        {stock.marketCap !== null && (
          <>
            <dt className="text-ink-muted">Valor de mercado</dt>
            <dd className="text-right">{formatMarketCap(stock.marketCap, stock.marketCapCurrency ?? currency)}</dd>
          </>
        )}
        <dt className="text-ink-muted">Setor</dt>
        <dd className="truncate text-right">{sectorName}</dd>
      </dl>
      <div className="mt-2 text-[11px] text-ink-muted">Clique para ver o histórico</div>
    </div>
  )
}

type ZoomControlsProps = {
  scale: number
  canZoomIn: boolean
  canZoomOut: boolean
  helpOpen: boolean
  onZoomIn: () => void
  onZoomOut: () => void
  onReset: () => void
  onToggleHelp: () => void
}

const ICON_BUTTON_CLASS =
  'grid size-7 place-items-center rounded text-ink-muted hover:bg-line hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent aria-pressed:bg-line aria-pressed:text-ink'

function ZoomControls({ scale, canZoomIn, canZoomOut, helpOpen, onZoomIn, onZoomOut, onReset, onToggleHelp }: ZoomControlsProps) {
  return (
    <div className="absolute right-2 bottom-2 z-[5] flex items-center gap-0.5 rounded-md border border-line bg-panel/90 p-0.5 text-xs shadow-lg backdrop-blur">
      <button type="button" aria-label="Diminuir zoom (−)" title="Diminuir zoom (−)" className={ICON_BUTTON_CLASS} disabled={!canZoomOut} onClick={onZoomOut}>
        −
      </button>
      <button
        type="button"
        aria-label="Voltar ao zoom normal (0)"
        title="Voltar ao zoom normal (0)"
        className="min-w-12 rounded px-1.5 py-1 font-semibold tabular-nums text-ink-muted hover:bg-line hover:text-ink disabled:hover:bg-transparent"
        disabled={!canZoomOut}
        onClick={onReset}
      >
        {Math.round(scale * 100)}%
      </button>
      <button type="button" aria-label="Aumentar zoom (+)" title="Aumentar zoom (+)" className={ICON_BUTTON_CLASS} disabled={!canZoomIn} onClick={onZoomIn}>
        +
      </button>
      <span className="mx-0.5 h-4 w-px bg-line" aria-hidden="true" />
      <button type="button" aria-label="Atalhos (?)" title="Atalhos (?)" aria-pressed={helpOpen} className={ICON_BUTTON_CLASS} onClick={onToggleHelp}>
        ?
      </button>
    </div>
  )
}

export function Heatmap({
  snapshot,
  period,
  zoomedSector,
  focusRequest,
  compact,
  helpOpen,
  onToggleHelp,
  onZoomSector,
  onSelectStock,
  ref,
}: HeatmapProps) {
  const [containerRef, size] = useElementSize<HTMLDivElement>()
  const [hover, setHover] = useState<Hover | null>(null)
  const [spotlight, setSpotlight] = useState<Spotlight | null>(null)
  const handledFocusRef = useRef<number | null>(null)
  const { view, zoomBy, moveCameraBy, reset, centerOn, focusOn, isZoomed, wasDragged, lastInput, canZoomIn, canZoomOut } = useWheelZoom(containerRef, size, {
    maxScale: universeInfo(snapshot.universe).maxZoom,
    resetKey: `${snapshot.universe}|${zoomedSector ?? ''}`,
  })

  const visibleSectors = useMemo(
    () => (zoomedSector ? snapshot.sectors.filter((sector) => sector.name === zoomedSector) : snapshot.sectors),
    [snapshot, zoomedSector],
  )

  const hasSize = size.width > 0 && size.height > 0

  const baseLayout = useMemo(() => (hasSize ? layoutHeatmap(visibleSectors, size) : null), [hasSize, visibleSectors, size])

  const layout = useMemo(
    () => (hasSize && view.scale !== 1 ? layoutHeatmap(visibleSectors, { width: size.width * view.scale, height: size.height * view.scale }) : baseLayout),
    [hasSize, visibleSectors, size, view.scale, baseLayout],
  )

  useImperativeHandle(
    ref,
    () => ({
      zoomIn: () => zoomBy(ZOOM_STEP, 'keyboard'),
      zoomOut: () => zoomBy(1 / ZOOM_STEP, 'keyboard'),
      reset: () => reset('keyboard'),
      pan: (direction) =>
        moveCameraBy({ x: direction.x * size.width * PAN_STEP_VIEWPORT_FRACTION, y: direction.y * size.height * PAN_STEP_VIEWPORT_FRACTION }, 'keyboard'),
      isZoomed,
    }),
    [zoomBy, reset, moveCameraBy, isZoomed, size],
  )

  useEffect(() => {
    if (!focusRequest || !baseLayout || handledFocusRef.current === focusRequest.id) return
    const leaf = baseLayout.leaves().find((node) => node.data.stock?.ticker === focusRequest.ticker)
    if (!leaf) return
    handledFocusRef.current = focusRequest.id
    focusOn(leaf, FOCUS_VIEWPORT_FRACTION)
    setSpotlight({ ticker: focusRequest.ticker, id: focusRequest.id })
  }, [focusRequest, baseLayout, focusOn])

  useEffect(() => {
    if (!spotlight) return
    const timer = setTimeout(() => setSpotlight(null), SPOTLIGHT_MS)
    return () => clearTimeout(timer)
  }, [spotlight])

  const hoveredTicker = hover?.ticker ?? null
  useEffect(() => {
    if (!hoveredTicker) return
    const timer = setTimeout(() => track('stock_hovered', { ticker: hoveredTicker }), HOVER_INTEREST_MS)
    return () => clearTimeout(timer)
  }, [hoveredTicker])

  const reportedScaleRef = useRef(1)
  useEffect(() => {
    setAnalyticsContext({ zoom: view.scale })
    const timer = setTimeout(() => {
      const scale = Math.round(view.scale * REPORTED_SCALE_DECIMALS) / REPORTED_SCALE_DECIMALS
      if (scale === reportedScaleRef.current) return
      reportedScaleRef.current = scale
      track('zoom_changed', { scale, method: lastInput() })
    }, ZOOM_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [view.scale, lastInput])

  const sectorZoomed = zoomedSector !== null
  const maxFontPx = maxLabelFontPx(view.scale, sectorZoomed)
  const spotlightTicker = spotlight?.ticker ?? null

  const boxes = useMemo(
    () =>
      (layout?.children ?? []).map((node) => (
        <SectorBox key={node.data.id} node={node} period={period} zoomedIn={sectorZoomed} onZoomSector={onZoomSector} />
      )),
    [layout, period, sectorZoomed, onZoomSector],
  )

  const tiles = useMemo(
    () =>
      (layout?.leaves() ?? [])
        .filter((node) => isWorthRendering(node, view, size))
        .map((node) => (
        <StockTile
          key={node.data.id}
          node={node}
          period={period}
          maxFontPx={maxFontPx}
          spotlighted={node.data.stock?.ticker === spotlightTicker}
          onHover={setHover}
          onSelectStock={onSelectStock}
          wasDragged={wasDragged}
        />
      )),
    [layout, view, size, period, maxFontPx, spotlightTicker, onSelectStock, wasDragged],
  )

  const hoveredLeaf = hover ? layout?.leaves().find((node) => node.data.stock?.ticker === hover.ticker) : undefined
  const zoomedIn = view.scale > 1

  return (
    <div className="relative h-full w-full">
      <div
        ref={containerRef}
        className="absolute inset-0 touch-none overflow-hidden select-none data-[zoomed=true]:cursor-grab data-[zoomed=true]:active:cursor-grabbing"
        data-zoomed={zoomedIn}
        onClick={() => setHover(null)}
      >
        <div className="absolute inset-0" style={{ transform: `translate(${-view.offsetX}px, ${-view.offsetY}px)` }}>
          {boxes}
          {tiles}
        </div>
      </div>
      {!compact && zoomedIn && baseLayout && <Minimap baseLayout={baseLayout} size={size} view={view} period={period} onCenterOn={centerOn} />}
      {!compact && helpOpen && <ShortcutHelp />}
      {!compact && (
        <ZoomControls
          scale={view.scale}
          canZoomIn={canZoomIn}
          canZoomOut={canZoomOut}
          helpOpen={helpOpen}
          onZoomIn={() => zoomBy(ZOOM_STEP, 'button')}
          onZoomOut={() => zoomBy(1 / ZOOM_STEP, 'button')}
          onReset={() => reset('button')}
          onToggleHelp={onToggleHelp}
        />
      )}
      {hover && hoveredLeaf?.data.stock && (
        <StockTooltip
          stock={hoveredLeaf.data.stock}
          sectorName={hoveredLeaf.parent?.data.sector?.name ?? ''}
          period={period}
          currency={snapshot.currency}
          hover={hover}
        />
      )}
    </div>
  )
}
