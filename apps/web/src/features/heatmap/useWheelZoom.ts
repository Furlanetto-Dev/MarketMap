import { useCallback, useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { Size } from '@/shared/hooks/useElementSize'
import { IDENTITY_VIEW, MIN_SCALE, cameraMovedBy, clampedView, interpolatedView, viewCenteredOn, viewFocusing, zoomedAround } from '@/features/heatmap/zoom'
import type { Point, Rect, View } from '@/features/heatmap/zoom'

const WHEEL_ZOOM_SENSITIVITY = 0.0015
const PINCH_ZOOM_SENSITIVITY = 0.01
const WHEEL_LINE_HEIGHT_PX = 16
const DRAG_THRESHOLD_PX = 4
const ANIMATION_MS = 260

type WheelZoomOptions = { maxScale: number; resetKey: string }

export type ZoomInput = 'wheel' | 'trackpad_pinch' | 'scroll_pan' | 'pinch' | 'drag' | 'button' | 'keyboard' | 'minimap' | 'search'

function wheelPixels(delta: number, event: WheelEvent): number {
  return event.deltaMode === WheelEvent.DOM_DELTA_LINE ? delta * WHEEL_LINE_HEIGHT_PX : delta
}

function isHorizontalSwipe(event: WheelEvent): boolean {
  return !event.ctrlKey && Math.abs(event.deltaX) > Math.abs(event.deltaY)
}

function isTrackpadPinch(event: WheelEvent): boolean {
  return event.ctrlKey
}

function easeOutCubic(progress: number): number {
  return 1 - (1 - progress) ** 3
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

export function useWheelZoom(containerRef: RefObject<HTMLElement | null>, size: Size, { maxScale, resetKey }: WheelZoomOptions) {
  const [view, setView] = useState<View>(IDENTITY_VIEW)
  const viewRef = useRef(view)
  const sizeRef = useRef(size)
  const maxScaleRef = useRef(maxScale)
  const draggedRef = useRef(false)
  const lastInputRef = useRef<ZoomInput>('wheel')
  const animationFrameRef = useRef<number | null>(null)

  const commit = useCallback((next: View) => {
    viewRef.current = next
    setView(next)
  }, [])

  const stopAnimation = useCallback(() => {
    if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current)
    animationFrameRef.current = null
  }, [])

  const animateTo = useCallback(
    (target: View) => {
      stopAnimation()
      const from = viewRef.current
      const startedAt = performance.now()
      const step = (now: number) => {
        const progress = Math.min(1, (now - startedAt) / ANIMATION_MS)
        commit(interpolatedView(from, target, easeOutCubic(progress), sizeRef.current, maxScaleRef.current))
        animationFrameRef.current = progress < 1 ? requestAnimationFrame(step) : null
      }
      animationFrameRef.current = requestAnimationFrame(step)
    },
    [commit, stopAnimation],
  )

  useEffect(() => {
    sizeRef.current = size
    maxScaleRef.current = maxScale
    commit(clampedView(viewRef.current, size, maxScale))
  }, [size, maxScale, commit])

  useEffect(() => {
    stopAnimation()
    commit(IDENTITY_VIEW)
  }, [resetKey, commit, stopAnimation])

  useEffect(() => stopAnimation, [stopAnimation])

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const container = element
    const pointers = new Map<number, Point>()
    let pressedAt: Point | null = null

    function localPoint(event: { clientX: number; clientY: number }): Point {
      const bounds = container.getBoundingClientRect()
      return { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
    }

    function moveCamera(delta: Point) {
      commit(cameraMovedBy(viewRef.current, delta, sizeRef.current, maxScaleRef.current))
    }

    function handleWheel(event: WheelEvent) {
      event.preventDefault()
      stopAnimation()
      if (event.shiftKey) {
        lastInputRef.current = 'scroll_pan'
        moveCamera({ x: wheelPixels(event.deltaY || event.deltaX, event), y: 0 })
        return
      }
      if (isHorizontalSwipe(event)) {
        lastInputRef.current = 'scroll_pan'
        moveCamera({ x: wheelPixels(event.deltaX, event), y: 0 })
        return
      }
      lastInputRef.current = isTrackpadPinch(event) ? 'trackpad_pinch' : 'wheel'
      const sensitivity = isTrackpadPinch(event) ? PINCH_ZOOM_SENSITIVITY : WHEEL_ZOOM_SENSITIVITY
      const factor = Math.exp(-wheelPixels(event.deltaY, event) * sensitivity)
      commit(zoomedAround(viewRef.current, factor, localPoint(event), sizeRef.current, maxScaleRef.current))
    }

    function handlePointerDown(event: PointerEvent) {
      if (event.pointerType === 'mouse' && event.button !== 0) return
      stopAnimation()
      const point = localPoint(event)
      pointers.set(event.pointerId, point)
      if (pointers.size === 1) {
        draggedRef.current = false
        pressedAt = point
      }
    }

    function pinchTo(current: Point, previous: Point, other: Point) {
      const factor = distance(current, other) / Math.max(1, distance(previous, other))
      const previousMid = midpoint(previous, other)
      const currentMid = midpoint(current, other)
      const zoomed = zoomedAround(viewRef.current, factor, currentMid, sizeRef.current, maxScaleRef.current)
      commit(cameraMovedBy(zoomed, { x: previousMid.x - currentMid.x, y: previousMid.y - currentMid.y }, sizeRef.current, maxScaleRef.current))
    }

    function isStillAClick(current: Point): boolean {
      return !draggedRef.current && pressedAt !== null && distance(current, pressedAt) < DRAG_THRESHOLD_PX
    }

    function handlePointerMove(event: PointerEvent) {
      const previous = pointers.get(event.pointerId)
      if (!previous) return
      const current = localPoint(event)
      const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1]
      if (!other && isStillAClick(current)) return
      const startsDragging = !draggedRef.current
      draggedRef.current = true
      lastInputRef.current = other ? 'pinch' : 'drag'
      if (other) pinchTo(current, previous, other)
      else moveCamera({ x: previous.x - current.x, y: previous.y - current.y })
      pointers.set(event.pointerId, current)
      if (startsDragging) container.setPointerCapture(event.pointerId)
    }

    function handlePointerEnd(event: PointerEvent) {
      pointers.delete(event.pointerId)
      if (pointers.size === 0) pressedAt = null
    }

    container.addEventListener('wheel', handleWheel, { passive: false })
    container.addEventListener('pointerdown', handlePointerDown)
    container.addEventListener('pointermove', handlePointerMove)
    container.addEventListener('pointerup', handlePointerEnd)
    container.addEventListener('pointercancel', handlePointerEnd)
    return () => {
      container.removeEventListener('wheel', handleWheel)
      container.removeEventListener('pointerdown', handlePointerDown)
      container.removeEventListener('pointermove', handlePointerMove)
      container.removeEventListener('pointerup', handlePointerEnd)
      container.removeEventListener('pointercancel', handlePointerEnd)
    }
  }, [containerRef, commit, stopAnimation])

  const zoomBy = useCallback(
    (factor: number, input: ZoomInput) => {
      lastInputRef.current = input
      const center = { x: sizeRef.current.width / 2, y: sizeRef.current.height / 2 }
      animateTo(zoomedAround(viewRef.current, factor, center, sizeRef.current, maxScaleRef.current))
    },
    [animateTo],
  )

  const moveCameraBy = useCallback(
    (delta: Point, input: ZoomInput) => {
      lastInputRef.current = input
      animateTo(cameraMovedBy(viewRef.current, delta, sizeRef.current, maxScaleRef.current))
    },
    [animateTo],
  )

  const reset = useCallback(
    (input: ZoomInput) => {
      lastInputRef.current = input
      animateTo(IDENTITY_VIEW)
    },
    [animateTo],
  )

  const centerOn = useCallback(
    (contentPoint: Point) => {
      lastInputRef.current = 'minimap'
      stopAnimation()
      commit(viewCenteredOn(contentPoint, viewRef.current.scale, sizeRef.current, maxScaleRef.current))
    },
    [commit, stopAnimation],
  )

  const focusOn = useCallback(
    (rect: Rect, viewportFraction: number) => {
      lastInputRef.current = 'search'
      animateTo(viewFocusing(rect, viewportFraction, sizeRef.current, maxScaleRef.current))
    },
    [animateTo],
  )

  const lastInput = useCallback(() => lastInputRef.current, [])

  const isZoomed = useCallback(() => viewRef.current.scale > MIN_SCALE, [])

  const wasDragged = useCallback(() => draggedRef.current, [])

  return {
    view,
    zoomBy,
    moveCameraBy,
    reset,
    centerOn,
    focusOn,
    isZoomed,
    wasDragged,
    lastInput,
    canZoomIn: view.scale < maxScale,
    canZoomOut: view.scale > MIN_SCALE,
  }
}
