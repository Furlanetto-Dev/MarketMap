export type Rect = {
  x: number
  y: number
  width: number
  height: number
}

export type WeightedItem<T> = {
  item: T
  value: number
}

export type LaidOutRect<T> = Rect & {
  item: T
  value: number
}

function worstAspectRatio(rowAreas: number[], sumArea: number, sideLength: number): number {
  if (rowAreas.length === 0 || sumArea <= 0 || sideLength <= 0) return Infinity
  const maxArea = rowAreas[0]!
  const minArea = rowAreas[rowAreas.length - 1]!
  const sideSq = sideLength * sideLength
  const sumSq = sumArea * sumArea
  return Math.max((sideSq * maxArea) / sumSq, sumSq / (sideSq * minArea))
}

export function insetRect(rect: Rect, top: number, right: number, bottom: number, left: number): Rect {
  return {
    x: rect.x + left,
    y: rect.y + top,
    width: Math.max(0, rect.width - left - right),
    height: Math.max(0, rect.height - top - bottom),
  }
}

export function squarify<T>(items: readonly WeightedItem<T>[], bounds: Rect, gap = 0): LaidOutRect<T>[] {
  if (bounds.width <= 0 || bounds.height <= 0) return []
  const positive = items.filter((entry) => Number.isFinite(entry.value) && entry.value > 0).sort((a, b) => b.value - a.value)
  if (positive.length === 0) return []

  let remainingTotal = positive.reduce((sum, entry) => sum + entry.value, 0)
  let x = bounds.x
  let y = bounds.y
  let width = bounds.width
  let height = bounds.height
  let index = 0
  const output: LaidOutRect<T>[] = []

  while (index < positive.length && width > 0 && height > 0 && remainingTotal > 0) {
    const scale = (width * height) / remainingTotal
    const shortSide = Math.min(width, height)
    const row: WeightedItem<T>[] = []
    const rowAreas: number[] = []
    let rowAreaSum = 0
    let rowValueSum = 0

    while (index < positive.length) {
      const candidate = positive[index]!
      const candidateArea = candidate.value * scale
      const currentWorst = worstAspectRatio(rowAreas, rowAreaSum, shortSide)
      const nextWorst = worstAspectRatio([...rowAreas, candidateArea], rowAreaSum + candidateArea, shortSide)

      if (row.length === 0 || nextWorst <= currentWorst) {
        row.push(candidate)
        rowAreas.push(candidateArea)
        rowAreaSum += candidateArea
        rowValueSum += candidate.value
        index++
      } else {
        break
      }
    }

    if (width >= height) {
      const stripWidth = rowAreaSum / height
      let cursorY = y
      for (let i = 0; i < row.length; i++) {
        const entry = row[i]!
        const itemHeight = rowAreas[i]! / stripWidth
        output.push({
          item: entry.item,
          value: entry.value,
          x,
          y: cursorY,
          width: stripWidth,
          height: itemHeight,
        })
        cursorY += itemHeight
      }
      x += stripWidth
      width = Math.max(0, width - stripWidth)
    } else {
      const stripHeight = rowAreaSum / width
      let cursorX = x
      for (let i = 0; i < row.length; i++) {
        const entry = row[i]!
        const itemWidth = rowAreas[i]! / stripHeight
        output.push({
          item: entry.item,
          value: entry.value,
          x: cursorX,
          y,
          width: itemWidth,
          height: stripHeight,
        })
        cursorX += itemWidth
      }
      y += stripHeight
      height = Math.max(0, height - stripHeight)
    }

    remainingTotal -= rowValueSum
  }

  if (gap <= 0) return output
  const halfGap = gap / 2
  return output.map((rect) => ({
    ...rect,
    x: rect.x + halfGap,
    y: rect.y + halfGap,
    width: Math.max(0, rect.width - gap),
    height: Math.max(0, rect.height - gap),
  }))
}
