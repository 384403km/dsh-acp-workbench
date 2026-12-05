import type { Element, HitSample, RaySegment, Vec } from './model'
import { lensGeometry, mirrorGeometry, prismVertices } from './optics'
import { displayColor, spectralCSS, spectralLinear } from './spectrum'

type Ctx = CanvasRenderingContext2D
const radians = Math.PI / 180
export const DESIGN_WIDTH = 1040
export const DESIGN_HEIGHT = 630
const MATERIAL_TONES = { bk7: '#80bee6', sf11: '#a5a0ff', diamond: '#bcdef5', water: '#61d9de' }

export function toLocal(point: Vec, e: Element): Vec {
  const cos = Math.cos(e.angle * radians)
  const sin = Math.sin(e.angle * radians)
  const x = point.x - e.x
  const y = point.y - e.y
  return { x: x * cos + y * sin, y: y * cos - x * sin }
}

export function toWorld(point: Vec, e: Element): Vec {
  const cos = Math.cos(e.angle * radians)
  const sin = Math.sin(e.angle * radians)
  return { x: e.x + point.x * cos - point.y * sin, y: e.y + point.x * sin + point.y * cos }
}

export function handleOf(e: Element, scale: number): Vec {
  let reach = 0
  if (e.kind === 'prism') reach = e.shape === 'triangle' ? 2 * e.height / 3 : e.height / 2
  if (e.kind === 'lens') reach = lensGeometry(e).halfAperture
  if (e.kind === 'mirror') reach = mirrorGeometry(e).halfLength
  if (e.kind === 'barrier') reach = e.length / 2
  if (e.kind === 'source') reach = Math.max(12, e.width / 2)
  return toWorld({ x: 0, y: -reach - 24 / scale }, e)
}

export function isOver(point: Vec, e: Element, slop: number): boolean {
  const { x, y } = toLocal(point, e)
  if (e.kind === 'source') return Math.abs(x + 8) < 22 + slop && Math.abs(y) < Math.max(12, e.width / 2) + slop
  if (e.kind === 'barrier') return Math.abs(x) <= slop + 6 && Math.abs(y) < e.length / 2 + slop
  if (e.kind === 'mirror') {
    const { radius, halfLength } = mirrorGeometry(e)
    const arcX = radius ? radius - Math.sqrt(Math.max(0, radius ** 2 - y ** 2)) : 0
    return Math.abs(x - arcX) < slop + 4 && Math.abs(y) < halfLength + slop
  }
  if (e.kind === 'lens') {
    const { halfAperture, radius, rightCenter } = lensGeometry(e)
    const xLimit = Math.sqrt(Math.max(0, radius ** 2 - y ** 2)) + rightCenter
    return Math.abs(y) < halfAperture + slop && Math.abs(x) < Math.max(0, xLimit) + slop
  }
  const vertices = prismVertices(e)
  return vertices.every((a, i) => {
    const b = vertices[(i + 1) % vertices.length]
    return (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) >= -slop * Math.hypot(b.x - a.x, b.y - a.y)
  })
}

function line(ctx: Ctx, a: Vec, b: Vec) {
  ctx.moveTo(a.x, a.y)
  ctx.lineTo(b.x, b.y)
}

function localShape(ctx: Ctx, e: Element) {
  switch (e.kind) {
    case 'source': {
      const a = Math.max(10, Math.min(100, e.width / 2))
      ctx.roundRect(-31, -a, 33, 2 * a, 4)
      break
    }
    case 'prism': {
      const points = prismVertices(e)
      ctx.moveTo(points[0].x, points[0].y)
      for (const p of points.slice(1)) ctx.lineTo(p.x, p.y)
      ctx.closePath()
      break
    }
    case 'lens': {
      const { radius, halfAperture, leftCenter, rightCenter, leftEdge } = lensGeometry(e)
      const a = Math.asin(halfAperture / radius)
      ctx.moveTo(leftEdge, -halfAperture)
      ctx.arc(leftCenter, 0, radius, Math.PI + a, Math.PI - a, true)
      ctx.arc(rightCenter, 0, radius, a, -a, true)
      ctx.closePath()
      break
    }
    case 'mirror': {
      const { radius, halfLength, edge } = mirrorGeometry(e)
      ctx.moveTo(edge, -halfLength)
      if (radius) {
        const a = Math.asin(halfLength / radius)
        ctx.arc(radius, 0, radius, Math.PI + a, Math.PI - a, true)
      } else ctx.lineTo(0, halfLength)
      break
    }
    case 'barrier': {
      const half = Math.max(1, e.length) / 2
      const gap = Math.max(0, Math.min(half, e.gap / 2))
      if (gap < half) {
        line(ctx, { x: 0, y: -half }, { x: 0, y: -gap })
        line(ctx, { x: 0, y: gap }, { x: 0, y: half })
      }
      break
    }
  }
}

