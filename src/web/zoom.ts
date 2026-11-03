export type View = { scale: number; offsetX: number; offsetY: number }

export type Point = { x: number; y: number }

export type Rect = { x0: number; y0: number; x1: number; y1: number }

type Size = { width: number; height: number }

export const MIN_SCALE = 1

export const IDENTITY_VIEW: View = { scale: MIN_SCALE, offsetX: 0, offsetY: 0 }

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function lerp(from: number, to: number, progress: number): number {
  return from + (to - from) * progress
}

export function clampedView({ scale, offsetX, offsetY }: View, size: Size, maxScale: number): View {
  const clampedScale = clamp(scale, MIN_SCALE, maxScale)
  return {
    scale: clampedScale,
    offsetX: clamp(offsetX, 0, size.width * (clampedScale - 1)),
    offsetY: clamp(offsetY, 0, size.height * (clampedScale - 1)),
  }
}

export function contentPointAt(view: View, viewportPoint: Point): Point {
  return { x: (view.offsetX + viewportPoint.x) / view.scale, y: (view.offsetY + viewportPoint.y) / view.scale }
}

export function zoomedAround(view: View, factor: number, anchor: Point, size: Size, maxScale: number): View {
  const scale = clamp(view.scale * factor, MIN_SCALE, maxScale)
  const content = contentPointAt(view, anchor)
  return clampedView({ scale, offsetX: content.x * scale - anchor.x, offsetY: content.y * scale - anchor.y }, size, maxScale)
}

export function cameraMovedBy(view: View, delta: Point, size: Size, maxScale: number): View {
  return clampedView({ ...view, offsetX: view.offsetX + delta.x, offsetY: view.offsetY + delta.y }, size, maxScale)
}

export function viewCenteredOn(contentCenter: Point, scale: number, size: Size, maxScale: number): View {
  return clampedView(
    { scale, offsetX: contentCenter.x * scale - size.width / 2, offsetY: contentCenter.y * scale - size.height / 2 },
    size,
    maxScale,
  )
}

export function interpolatedView(from: View, to: View, progress: number, size: Size, maxScale: number): View {
  const viewportCenter = { x: size.width / 2, y: size.height / 2 }
  const fromCenter = contentPointAt(from, viewportCenter)
  const toCenter = contentPointAt(to, viewportCenter)
  const scale = from.scale * (to.scale / from.scale) ** progress
  const center = { x: lerp(fromCenter.x, toCenter.x, progress), y: lerp(fromCenter.y, toCenter.y, progress) }
  return viewCenteredOn(center, scale, size, maxScale)
}

export function viewFocusing(rect: Rect, viewportFraction: number, size: Size, maxScale: number): View {
  const width = Math.max(rect.x1 - rect.x0, Number.EPSILON)
  const height = Math.max(rect.y1 - rect.y0, Number.EPSILON)
  const scale = clamp(Math.min((size.width * viewportFraction) / width, (size.height * viewportFraction) / height), MIN_SCALE, maxScale)
  return viewCenteredOn({ x: (rect.x0 + rect.x1) / 2, y: (rect.y0 + rect.y1) / 2 }, scale, size, maxScale)
}
