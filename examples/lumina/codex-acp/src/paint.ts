import { LAB, KIND_NAMES, lensShape, prismVertices, type Bounds, type Element, type Interaction, type Segment, type Vec } from './model'
import { spectralRgb } from './spectrum'

export type Camera = { x: number; y: number; zoom: number }
export const HOME: Camera = { x: LAB.width / 2, y: LAB.height / 2, zoom: 1 }
export type View = { width: number; height: number; dpr: number; scale: number; x: number; y: number }
const GLASS = { BK7: '#69bedf', SF11: '#92a5fc', diamond: '#7fdcde', custom: '#c09bea' }

export function makeView(width: number, height: number, dpr: number, camera: Camera): View {
  const scale = Math.min(width / LAB.width, height / LAB.height) * camera.zoom
  return { width, height, dpr, scale, x: width / 2 - camera.x * scale, y: height / 2 - camera.y * scale }
}

export function worldAt(view: View, x: number, y: number): Vec {
  return { x: (x - view.x) / view.scale, y: (y - view.y) / view.scale }
}

export function viewBounds(view: View): Bounds {
  const a = worldAt(view, -2, -2), b = worldAt(view, view.width + 2, view.height + 2)
  return { minX: a.x, minY: a.y, maxX: b.x, maxY: b.y }
}

export function handleAt(element: Element, scale: number): Vec {
  const reach = (element.kind === 'guide' ? element.height / 2 : element.kind === 'prism' ? element.size * 0.56 :
    element.kind === 'lens' ? element.height / 2 : element.kind === 'mirror' || element.kind === 'aperture' ? element.length / 2 : 20) + 24 / scale
  return { x: element.x + reach * Math.sin(element.angle), y: element.y - reach * Math.cos(element.angle) }
}

export function hitElement(element: Element, point: Vec, scale: number): boolean {
  const dx = point.x - element.x, dy = point.y - element.y
  const c = Math.cos(element.angle), s = Math.sin(element.angle)
  const x = dx * c + dy * s, y = -dx * s + dy * c
  const margin = 9 / scale
  switch (element.kind) {
    case 'source': return x >= -35 - margin && x <= margin && Math.abs(y) <= Math.max(15, element.width / 2) + margin
    case 'mirror':
    case 'aperture': return Math.abs(x) <= margin + 3 && Math.abs(y) <= element.length / 2 + margin
    case 'guide': return Math.abs(x) <= element.length / 2 + margin && Math.abs(y) <= element.height / 2 + margin
    case 'lens': {
      const shape = lensShape(element)
      const sampleY = Math.min(shape.half, Math.abs(y))
      const edge = Math.sqrt(shape.radius ** 2 - sampleY ** 2) - shape.center
      return Math.abs(y) <= shape.half + margin && Math.abs(x) <= edge + margin
    }
    case 'prism': {
      const vertices = prismVertices(element.size)
      return vertices.every((a, i) => {
        const b = vertices[(i + 1) % vertices.length]
        return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= -margin * element.size
      })
    }
  }
}

function line(ctx: CanvasRenderingContext2D, a: Vec, b: Vec) {
  ctx.moveTo(a.x, a.y)
  ctx.lineTo(b.x, b.y)
}