function drawElement(ctx: Ctx, e: Element, scale: number, foreground: boolean, selected: boolean) {
  ctx.save()
  ctx.translate(e.x, e.y)
  ctx.rotate(e.angle * radians)
  ctx.beginPath()
  localShape(ctx, e)

  if (e.kind === 'prism' || e.kind === 'lens') {
    const tint = MATERIAL_TONES[e.material]
    if (!foreground) {
      const radius = e.kind === 'prism' ? Math.max(e.size, e.height) / 2 : lensGeometry(e).halfAperture
      const wash = ctx.createLinearGradient(-radius * .5, -radius, radius * .7, radius)
      wash.addColorStop(0, `${tint}39`)
      wash.addColorStop(.42, `${tint}13`)
      wash.addColorStop(.79, `${tint}1e`)
      wash.addColorStop(1, `${tint}36`)
      ctx.fillStyle = wash
      ctx.fill()
      ctx.strokeStyle = `${tint}22`
      ctx.lineWidth = 7 / scale
      ctx.stroke()
    } else {
      ctx.strokeStyle = selected ? `${tint}ed` : `${tint}a5`
      ctx.lineWidth = (selected ? 1.55 : 1.15) / scale
      ctx.stroke()
      if (e.kind === 'prism') {
        ctx.clip()
        ctx.scale(.952, .952)
        ctx.beginPath()
        localShape(ctx, e)
        ctx.strokeStyle = `${tint}39`
        ctx.lineWidth = 1 / scale
        ctx.stroke()
      }
    }
  } else if (e.kind === 'source' && foreground) {
    const color = e.mode === 'white' ? '#eeeaff' : spectralCSS(e.wavelength)
    ctx.fillStyle = '#171a2e'
    ctx.fill()
    ctx.strokeStyle = '#747496'
    ctx.lineWidth = 1 / scale
    ctx.stroke()
    const a = Math.max(10, Math.min(100, e.width / 2))
    ctx.beginPath()
    for (const x of [-24, -19, -14]) line(ctx, { x, y: -a + 4 }, { x, y: a - 4 })
    ctx.strokeStyle = '#454966'
    ctx.stroke()
    ctx.beginPath()
    line(ctx, { x: 0, y: -a + 1 }, { x: 0, y: a - 1 })
    ctx.strokeStyle = color
    ctx.lineWidth = 2 / scale
    ctx.stroke()
  } else if (e.kind === 'mirror' && foreground) {
    ctx.strokeStyle = '#6d82a54c'
    ctx.lineWidth = 9 / scale
    ctx.stroke()
    ctx.strokeStyle = selected ? '#dbdeff' : '#adc5e3'
    ctx.lineWidth = 1.75 / scale
    ctx.stroke()
    ctx.beginPath()
    const { radius, halfLength } = mirrorGeometry(e)
    for (let y = -halfLength + 5; y < halfLength - 4; y += 9 / scale) {
      const x = radius ? radius - Math.sqrt(Math.max(0, radius ** 2 - y ** 2)) : 0
      line(ctx, { x: x + (radius ? -2 : 2) / scale, y }, { x: x + (radius ? -7 : 7) / scale, y: y + 4 / scale })
    }
    ctx.strokeStyle = '#7488a878'
    ctx.lineWidth = 1 / scale
    ctx.stroke()
  } else if (e.kind === 'barrier' && foreground) {
    ctx.strokeStyle = '#121525'
    ctx.lineWidth = 11 / scale
    ctx.stroke()
    ctx.strokeStyle = '#444b67'
    ctx.lineWidth = 7 / scale
    ctx.stroke()
    ctx.strokeStyle = '#767b99'
    ctx.lineWidth = 1 / scale
    ctx.stroke()
  }
  ctx.restore()
}

interface Beam {
  start: Vec
  end: Vec
  r: number
  g: number
  b: number
  power: number
  count: number
  wavelength: number
}

