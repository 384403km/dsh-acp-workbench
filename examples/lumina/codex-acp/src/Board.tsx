import { useLayoutEffect, useRef, type PointerEvent, type RefObject } from 'react'
import { type Bounds, type Element, type Interaction, type Segment, type TraceResult, type Vec } from './model'
import { trace } from './optics'
import { handleAt, hitElement, makeView, paint, viewBounds, worldAt, type Camera, type View } from './paint'

export type Reading = { hit: Interaction | null; spectrum: { wavelength: number; power: number }[]; placed: boolean }
export const EMPTY_READING: Reading = { hit: null, spectrum: [], placed: false }
export type Metrics = { emitted: number; segments: number; truncated: boolean; ms: number }
type Props = {
  canvasRef: RefObject<HTMLCanvasElement | null>
  elements: Element[]
  selected?: string
  camera: Camera
  measuring: boolean
  observing: boolean
  maxBounces: number
  exposure: number
  setCamera: (camera: Camera) => void
  select: (id?: string) => void
  begin: () => void
  move: (id: string, patch: Partial<Element>) => Element[] | undefined
  read: (reading: Reading) => void
  metrics: (metrics: Metrics) => void
}

type Gesture =
  | { kind: 'move'; id: string; dx: number; dy: number; moved: boolean }
  | { kind: 'rotate'; id: string; x: number; y: number; moved: boolean }
  | { kind: 'pan'; startX: number; startY: number; camera: Camera }

const EMPTY_TRACE: TraceResult = { segments: [], interactions: [], emitted: 0, truncated: false }
const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y)

function nearest(hits: Interaction[], target: Vec, radius: number) {
  let candidate: Interaction | null = null
  let limit = radius * radius
  for (const hit of hits) {
    const d = (hit.point.x - target.x) ** 2 + (hit.point.y - target.y) ** 2
    if (d < limit - 1e-8 || (Math.abs(d - limit) <= 1e-8 && candidate && Math.abs(hit.wavelength - 550) < Math.abs(candidate.wavelength - 550))) {
      limit = d
      candidate = hit
    }
  }
  return candidate
}

function spectrum(rays: Segment[], target: Vec, radius: number) {
  const sums = new Map<number, number>()
  const radiusSquared = radius * radius
  for (const { from, to, power, wavelength } of rays) {
    const dx = to.x - from.x, dy = to.y - from.y
    const length = dx * dx + dy * dy
    if (length === 0) continue
    const t = Math.max(0, Math.min(1, ((target.x - from.x) * dx + (target.y - from.y) * dy) / length))
    if ((target.x - (from.x + t * dx)) ** 2 + (target.y - (from.y + t * dy)) ** 2 <= radiusSquared) {
      sums.set(wavelength, (sums.get(wavelength) ?? 0) + power)
    }
  }
  return [...sums].sort((a, b) => a[0] - b[0]).map(([wavelength, power]) => ({ wavelength, power }))
}

export function traceBoard(items: Element[], bounds: Bounds, bounces: number) {
  if (!items.some(item => item.kind === 'source')) return EMPTY_TRACE
  // The world remains optical outside the current window. Include the entire
  // apparatus so a ray can leave the viewport and return via an offscreen mirror.
  const domain = { ...bounds }
  for (const item of items) {
    const radius = item.kind === 'prism' ? item.size :
      item.kind === 'lens' ? item.height + item.thickness :
      item.kind === 'guide' ? Math.hypot(item.length, item.height) / 2 :
      item.kind === 'source' ? item.width / 2 : item.length / 2
    domain.minX = Math.min(domain.minX, item.x - radius - 1)
    domain.maxX = Math.max(domain.maxX, item.x + radius + 1)
    domain.minY = Math.min(domain.minY, item.y - radius - 1)
    domain.maxY = Math.max(domain.maxY, item.y + radius + 1)
  }
  return trace(items, { bounds: domain, maxBounces: bounces, minPower: 0.000012, maxSegments: 14000 })
}

