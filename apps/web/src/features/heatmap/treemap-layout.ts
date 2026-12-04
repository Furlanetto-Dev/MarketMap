import { hierarchy, treemap, treemapSquarify } from 'd3-hierarchy'
import type { HierarchyRectangularNode } from 'd3-hierarchy'
import type { HeatmapSector, HeatmapStock } from '@hypeinvest/contracts/heatmap'
import type { Size } from '../../shared/hooks/useElementSize'

const SECTOR_HEADER_HEIGHT = 20
const SECTOR_GAP = 4
const TILE_GAP = 1
const MIN_SECTOR_WIDTH_FOR_HEADER = 70
const MIN_SECTOR_HEIGHT_FOR_HEADER = 48

export type TreeDatum = {
  id: string
  sector?: HeatmapSector
  stock?: HeatmapStock
  children?: TreeDatum[]
}

export type LaidOutNode = HierarchyRectangularNode<TreeDatum>

export function hasRoomForSectorHeader(node: LaidOutNode): boolean {
  return node.x1 - node.x0 >= MIN_SECTOR_WIDTH_FOR_HEADER && node.y1 - node.y0 >= MIN_SECTOR_HEIGHT_FOR_HEADER
}

function isSector(node: LaidOutNode): boolean {
  return node.depth === 1
}

function outerPadding(node: LaidOutNode): number {
  return isSector(node) ? TILE_GAP : 0
}

function topPadding(node: LaidOutNode): number {
  if (!isSector(node)) return 0
  return hasRoomForSectorHeader(node) ? SECTOR_HEADER_HEIGHT : TILE_GAP
}

export function layoutHeatmap(sectors: HeatmapSector[], { width, height }: Size): LaidOutNode {
  const root = hierarchy<TreeDatum>({
    id: 'root',
    children: sectors.map((sector) => ({
      id: `sector:${sector.name}`,
      sector,
      children: sector.stocks.map((stock) => ({ id: stock.ticker, stock })),
    })),
  })
    .sum((datum) => datum.stock?.size ?? 0)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))

  return treemap<TreeDatum>()
    .tile(treemapSquarify)
    .size([width, height])
    .paddingInner((node) => (node.depth === 0 ? SECTOR_GAP : TILE_GAP))
    .paddingOuter(outerPadding)
    .paddingTop(topPadding)(root)
}

export function rectStyle(node: LaidOutNode) {
  return { left: node.x0, top: node.y0, width: node.x1 - node.x0, height: node.y1 - node.y0 }
}