export interface BeamBatch {
  path: Path2D
  color: string
  alpha: number
}

export function batchBeams(segments: RaySegment[]): BeamBatch[] {
  const beams = new Map<string, Beam>()
  for (const { from, to, wavelength, power } of segments) {
    // A common path carries the sum of its spectral channels in linear RGB.
    const key = `${Math.round(from.x * 1000)},${Math.round(from.y * 1000)},${Math.round(to.x * 1000)},${Math.round(to.y * 1000)}`
    const [r, g, b] = spectralLinear(wavelength)
    const beam = beams.get(key)
    if (beam) {
      beam.r += r * power
      beam.g += g * power
      beam.b += b * power
      beam.power += power
      beam.count++
    } else {
      beams.set(key, { start: from, end: to, r: r * power, g: g * power, b: b * power, power, count: 1, wavelength })
    }
  }
  const batches = new Map<string, BeamBatch>()
  for (const beam of beams.values()) {
    const intensity = Math.max(0, beam.r, beam.g, beam.b, beam.power * .045)
    const alphaLevel = Math.round((1 - Math.exp(-75 * intensity)) * 36)
    if (alphaLevel === 0) continue
    const color = beam.count === 1 ? spectralCSS(beam.wavelength) : `rgb(${displayColor([beam.r, beam.g, beam.b]).join(' ')})`
    const key = `${color}:${alphaLevel}`
    let batch = batches.get(key)
    if (!batch) {
      batch = { path: new Path2D(), color, alpha: alphaLevel / 36 }
      batches.set(key, batch)
    }
    batch.path.moveTo(beam.start.x, beam.start.y)
    batch.path.lineTo(beam.end.x, beam.end.y)
  }
  return [...batches.values()]
}

export interface BenchView {
  width: number
  height: number
  dpr: number
  scale: number
  x: number
  y: number
}

export function drawBackdrop(ctx: Ctx, { width, height, dpr, scale, x, y }: BenchView) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  const shade = ctx.createRadialGradient(width * .52, height * .45, 2, width * .52, height * .45, Math.max(width, height) * .68)
  shade.addColorStop(0, '#14182e')
  shade.addColorStop(.55, '#0e1224')
  shade.addColorStop(1, '#090c18')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, width, height)
  for (const [spacing, stroke] of [[25, '#8294ec13'], [100, '#8294ec24']] as const) {
    const step = spacing * scale
    if (step < 9) continue
    ctx.beginPath()
    for (let px = x % step; px <= width; px += step) {
      const pxFit = (Math.round(px * dpr) + .5) / dpr
      line(ctx, { x: pxFit, y: 0 }, { x: pxFit, y: height })
    }
    for (let py = y % step; py <= height; py += step) {
      const pyFit = (Math.round(py * dpr) + .5) / dpr
      line(ctx, { x: 0, y: pyFit }, { x: width, y: pyFit })
    }
    ctx.strokeStyle = stroke
    ctx.lineWidth = 1 / dpr
    ctx.stroke()
  }
  ctx.fillStyle = '#6b7697'
  ctx.font = '9px ui-monospace, Consolas, monospace'
  const units = scale < .65 ? 200 : 100
  const first = Math.ceil((-x + 18) / (units * scale)) * units
  for (let n = first; n * scale + x < width - 22; n += units) {
    const sx = x + n * scale
    ctx.fillRect(sx, height - 13, 1 / dpr, 4)
    ctx.fillText(String(n).padStart(3, '0'), sx + 5, height - 10)
  }
}