export default function Board(props: Props) {
  const latest = useRef(props)
  const frame = useRef(0)
  const drawRef = useRef<() => void>(() => {})
  const gesture = useRef<Gesture | null>(null)
  const pendingMove = useRef<{ id: string; fields: Partial<Element> } | null>(null)
  const pendingCamera = useRef<Camera | null>(null)
  const lastView = useRef<View | null>(null)
  const lastPaint = useRef<{ result: TraceResult; selected?: string; hit: Interaction | null; probe: Vec | null; exposure: number; observing: boolean } | null>(null)
  const traceCache = useRef<{ result: TraceResult; view: View | null; elements: Element[] | null; bounces: number }>({ result: EMPTY_TRACE, view: null, elements: null, bounces: 0 })
  const target = useRef<{ point: Vec; kind: 'hit' | 'probe' } | null>(null)
  const readKey = useRef('')
  const lastMetric = useRef(0)
  const pendingMetrics = useRef<Metrics | null>(null)
  const size = useRef({ width: 0, height: 0 })
  const schedule = () => {
    if (frame.current) return
    frame.current = requestAnimationFrame(() => { frame.current = 0; drawRef.current() })
  }

  useLayoutEffect(() => {
    latest.current = props
    if (!props.measuring) target.current = null
    schedule()
  }, [props])

  useLayoutEffect(() => {
    drawRef.current = () => {
      let p = latest.current
      const canvas = p.canvasRef.current
      if (!canvas) return
      const { width, height } = size.current
      if (!width || !height) return
      if (pendingMove.current) {
        const { id, fields } = pendingMove.current
        pendingMove.current = null
        p = { ...p, elements: p.move(id, fields) ?? p.elements }
      }
      if (pendingCamera.current) {
        const camera = pendingCamera.current
        pendingCamera.current = null
        p.setCamera(camera)
        p = { ...p, camera }
      }
      const dpr = Math.max(1, window.devicePixelRatio || 1)
      const next = makeView(width, height, dpr, p.camera)
      const last = lastView.current
      const view = last && last.width === next.width && last.height === next.height && last.dpr === dpr &&
        last.scale === next.scale && last.x === next.x && last.y === next.y ? last : next
      lastView.current = view
      const start = performance.now()
      const cache = traceCache.current
      const recalculate = cache.view !== view || cache.elements !== p.elements || cache.bounces !== p.maxBounces
      const result = recalculate ? traceBoard(p.elements, viewBounds(view), p.maxBounces) : cache.result
      if (recalculate) traceCache.current = { result, view, elements: p.elements, bounces: p.maxBounces }
      const selected = target.current
      const hit = selected?.kind === 'hit' ? nearest(result.interactions, selected.point, 19 / view.scale) : null
      const probe = selected?.kind === 'probe' ? selected.point : null
      const reading: Reading = { hit, spectrum: probe ? spectrum(result.segments, probe, 10 / view.scale) : [], placed: Boolean(probe) }
      const nextKey = JSON.stringify(reading)
      if (nextKey !== readKey.current) {
        readKey.current = nextKey
        p.read(reading)
      }
      const selectedId = p.observing ? undefined : p.selected
      const previousPaint = lastPaint.current
      if (recalculate || !previousPaint || previousPaint.result !== result || previousPaint.selected !== selectedId ||
        previousPaint.hit !== hit || previousPaint.probe !== probe || previousPaint.exposure !== p.exposure || previousPaint.observing !== p.observing) {
        paint(canvas, view, p.elements, result.segments, { exposure: p.exposure, selection: selectedId, interaction: hit, probe, gallery: p.observing })
        lastPaint.current = { result, selected: selectedId, hit, probe, exposure: p.exposure, observing: p.observing }
      }
      if (recalculate) {
        pendingMetrics.current = { emitted: result.emitted, segments: result.segments.length, truncated: result.truncated, ms: performance.now() - start }
      }
      if (pendingMetrics.current && (start - lastMetric.current > 160 || !lastMetric.current || !gesture.current)) {
        lastMetric.current = start
        p.metrics(pendingMetrics.current)
        pendingMetrics.current = null
      }
    }
    const canvas = latest.current.canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    size.current = { width: rect.width, height: rect.height }
    const resize = new ResizeObserver(([entry]) => {
      size.current = { width: entry.contentRect.width, height: entry.contentRect.height }
      schedule()
    })
    resize.observe(canvas)
    window.addEventListener('resize', schedule)
    const zoom = (event: WheelEvent) => {
      const view = lastView.current
      if (!view) return
      event.preventDefault()
      const p = latest.current
      const rect = canvas.getBoundingClientRect()
      const anchor = worldAt(view, event.clientX - rect.left, event.clientY - rect.top)
      const next = Math.min(3, Math.max(0.45, p.camera.zoom * Math.exp(-event.deltaY * 0.0014)))
      const ratio = p.camera.zoom / next
      p.setCamera({ x: anchor.x + (p.camera.x - anchor.x) * ratio, y: anchor.y + (p.camera.y - anchor.y) * ratio, zoom: next })
    }
    canvas.addEventListener('wheel', zoom, { passive: false })
    schedule()
    return () => {
      cancelAnimationFrame(frame.current)
      frame.current = 0
      lastPaint.current = null
      resize.disconnect()
      window.removeEventListener('resize', schedule)
      canvas.removeEventListener('wheel', zoom)
    }
  }, [])

  const pointAt = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    const view = lastView.current
    return view ? worldAt(view, event.clientX - rect.left, event.clientY - rect.top) : null
  }

  const down = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 && event.button !== 1) return
    const point = pointAt(event), view = lastView.current
    if (!point || !view) return
    if (event.button === 1 || event.altKey || props.observing) {
      event.preventDefault()
      gesture.current = { kind: 'pan', startX: event.clientX, startY: event.clientY, camera: props.camera }
    } else if (props.measuring) {
      const hit = nearest(traceCache.current.result.interactions, point, 13 / view.scale)
      target.current = { point: hit?.point ?? point, kind: hit ? 'hit' : 'probe' }
      schedule()
      return
    } else {
      const current = props.elements.find(item => item.id === props.selected)
      if (current && distance(handleAt(current, view.scale), point) < 16 / view.scale) {
        gesture.current = { kind: 'rotate', id: current.id, x: current.x, y: current.y, moved: false }
      } else {
        const item = [...props.elements].reverse().find(element => hitElement(element, point, view.scale))
        props.select(item?.id)
        if (!item) return
        gesture.current = { kind: 'move', id: item.id, dx: point.x - item.x, dy: point.y - item.y, moved: false }
      }
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    event.currentTarget.style.cursor = 'grabbing'
  }

  const moving = (event: PointerEvent<HTMLCanvasElement>) => {
    const point = pointAt(event), view = lastView.current
    if (!point || !view) return
    const current = gesture.current
    if (!current) {
      const item = props.elements.find(element => element.id === props.selected)
      const rotation = item && distance(handleAt(item, view.scale), point) < 16 / view.scale
      event.currentTarget.style.cursor = props.measuring || rotation ? 'crosshair' :
        props.observing || props.elements.some(element => hitElement(element, point, view.scale)) ? 'grab' : 'default'
      return
    }
    if (current.kind === 'pan') {
      pendingCamera.current = {
        ...current.camera,
        x: current.camera.x - (event.clientX - current.startX) / view.scale,
        y: current.camera.y - (event.clientY - current.startY) / view.scale,
      }
    } else {
      if (!current.moved) {
        current.moved = true
        props.begin()
      }
      if (current.kind === 'rotate') {
        const raw = Math.atan2(point.y - current.y, point.x - current.x) + Math.PI / 2
        const snap = Math.PI / 12
        const angle = ((raw + Math.PI * 3) % (Math.PI * 2)) - Math.PI
        pendingMove.current = { id: current.id, fields: { angle: event.shiftKey ? Math.round(angle / snap) * snap : angle } }
      } else {
        pendingMove.current = { id: current.id, fields: { x: point.x - current.dx, y: point.y - current.dy } }
      }
    }
    schedule()
  }

  const end = (event: PointerEvent<HTMLCanvasElement>) => {
    gesture.current = null
    // Publish the last throttled reading even when the final move already painted.
    if (pendingMetrics.current) schedule()
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    event.currentTarget.style.cursor = props.measuring ? 'crosshair' : 'default'
  }

  return <canvas ref={props.canvasRef} className="experiment-canvas" aria-label="交互式光学实验台" onPointerDown={down} onPointerMove={moving} onPointerUp={end} onPointerCancel={end} onContextMenu={event => event.preventDefault()} />
}
