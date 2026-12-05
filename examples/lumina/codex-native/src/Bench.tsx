import { forwardRef, useCallback, useImperativeHandle, useLayoutEffect, useRef } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import type { BenchStats, BenchTool, Element, ElementKind, HitSample, TraceResult, Vec } from './model'
import { traceScene } from './optics'
import { batchBeams, DESIGN_HEIGHT, DESIGN_WIDTH, drawBench, handleOf, isOver } from './benchDraw'
import type { BeamBatch, BenchView } from './benchDraw'

export interface BenchHandle {
  resetView: () => void
  zoomBy: (factor: number) => void
  saveImage: () => void
  clearMeasure: () => void
}

interface BenchProps {
  elements: Element[]
  selectedId: string | null
  tool: BenchTool
  measure: boolean
  bounceLimit: number
  onSelect: (id: string | null) => void
  onEditStart: () => void
  onChange: (id: string, patch: Partial<Element>) => void
  onAdd: (kind: ElementKind, point: Vec) => void
  onZoomChange: (zoom: number) => void
  onStats: (stats: BenchStats) => void
  onMeasure: (hit: HitSample | null) => void
}

type Drag = { pointer: number; start: Vec; moved: boolean } & (
  { mode: 'pan'; camera: Vec } |
  { mode: 'move' | 'rotate'; element: Element; startAngle: number }
)

const distanceSquared = (a: Vec, b: Vec) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2
const angleAround = (p: Vec, center: Vec) => Math.atan2(p.y - center.y, p.x - center.x) * 180 / Math.PI
const normalized = (angle: number) => ((angle % 360) + 360) % 360
const EMPTY_TRACE: TraceResult = { segments: [], hits: [], emitted: 0, truncated: false }

function nearestHit(hits: HitSample[], p: Vec, radius: number, previous?: HitSample): HitSample | null {
  let nearest: HitSample | null = null
  let best = Infinity
  const limit = radius ** 2
  for (const hit of hits) {
    if (previous && hit.objectId !== previous.objectId) continue
    const distance = distanceSquared(hit.point, p)
    if (distance > limit) continue
    const spectralBias = previous ? Math.abs(hit.wavelength - previous.wavelength) * .25 : Math.abs(hit.wavelength - 550) * .0005
    const score = distance + spectralBias - hit.power * .01
    if (score < best) {
      best = score
      nearest = hit
    }
  }
  return nearest
}