function instrument(ctx: CanvasRenderingContext2D, object: Element, chosen: boolean, scale: number) {
  ctx.save()
  ctx.translate(object.x, object.y)
  ctx.rotate(object.angle)
  ctx.lineWidth = (chosen ? 1.45 : 1) / scale
  ctx.strokeStyle = chosen ? '#84ecf5' : '#6686a5'
  ctx.beginPath()
  if (object.kind === 'source') {
    const half = Math.max(13, object.width / 2 + 3)
    ctx.roundRect(-38, -half, 35, half * 2, 5)
    const body = ctx.createLinearGradient(-38, 0, -3, 0)
    body.addColorStop(0, '#152236')
    body.addColorStop(1, '#314761')
    ctx.fillStyle = body
    ctx.fill()
    ctx.stroke()
    ctx.beginPath()
    ctx.strokeStyle = '#bdffff'
    ctx.lineWidth = 2 / scale
    line(ctx, { x: -1, y: -half + 3 }, { x: -1, y: half - 3 })
    ctx.stroke()
    ctx.fillStyle = '#75dce7'
    ctx.fillRect(-29, -1.5, 8, 3)
  } else if (object.kind === 'mirror' || object.kind === 'aperture') {
    const h = object.length / 2
    const ranges = object.kind === 'mirror' ? [[-h, h]] : [[-h, -object.gap / 2], [object.gap / 2, h]]
    for (const [top, bottom] of ranges) {
      if (bottom <= top) continue
      ctx.fillStyle = object.kind === 'mirror' ? '#253447' : '#283349'
      ctx.fillRect(0, top, 6, bottom - top)
      ctx.beginPath()
      ctx.strokeStyle = chosen ? '#84ecf5' : object.kind === 'mirror' ? '#aacdec' : '#617891'
      line(ctx, { x: 0, y: top }, { x: 0, y: bottom })
      ctx.stroke()
      ctx.beginPath()
      for (let y = top + 3; y <= bottom - 5; y += 9) line(ctx, { x: 1, y }, { x: 6, y: y + 4 })
      ctx.strokeStyle = '#516382'
      ctx.lineWidth = 0.7 / scale
      ctx.stroke()
    }
  } else {
    const color = GLASS[object.material]
    let bound: number
    if (object.kind === 'prism') {
      const vertices = prismVertices(object.size)
      ctx.moveTo(vertices[0].x, vertices[0].y)
      for (const p of vertices.slice(1)) ctx.lineTo(p.x, p.y)
      bound = object.size * 0.62
    } else if (object.kind === 'guide') {
      ctx.rect(-object.length / 2, -object.height / 2, object.length, object.height)
      bound = object.height
    } else {
      const shape = lensShape(object)
      ctx.arc(-shape.center, 0, shape.radius, -shape.span, shape.span)
      ctx.arc(shape.center, 0, shape.radius, Math.PI - shape.span, Math.PI + shape.span)
      bound = shape.half
    }
    ctx.closePath()
    const coating = ctx.createLinearGradient(-bound, -bound, bound, bound)
    coating.addColorStop(0, color + '40')
    coating.addColorStop(0.42, color + '0c')
    coating.addColorStop(1, color + '23')
    ctx.fillStyle = coating
    ctx.strokeStyle = chosen ? '#84ecf5' : color + 'b0'
    ctx.fill()
    ctx.stroke()
    ctx.strokeStyle = color + '35'
    ctx.lineWidth = 4 / scale
    ctx.stroke()
  }
  ctx.restore()
}