function drawLabel(ctx: Ctx, e: Element, view: BenchView, selected: boolean) {
  const elementX = view.x + e.x * view.scale
  const sy = view.y + e.y * view.scale
  if (!selected && (e.kind !== 'source' || e.id.startsWith('cavity'))) return
  if (elementX < 0 || elementX > view.width || sy < 0 || sy > view.height) return
  ctx.font = '11px ui-monospace, "Microsoft YaHei", monospace'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const width = ctx.measureText(e.name).width
  const sx = Math.min(view.width - width / 2 - 15, Math.max(width / 2 + 23, elementX))
  let y = sy + (e.kind === 'source' ? 33 : 18)
  if (e.kind === 'prism') y += Math.min(190, (e.shape === 'slab' ? e.height / 2 : e.height / 3) * view.scale)
  if (e.kind === 'mirror') y += Math.min(150, e.length * view.scale / 2)
  if (e.kind === 'lens') y += lensGeometry(e).halfAperture * view.scale
  if (e.kind === 'barrier') y += e.length * view.scale / 2
  if (y > view.height - 25) y = sy - 18
  ctx.beginPath()
  ctx.roundRect(sx - width / 2 - 19, y - 10, width + 30, 20, 4)
  ctx.fillStyle = selected ? '#171931f2' : '#111526d9'
  ctx.fill()
  ctx.strokeStyle = selected ? '#8b80ff57' : '#58648b3d'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = selected ? '#a89aff' : '#8d9abe'
  ctx.fillRect(sx - width / 2 - 11, y - 2, 4, 4)
  ctx.fillStyle = selected ? '#e4dfff' : '#bcc4df'
  ctx.fillText(e.name, sx - width / 2, y + .5)
}

function drawHandle(ctx: Ctx, e: Element, scale: number) {
  const h = handleOf(e, scale)
  const near = toWorld({ x: 0, y: toLocal(h, e).y + 17 / scale }, e)
  ctx.beginPath()
  line(ctx, h, near)
  ctx.strokeStyle = '#a496ffbd'
  ctx.lineWidth = 1 / scale
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(h.x, h.y, 6 / scale, 0, Math.PI * 2)
  ctx.fillStyle = '#222044'
  ctx.fill()
  ctx.strokeStyle = '#b7aaff'
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(h.x, h.y, 2 / scale, 0, Math.PI * 2)
  ctx.fillStyle = '#d0c5ff'
  ctx.fill()
}

function drawMeasurement(ctx: Ctx, hit: HitSample, scale: number) {
  const { point, normal, incident, transmitted, reflected } = hit
  const offset = (vector: Vec, t: number) => ({ x: point.x + vector.x * t / scale, y: point.y + vector.y * t / scale })
  ctx.beginPath()
  ctx.setLineDash([4 / scale, 4 / scale])
  line(ctx, offset(normal, -55), offset(normal, 55))
  ctx.strokeStyle = '#e6ddff'
  ctx.lineWidth = 1 / scale
  ctx.stroke()
  ctx.setLineDash([])
  const showVector = (v: Vec, length: number, color: string) => {
    const end = offset(v, length)
    const tip = offset(v, length - 6)
    ctx.beginPath()
    line(ctx, point, end)
    ctx.moveTo(tip.x + v.y * 3 / scale, tip.y - v.x * 3 / scale)
    ctx.lineTo(end.x, end.y)
    ctx.lineTo(tip.x - v.y * 3 / scale, tip.y + v.x * 3 / scale)
    ctx.strokeStyle = color
    ctx.stroke()
  }
  showVector({ x: -incident.x, y: -incident.y }, 42, '#e3dcff')
  showVector(reflected, 37, '#dcb9ff')
  if (transmitted) showVector(transmitted, 45, '#76e7d8')
  ctx.beginPath()
  ctx.arc(point.x, point.y, 4.5 / scale, 0, Math.PI * 2)
  ctx.fillStyle = '#090d1d'
  ctx.fill()
  ctx.strokeStyle = '#f3eaff'
  ctx.stroke()
}

export function drawBench(ctx: Ctx, view: BenchView, elements: Element[], beams: BeamBatch[], selectedId: string | null, hit: HitSample | null) {
  drawBackdrop(ctx, view)
  const { dpr, scale, x, y } = view
  ctx.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * x, dpr * y)
  for (const e of elements) drawElement(ctx, e, scale, false, e.id === selectedId)
  ctx.globalCompositeOperation = 'lighter'
  for (const [width, opacity] of [[11, .045], [4.3, .13], [1.05, .86]] as const) {
    ctx.lineWidth = width / scale
    for (const batch of beams) {
      if (batch.alpha * opacity < .004) continue
      ctx.strokeStyle = batch.color
      ctx.globalAlpha = batch.alpha * opacity
      ctx.stroke(batch.path)
    }
  }
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  for (const e of elements) drawElement(ctx, e, scale, true, e.id === selectedId)
  const selected = elements.find(e => e.id === selectedId)
  if (selected) drawHandle(ctx, selected, scale)
  if (hit) drawMeasurement(ctx, hit, scale)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  for (const e of elements) drawLabel(ctx, e, view, e.id === selectedId)
}