export const Bench = forwardRef<BenchHandle, BenchProps>(function Bench(props, ref) {
  const live = useRef(props)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const context = useRef<CanvasRenderingContext2D | null>(null)
  const size = useRef({ width: 1, height: 1 })
  const camera = useRef({ x: DESIGN_WIDTH / 2, y: DESIGN_HEIGHT / 2, zoom: 1 })
  const frame = useRef<number | null>(null)
  const drag = useRef<Drag | null>(null)
  const trace = useRef(EMPTY_TRACE)
  const traceKey = useRef({ elements: null as Element[] | null, measure: false, bounceLimit: 0 })
  const beams = useRef<BeamBatch[]>([])
  const hot = useRef<HitSample | null>(null)
  const locked = useRef<HitSample | null>(null)

  const viewOf = useCallback((): BenchView => {
    const { width, height } = size.current
    const fit = Math.min(width / DESIGN_WIDTH, height / DESIGN_HEIGHT)
    const { x, y, zoom } = camera.current
    const scale = Math.max(.001, fit * zoom)
    return { width, height, dpr: window.devicePixelRatio || 1, scale, x: width / 2 - x * scale, y: height / 2 - y * scale }
  }, [])

  const worldAt = useCallback((p: Vec): Vec => {
    const { scale, x, y } = viewOf()
    return { x: (p.x - x) / scale, y: (p.y - y) / scale }
  }, [viewOf])

  const publishHit = useCallback((hit: HitSample | null) => {
    if (hot.current === hit) return
    hot.current = hit
    live.current.onMeasure(hit)
  }, [])

  const paint = useCallback(() => {
    frame.current = null
    const canvas = canvasRef.current
    const ctx = context.current
    if (!canvas || !ctx) return
    const { elements, selectedId, measure, bounceLimit, onStats } = live.current
    const view = viewOf()
    const pixelW = Math.max(1, Math.round(view.width * view.dpr))
    const pixelH = Math.max(1, Math.round(view.height * view.dpr))
    if (canvas.width !== pixelW) canvas.width = pixelW
    if (canvas.height !== pixelH) canvas.height = pixelH
    if (elements !== traceKey.current.elements || measure !== traceKey.current.measure || bounceLimit !== traceKey.current.bounceLimit) {
      const bounds = { left: -2200, top: -1700, right: 3240, bottom: 2330 }
      trace.current = traceScene(elements, { bounds, collectHits: measure, maxBounces: bounceLimit })
      traceKey.current = { elements, measure, bounceLimit }
      beams.current = batchBeams(trace.current.segments)
      onStats({ emitted: trace.current.emitted, segments: trace.current.segments.length, truncated: trace.current.truncated })
      const selectedHit = locked.current
      locked.current = selectedHit && measure
        ? nearestHit(trace.current.hits, selectedHit.point, 65 / view.scale, selectedHit)
        : null
      publishHit(locked.current)
    }
    drawBench(ctx, view, elements, beams.current, selectedId, measure ? hot.current : null)
  }, [publishHit, viewOf])

  const schedule = useCallback(() => {
    if (frame.current === null) frame.current = requestAnimationFrame(paint)
  }, [paint])

  const zoomAt = useCallback((factor: number, anchor?: Vec) => {
    const view = viewOf()
    const point = anchor ?? { x: view.width / 2, y: view.height / 2 }
    const before = worldAt(point)
    camera.current.zoom = Math.min(5, Math.max(.4, camera.current.zoom * factor))
    const after = worldAt(point)
    camera.current.x += before.x - after.x
    camera.current.y += before.y - after.y
    live.current.onZoomChange(camera.current.zoom)
    schedule()
  }, [schedule, viewOf, worldAt])

  useImperativeHandle(ref, () => ({
    resetView() {
      camera.current = { x: DESIGN_WIDTH / 2, y: DESIGN_HEIGHT / 2, zoom: 1 }
      locked.current = null
      publishHit(null)
      live.current.onZoomChange(1)
      schedule()
    },
    zoomBy: zoomAt,
    clearMeasure() {
      locked.current = null
      publishHit(null)
      schedule()
    },
    saveImage() {
      const canvas = canvasRef.current
      if (frame.current !== null) {
        cancelAnimationFrame(frame.current)
        paint()
      }
      canvas?.toBlob((blob) => {
        if (!blob) return
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = 'lumina-光学实验.png'
        link.click()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      }, 'image/png')
    },
  }), [paint, publishHit, schedule, zoomAt])

  useLayoutEffect(() => {
    const previous = live.current
    live.current = props
    if (previous.elements !== props.elements || previous.measure !== props.measure ||
        previous.bounceLimit !== props.bounceLimit || previous.selectedId !== props.selectedId) schedule()
  }, [props, schedule])

  useLayoutEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    context.current = canvas.getContext('2d', { alpha: false })
    const resize = () => {
      size.current = { width: canvas.clientWidth, height: canvas.clientHeight }
      schedule()
    }
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = canvas.getBoundingClientRect()
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1)
      zoomAt(Math.exp(-delta * .0014), { x: event.clientX - rect.left, y: event.clientY - rect.top })
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    resize()
    window.addEventListener('resize', resize)
    canvas.addEventListener('wheel', wheel, { passive: false })
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
      canvas.removeEventListener('wheel', wheel)
      if (frame.current !== null) cancelAnimationFrame(frame.current)
      frame.current = null
    }
  }, [schedule, zoomAt])

  const position = (event: ReactPointerEvent<HTMLCanvasElement>): Vec => {
    const rect = event.currentTarget.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (drag.current || (event.button !== 0 && event.button !== 1)) return
    const { tool, elements, selectedId, measure, onSelect, onAdd } = live.current
    const start = position(event)
    const world = worldAt(start)
    const { scale } = viewOf()
    const element = elements.find((item) => item.id === selectedId)
    const pan = tool === 'pan' || event.button === 1
    if (pan) {
      event.preventDefault()
      const { x, y } = camera.current
      drag.current = { mode: 'pan', pointer: event.pointerId, start, moved: false, camera: { x, y } }
    } else if (tool !== 'select') {
      locked.current = null
      publishHit(null)
      onAdd(tool, { x: Math.round(world.x), y: Math.round(world.y) })
      return
    } else if (element && distanceSquared(handleOf(element, scale), world) < (13 / scale) ** 2) {
      drag.current = { mode: 'rotate', pointer: event.pointerId, start, moved: false, element, startAngle: angleAround(world, element) }
    } else {
      if (measure) {
        locked.current = nearestHit(trace.current.hits, world, 13 / scale)
        publishHit(locked.current)
        schedule()
        if (locked.current) return
      }
      const target = [...elements].reverse().find((item) => isOver(world, item, 7 / scale))
      onSelect(target?.id ?? null)
      if (!target) return
      drag.current = { mode: 'move', pointer: event.pointerId, start, moved: false, element: target, startAngle: 0 }
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.style.cursor = 'grabbing'
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const current = drag.current
    const point = position(event)
    const world = worldAt(point)
    const { scale } = viewOf()
    const { tool, elements, selectedId, measure, onEditStart, onChange } = live.current
    if (current?.pointer === event.pointerId) {
      if (!current.moved && distanceSquared(current.start, point) < 4) return
      if (!current.moved && current.mode !== 'pan') onEditStart()
      current.moved = true
      const dx = (point.x - current.start.x) / scale
      const dy = (point.y - current.start.y) / scale
      if (current.mode === 'pan') {
        camera.current.x = Math.min(2500, Math.max(-1400, current.camera.x - dx))
        camera.current.y = Math.min(1780, Math.max(-1150, current.camera.y - dy))
        schedule()
      } else if (current.mode === 'move') {
        onChange(current.element.id, { x: current.element.x + dx, y: current.element.y + dy })
      } else {
        const delta = angleAround(world, current.element) - current.startAngle
        const angle = normalized(current.element.angle + delta)
        const snapped = event.shiftKey ? normalized(Math.round(angle / 15) * 15) : angle
        onChange(current.element.id, { angle: snapped })
      }
      return
    }
    if (current) return
    if (tool !== 'select') {
      event.currentTarget.style.cursor = tool === 'pan' ? 'grab' : 'crosshair'
      return
    }
    const element = elements.find((item) => item.id === selectedId)
    if (element && distanceSquared(handleOf(element, scale), world) < (13 / scale) ** 2) {
      event.currentTarget.style.cursor = 'grab'
      return
    }
    const reading = measure ? nearestHit(trace.current.hits, world, 13 / scale) : null
    if (measure && !locked.current && reading !== hot.current) {
      publishHit(reading)
      schedule()
    }
    event.currentTarget.style.cursor = reading ? 'crosshair' : elements.some((item) => isOver(world, item, 7 / scale)) ? 'move' : 'default'
  }

  const finish = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (drag.current?.pointer !== event.pointerId) return
    drag.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    event.currentTarget.style.removeProperty('cursor')
  }

  return <canvas
    className="optics-canvas"
    ref={canvasRef}
    aria-label="光学实验画布。拖动元件移动，拖动圆形手柄旋转。"
    style={{ position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%', touchAction: 'none',
      cursor: props.tool === 'pan' ? 'grab' : props.tool === 'select' ? 'default' : 'crosshair' }}
    onPointerDown={onPointerDown}
    onPointerMove={onPointerMove}
    onPointerUp={finish}
    onPointerCancel={finish}
    onLostPointerCapture={finish}
    onPointerLeave={() => {
      if (!locked.current && hot.current) {
        publishHit(null)
        schedule()
      }
    }}
  />
})