function paintRays(ctx: CanvasRenderingContext2D, rays: Segment[], scale: number, exposure: number, mini: boolean) {
  const batches = new Map<number, Segment[]>()
  for (const ray of rays) {
    const value = Math.min(31, Math.round(Math.sqrt(ray.power) * exposure * 36))
    if (value < 1) continue
    const key = ray.wavelength * 32 + value
    const batch = batches.get(key)
    if (batch) batch.push(ray)
    else batches.set(key, [ray])
  }
  // Stroke a batch once per pass. Exact overlapping paths share one stroke
  // so the optical power display is stable when undispersed rays coincide.
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'butt'
  for (const [key, batch] of batches) {
    const alpha = (key % 32) / 31
    const [r, g, b] = spectralRgb(Math.floor(key / 32))
    ctx.strokeStyle = `rgb(${r},${g},${b})`
    ctx.beginPath()
    for (const ray of batch) line(ctx, ray.from, ray.to)
    if (!mini) {
      ctx.globalAlpha = alpha * 0.038
      ctx.lineWidth = 8 / scale
      ctx.stroke()
      ctx.globalAlpha = alpha * 0.1
      ctx.lineWidth = 3 / scale
      ctx.stroke()
    }
    ctx.globalAlpha = alpha * (mini ? 0.92 : 0.66)
    ctx.lineWidth = (mini ? 0.85 : 1.05) / scale
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
}

function grid(ctx: CanvasRenderingContext2D, view: View) {
  const { width, height, scale, x, y } = view
  const step = scale * (scale > 1.6 ? 20 : scale > 0.55 ? 40 : scale > 0.32 ? 80 : 160)
  const startX = (x % step + step) % step, startY = (y % step + step) % step
  ctx.lineWidth = 1
  ctx.strokeStyle = '#192332'
  ctx.beginPath()
  for (let j = startX; j < width; j += step) line(ctx, { x: Math.floor(j) + 0.5, y: 0 }, { x: Math.floor(j) + 0.5, y: height })
  for (let j = startY; j < height; j += step) line(ctx, { x: 0, y: Math.floor(j) + 0.5 }, { x: width, y: Math.floor(j) + 0.5 })
  ctx.stroke()
  ctx.fillStyle = '#32445d'
  for (let a = startX; a < width; a += step) {
    for (let b = startY; b < height; b += step) ctx.fillRect(Math.floor(a), Math.floor(b), 1.5, 1.5)
  }
  ctx.strokeStyle = '#2b3c50'
  ctx.beginPath()
  for (let t = startX; t < width; t += step) {
    line(ctx, { x: t, y: height - 7 }, { x: t, y: height })
    line(ctx, { x: t, y: 0 }, { x: t, y: 7 })
  }
  for (let t = startY; t < height; t += step) {
    line(ctx, { x: 0, y: t }, { x: 7, y: t })
    line(ctx, { x: width - 7, y: t }, { x: width, y: t })
  }
  ctx.stroke()
}

type PaintOptions = {
  selection?: string
  interaction?: Interaction | null
  probe?: Vec | null
  exposure: number
  mini?: boolean
  gallery?: boolean
}

export function paint(canvas: HTMLCanvasElement, view: View, items: Element[], rays: Segment[], options: PaintOptions) {
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) return
  const { dpr, width, height, scale, x, y } = view
  const backingWidth = Math.max(1, Math.round(width * dpr)), backingHeight = Math.max(1, Math.round(height * dpr))
  if (canvas.width !== backingWidth) canvas.width = backingWidth
  if (canvas.height !== backingHeight) canvas.height = backingHeight
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.fillStyle = '#0a111d'
  ctx.fillRect(0, 0, width, height)
  if (!options.mini) {
    const ground = ctx.createRadialGradient(width * 0.53, height * 0.43, 0, width * 0.53, height * 0.43, Math.max(width, height) * 0.73)
    ground.addColorStop(0, '#132135')
    ground.addColorStop(1, '#090f19')
    ctx.fillStyle = ground
    ctx.fillRect(0, 0, width, height)
    if (!options.gallery) grid(ctx, view)
  }
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  for (const item of items) instrument(ctx, item, item.id === options.selection, scale)
  paintRays(ctx, rays, scale, options.exposure, Boolean(options.mini))
  if (options.mini || options.gallery) return

  for (const item of items) {
    if (!item.label && item.id !== options.selection) continue
    const label = item.label || KIND_NAMES[item.kind]
    ctx.font = `${10 / scale}px ui-monospace, Consolas, monospace`
    ctx.fillStyle = item.id === options.selection ? '#abedf2' : '#8aa1b9'
    ctx.fillText(label, item.x + 12 / scale, item.y + (item.kind === 'source' ? Math.max(21, item.width / 2 + 12) : 20) / scale)
  }

  const selected = items.find(item => item.id === options.selection)
  if (selected) {
    const handle = handleAt(selected, scale)
    ctx.beginPath()
    ctx.strokeStyle = '#88d9e88f'
    ctx.lineWidth = 1 / scale
    ctx.setLineDash([3 / scale, 5 / scale])
    line(ctx, selected, handle)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.arc(handle.x, handle.y, 7 / scale, 0, Math.PI * 2)
    ctx.fillStyle = '#142a3a'
    ctx.fill()
    ctx.strokeStyle = '#80dfeb'
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(handle.x, handle.y, 2.4 / scale, 0, Math.PI * 2)
    ctx.fillStyle = '#a1f5f6'
    ctx.fill()
  }

  if (options.interaction) {
    const { point, normal, incoming, transmitted, reflected } = options.interaction
    const drawVector = (direction: Vec, amount: number) => ({ x: point.x + direction.x * amount / scale, y: point.y + direction.y * amount / scale })
    ctx.strokeStyle = '#bde9fe'
    ctx.lineWidth = 1 / scale
    ctx.setLineDash([3 / scale, 4 / scale])
    ctx.beginPath()
    line(ctx, drawVector(normal, -48), drawVector(normal, 54))
    ctx.stroke()
    ctx.setLineDash([])
    ctx.strokeStyle = '#d5f9ff'
    ctx.beginPath()
    line(ctx, drawVector(incoming, -26), point)
    if (transmitted) line(ctx, point, drawVector(transmitted, 26))
    else if (reflected) line(ctx, point, drawVector(reflected, 26))
    ctx.stroke()
    ctx.fillStyle = '#e3ffff'
    ctx.beginPath()
    ctx.arc(point.x, point.y, 3.5 / scale, 0, Math.PI * 2)
    ctx.fill()
  }

  if (options.probe) {
    const { x: px, y: py } = options.probe
    const size = 10 / scale
    ctx.strokeStyle = '#90f2ed'
    ctx.lineWidth = 1 / scale
    ctx.beginPath()
    ctx.arc(px, py, size, 0, Math.PI * 2)
    line(ctx, { x: px - size * 1.45, y: py }, { x: px + size * 1.45, y: py })
    line(ctx, { x: px, y: py - size * 1.45 }, { x: px, y: py + size * 1.45 })
    ctx.stroke()
  }
}
