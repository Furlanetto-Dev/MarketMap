import { useMemo, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { changeFor } from '@hypeinvest/contracts/heatmap'
import type { Period } from '@hypeinvest/contracts/heatmap'
import { track } from '@/shared/api/analytics'
import { colorForChange } from '@/features/heatmap/colors'
import type { LaidOutNode } from '@/features/heatmap/treemap-layout'
import type { Size } from '@/shared/hooks/useElementSize'
import type { Point, View } from '@/features/heatmap/zoom'

const MINIMAP_WIDTH = 168
const MIN_VISIBLE_PX = 0.4

function isVisibleAtMinimapScale(leaf: LaidOutNode, ratio: number): boolean {
  return (leaf.x1 - leaf.x0) * ratio >= MIN_VISIBLE_PX && (leaf.y1 - leaf.y0) * ratio >= MIN_VISIBLE_PX
}

type MinimapProps = {
  baseLayout: LaidOutNode
  size: Size
  view: View
  period: Period
  onCenterOn: (contentPoint: Point) => void
}

export function Minimap({ baseLayout, size, view, period, onCenterOn }: MinimapProps) {
  const ratio = MINIMAP_WIDTH / size.width
  const height = size.height * ratio
  const pressedRef = useRef(false)

  const tiles = useMemo(
    () =>
      baseLayout.leaves().map((leaf) => {
        const stock = leaf.data.stock
        if (!stock || !isVisibleAtMinimapScale(leaf, ratio)) return null
        return (
          <rect
            key={leaf.data.id}
            x={leaf.x0 * ratio}
            y={leaf.y0 * ratio}
            width={Math.max(0, (leaf.x1 - leaf.x0) * ratio)}
            height={Math.max(0, (leaf.y1 - leaf.y0) * ratio)}
            fill={colorForChange(changeFor(stock, period), period)}
          />
        )
      }),
    [baseLayout, ratio, period],
  )

  function centerAt(event: ReactPointerEvent<SVGSVGElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    onCenterOn({ x: (event.clientX - bounds.left) / ratio, y: (event.clientY - bounds.top) / ratio })
  }

  return (
    <svg
      role="img"
      aria-label="Minimapa: clique para ir até um ponto do mapa"
      width={MINIMAP_WIDTH}
      height={height}
      className="absolute bottom-2 left-2 z-[5] cursor-pointer touch-none rounded border border-line bg-surface/90 shadow-lg"
      onPointerDown={(event) => {
        track('minimap_used')
        centerAt(event)
        pressedRef.current = true
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={(event) => {
        if (pressedRef.current) centerAt(event)
      }}
      onPointerUp={() => {
        pressedRef.current = false
      }}
      onPointerCancel={() => {
        pressedRef.current = false
      }}
    >
      {tiles}
      <rect
        x={(view.offsetX / view.scale) * ratio}
        y={(view.offsetY / view.scale) * ratio}
        width={(size.width / view.scale) * ratio}
        height={(size.height / view.scale) * ratio}
        fill="rgb(255 255 255 / 0.12)"
        stroke="white"
        strokeWidth={1.5}
      />
    </svg>
  )
}
