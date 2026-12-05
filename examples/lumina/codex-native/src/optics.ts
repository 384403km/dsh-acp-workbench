import type { Element as OpticalElement, HitSample, Material, RaySegment, TraceResult, Vec } from './model'

type Prism = Extract<OpticalElement, {kind: 'prism'}>
type Lens = Extract<OpticalElement, {kind: 'lens'}>
type Mirror = Extract<OpticalElement, {kind: 'mirror'}>
type MaterialBody = Prism | Lens

export interface TraceBounds { left: number; top: number; right: number; bottom: number }

export interface TraceOptions {
  maxBounces?: number
  maxSegments?: number
  minPower?: number
  bounds?: TraceBounds
  collectHits?: boolean
}

type DispersionTerm = readonly [strength: number, poleSquared: number]

// Sellmeier coefficients, with wavelength in micrometers. SCHOTT N-BK7 / N-SF11,
// Peter's diamond dispersion, and Daimon–Masumura water at 20 °C.
const sellmeier: Record<Material, readonly DispersionTerm[]> = {
  bk7: [[1.03961212, 0.00600069867], [0.231792344, 0.0200179144], [1.01046945, 103.560653]],
  sf11: [[1.73759695, 0.013188707], [0.313747346, 0.0623068142], [1.89878101, 155.23629]],
  diamond: [[4.3356, 0.106 ** 2], [0.3306, 0.175 ** 2]],
  water: [[0.5684027565, 0.005101829712], [0.1726177391, 0.01821153936],
    [0.02086189578, 0.02620722293], [0.1130748688, 10.69792721]],
}

export const VACUUM_INDEX = 1
export const WHITE_WAVELENGTHS = Array.from({ length: 33 }, (_, i) => 380 + 10 * i)
export const DEFAULT_MAX_BOUNCES = 12

const EPSILON = 1e-6
const RAY_OFFSET = 8 * EPSILON
const TANGENT_EPSILON = 1e-10
const TO_RADIANS = Math.PI / 180
const TO_DEGREES = 180 / Math.PI

function dot(a: Vec, b: Vec): number { return a.x * b.x + a.y * b.y }
function cross(a: Vec, b: Vec): number { return a.x * b.y - a.y * b.x }
function scale(a: Vec, k: number): Vec { return { x: a.x * k, y: a.y * k } }
function minus(a: Vec, b: Vec): Vec { return { x: a.x - b.x, y: a.y - b.y } }
function along(origin: Vec, direction: Vec, t: number): Vec {
  return { x: origin.x + direction.x * t, y: origin.y + direction.y * t }
}

function unit(v: Vec): Vec {
  return scale(v, 1 / Math.hypot(v.x, v.y))
}

export function refractiveIndex(material: Material, wavelength: number, indexOffset = 0): number {
  const squared = (Math.max(380, Math.min(700, wavelength)) / 1000) ** 2
  let nSquared = 1
  for (const [strength, poleSquared] of sellmeier[material]) {
    nSquared += strength * squared / (squared - poleSquared)
  }
  return Math.max(1, Math.sqrt(nSquared) + indexOffset)
}

export function prismVertices(prism: Prism): Vec[] {
  const halfWidth = Math.max(1, prism.size) / 2
  const height = Math.max(1, prism.height)
  if (prism.shape === 'triangle') {
    return [{ x: 0, y: -2 * height / 3 }, { x: halfWidth, y: height / 3 }, { x: -halfWidth, y: height / 3 }]
  }
  const halfHeight = height / 2
  return [{ x: -halfWidth, y: -halfHeight }, { x: halfWidth, y: -halfHeight },
    { x: halfWidth, y: halfHeight }, { x: -halfWidth, y: halfHeight }]
}

function sagitta(radius: number, height: number): number {
  return height * height / (radius + Math.sqrt(Math.max(0, radius * radius - height * height)))
}

export function lensGeometry(lens: Lens) {
  const radius = Math.max(1, lens.radius)
  const halfThickness = Math.max(1, lens.thickness) / 2
  const maxSag = Math.min(radius, halfThickness - 0.25)
  const maxAperture = Math.sqrt(maxSag * (2 * radius - maxSag))
  const halfAperture = Math.min(Math.max(1, lens.aperture) / 2, maxAperture)
  const leftCenter = radius - halfThickness
  const rightCenter = -leftCenter
  const leftEdge = -halfThickness + sagitta(radius, halfAperture)
  const rightEdge = -leftEdge
  return { radius, halfAperture, halfThickness, leftCenter, rightCenter, leftEdge, rightEdge }
}

export function mirrorGeometry(mirror: Mirror) {
  const halfLength = Math.max(1, mirror.length) / 2
  const radius = mirror.curvature > 0 ? Math.max(mirror.curvature, halfLength) : 0
  const edge = radius ? sagitta(radius, halfLength) : 0
  return { radius, halfLength, center: radius, edge }
}

interface InterfaceSolution {
  normal: Vec
  reflected: Vec
  transmitted: Vec | null
  incidentAngle: number
  refractedAngle: number | null
  reflectanceS: number
  reflectanceP: number
  tir: boolean
}

/** Solve a lossless dielectric interface for unit directions and positive indices. */
export function solveInterface(incident: Vec, outwardNormal: Vec, n1: number, n2: number): InterfaceSolution {
  const projection = dot(incident, outwardNormal)
  const normal = projection > 0 ? scale(outwardNormal, -1) : outwardNormal
  const cosIncident = Math.min(1, Math.abs(projection))
  const incidentAngle = Math.acos(cosIncident) * TO_DEGREES
  const reflected = along(incident, normal, 2 * cosIncident)
  if (n1 === n2) {
    return { normal, reflected, transmitted: incident, incidentAngle, refractedAngle: incidentAngle,
      reflectanceS: 0, reflectanceP: 0, tir: false }
  }
  const ratio = n1 / n2
  const sinTransmittedSquared = ratio * ratio * (1 - cosIncident * cosIncident)
  if (sinTransmittedSquared > 1 + Number.EPSILON * 8) {
    return { normal, reflected, transmitted: null, incidentAngle, refractedAngle: null,
      reflectanceS: 1, reflectanceP: 1, tir: true }
  }
  const cosTransmitted = Math.sqrt(Math.max(0, 1 - sinTransmittedSquared))
  const transmitted = along(scale(incident, ratio), normal, ratio * cosIncident - cosTransmitted)
  const sIncoming = n1 * cosIncident
  const sOutgoing = n2 * cosTransmitted
  const pIncoming = n2 * cosIncident
  const pOutgoing = n1 * cosTransmitted
  return { normal, reflected, transmitted, incidentAngle, refractedAngle: Math.acos(cosTransmitted) * TO_DEGREES,
    reflectanceS: ((sIncoming - sOutgoing) / (sIncoming + sOutgoing)) ** 2,
    reflectanceP: ((pIncoming - pOutgoing) / (pIncoming + pOutgoing)) ** 2, tir: false }
}

interface Volume {
  index: (wavelength: number) => number
  contains: (point: Vec) => boolean
}

interface SurfaceBase { owner: OpticalElement; volume: Volume | null }

interface LineSurface extends SurfaceBase {
  shape: 'line'
  start: Vec
  edge: Vec
  normal: Vec
}

interface ArcSurface extends SurfaceBase {
  shape: 'arc'
  center: Vec
  radius: number
  halfAperture: number
  side: number
  axis: Vec
}

type Surface = LineSurface | ArcSurface

function makeFrame(element: OpticalElement) {
  const angle = element.angle * TO_RADIANS
  const axis = { x: Math.cos(angle), y: Math.sin(angle) }
  const transverse = { x: -axis.y, y: axis.x }
  return {
    axis,
    world: (x: number, y: number): Vec => ({ x: element.x + x * axis.x + y * transverse.x,
      y: element.y + x * axis.y + y * transverse.y }),
    local: (point: Vec): Vec => {
      const relative = minus(point, element)
      return { x: dot(relative, axis), y: dot(relative, transverse) }
    },
  }
}

function makeVolume(owner: MaterialBody, contains: Volume['contains']): Volume {
  const indexes = new Map<number, number>()
  return {
    contains,
    index(wavelength) {
      let index = indexes.get(wavelength)
      if (index === undefined) {
        index = refractiveIndex(owner.material, wavelength, owner.indexOffset)
        indexes.set(wavelength, index)
      }
      return index
    },
  }
}

function compileScene(elements: readonly OpticalElement[], display: TraceBounds) {
  const surfaces: Surface[] = []
  const volumes: Volume[] = []
  const bounds = { ...display }

  for (const element of elements) {
    const frame = makeFrame(element)
    let margin: number
    const addLine = (x1: number, y1: number, x2: number, y2: number, volume: Volume | null) => {
      const start = frame.world(x1, y1)
      const edge = minus(frame.world(x2, y2), start)
      surfaces.push({ shape: 'line', start, edge, normal: unit({ x: edge.y, y: -edge.x }),
        owner: element, volume })
    }
    const addArc = (center: number, radius: number, halfAperture: number, side: number, volume: Volume | null) => {
      surfaces.push({ shape: 'arc', center: frame.world(center, 0), radius, halfAperture, side,
        axis: frame.axis, owner: element, volume })
    }

    switch (element.kind) {
      case 'source':
        margin = element.width / 2
        break
      case 'prism': {
        const points = prismVertices(element)
        const edges = points.map((start, i) => minus(points[(i + 1) % points.length]!, start))
        const volume = makeVolume(element, point => {
          const local = frame.local(point)
          return points.every((start, i) => cross(edges[i]!, minus(local, start)) > 0)
        })
        volumes.push(volume)
        points.forEach((start, i) => {
          const end = points[(i + 1) % points.length]!
          addLine(start.x, start.y, end.x, end.y, volume)
        })
        margin = Math.max(element.size, element.height)
        break
      }
      case 'lens': {
        const geometry = lensGeometry(element)
        const { radius, halfAperture, halfThickness, leftCenter, rightCenter, leftEdge, rightEdge } = geometry
        const volume = makeVolume(element, point => {
          const local = frame.local(point)
          return Math.abs(local.y) < halfAperture && Math.abs(local.x) < halfThickness - sagitta(radius, local.y)
        })
        volumes.push(volume)
        addArc(leftCenter, radius, halfAperture, -1, volume)
        addArc(rightCenter, radius, halfAperture, 1, volume)
        addLine(leftEdge, -halfAperture, rightEdge, -halfAperture, volume)
        addLine(rightEdge, halfAperture, leftEdge, halfAperture, volume)
        margin = halfAperture + halfThickness
        break
      }
      case 'mirror': {
        const { radius, halfLength, center } = mirrorGeometry(element)
        if (radius) addArc(center, radius, halfLength, -1, null)
        else addLine(0, -halfLength, 0, halfLength, null)
        margin = halfLength * 2
        break
      }
      case 'barrier': {
        const halfLength = Math.max(1, element.length) / 2
        const halfGap = Math.max(0, element.gap) / 2
        if (!halfGap) addLine(0, -halfLength, 0, halfLength, null)
        else if (halfGap < halfLength) {
          addLine(0, -halfLength, 0, -halfGap, null)
          addLine(0, halfGap, 0, halfLength, null)
        }
        margin = halfLength
        break
      }
    }

    bounds.left = Math.min(bounds.left, element.x - margin - 1)
    bounds.right = Math.max(bounds.right, element.x + margin + 1)
    bounds.top = Math.min(bounds.top, element.y - margin - 1)
    bounds.bottom = Math.max(bounds.bottom, element.y + margin + 1)
  }
  return { surfaces, volumes, bounds }
}

function segmentDistance(origin: Vec, direction: Vec, start: Vec, edge: Vec, limit = Infinity): number {
  const denominator = cross(direction, edge)
  if (Math.abs(denominator) < TANGENT_EPSILON) return Infinity
  const x = start.x - origin.x
  const y = start.y - origin.y
  const distance = (x * edge.y - y * edge.x) / denominator
  if (distance <= EPSILON || distance > limit) return Infinity
  const alongSegment = (x * direction.y - y * direction.x) / denominator
  return alongSegment >= -TANGENT_EPSILON && alongSegment <= 1 + TANGENT_EPSILON ? distance : Infinity
}

export function intersectRaySegment(origin: Vec, direction: Vec, start: Vec, end: Vec): number | null {
  const distance = segmentDistance(origin, direction, start, minus(end, start))
  return Number.isFinite(distance) ? distance : null
}

function arcDistance(origin: Vec, direction: Vec, surface: ArcSurface, limit: number): number {
  const x = surface.center.x - origin.x
  const y = surface.center.y - origin.y
  const projection = x * direction.x + y * direction.y
  const perpendicular = x * direction.y - y * direction.x
  const discriminant = surface.radius ** 2 - perpendicular ** 2
  if (discriminant <= TANGENT_EPSILON) return Infinity
  const halfChord = Math.sqrt(discriminant)
  const near = projection - halfChord
  const far = projection + halfChord
  // Test both roots: a nearer intersection can belong to the unused part of the circle.
  const onArc = (distance: number) => {
    if (distance <= EPSILON || distance > limit) return false
    const dx = distance * direction.x - x
    const dy = distance * direction.y - y
    const { axis } = surface
    return surface.side * (dx * axis.x + dy * axis.y) >= -EPSILON &&
      Math.abs(dy * axis.x - dx * axis.y) <= surface.halfAperture + EPSILON
  }
  if (onArc(near)) return near
  return onArc(far) ? far : Infinity
}

function boundaryDistance(origin: Vec, direction: Vec, bounds: TraceBounds): number {
  const x = direction.x > 0 ? bounds.right : bounds.left
  const y = direction.y > 0 ? bounds.bottom : bounds.top
  const xDistance = direction.x ? (x - origin.x) / direction.x : Infinity
  const yDistance = direction.y ? (y - origin.y) / direction.y : Infinity
  return Math.max(0, Math.min(xDistance, yDistance))
}

function nearestSurface(surfaces: Surface[], origin: Vec, direction: Vec, limit: number) {
  let nearest: Surface | null = null
  let distance = limit
  for (const surface of surfaces) {
    const hit = surface.shape === 'line'
      ? segmentDistance(origin, direction, surface.start, surface.edge, distance)
      : arcDistance(origin, direction, surface, distance)
    if (hit < distance) {
      distance = hit
      nearest = surface
    }
  }
  return { nearest, distance }
}

function mediumAt(volumes: Volume[], point: Vec): Volume | null {
  // Newer bodies take precedence where the user overlaps two materials.
  for (let i = volumes.length - 1; i >= 0; i--) if (volumes[i]!.contains(point)) return volumes[i]!
  return null
}

interface Ray {
  origin: Vec
  direction: Vec
  from: Vec
  sPower: number
  pPower: number
  cutoff: number
  wavelength: number
  sourceId: string
  depth: number
}

function enqueueSources(elements: readonly OpticalElement[], rays: Ray[]): void {
  for (const source of elements) {
    if (source.kind !== 'source' || source.power <= 0) continue
    const wavelengths = source.mode === 'white' ? WHITE_WAVELENGTHS : [Math.max(380, Math.min(700, source.wavelength))]
    const samples = Math.max(1, Math.round(source.rays))
    const frame = makeFrame(source)
    const halfPower = source.power / (2 * samples * wavelengths.length)
    for (let sample = 0; sample < samples; sample++) {
      const fraction = samples > 1 ? sample / (samples - 1) - 0.5 : 0
      const angle = (source.angle + source.spread * fraction) * TO_RADIANS
      const direction = { x: Math.cos(angle), y: Math.sin(angle) }
      const origin = frame.world(0, source.width * fraction)
      for (const wavelength of wavelengths) {
        rays.push({ from: origin, origin, direction, wavelength, cutoff: 2 * halfPower * 0.0015,
          sPower: halfPower, pPower: halfPower, depth: 0, sourceId: source.id })
      }
    }
  }
}

export function traceScene(elements: readonly OpticalElement[], options: TraceOptions = {}): TraceResult {
  const { surfaces, volumes, bounds } = compileScene(elements,
    options.bounds ?? { left: -1600, top: -1200, right: 1600, bottom: 1200 })
  const maxBounces = Math.max(0, Math.trunc(options.maxBounces ?? DEFAULT_MAX_BOUNCES))
  const maxSegments = Math.max(0, Math.trunc(options.maxSegments ?? 18000))
  const wavefront: Ray[] = []
  enqueueSources(elements, wavefront)
  const emitted = wavefront.length
  const segments: RaySegment[] = []
  const hits: HitSample[] = []
  let truncated = false

  // Walk in depth order so every source and wavelength gets its primary segments first.
  for (let cursor = 0; cursor < wavefront.length; cursor++) {
    if (segments.length >= maxSegments) {
      truncated = true
      break
    }
    const ray = wavefront[cursor]!
    const { origin, from, direction, wavelength, depth, sourceId, sPower, pPower } = ray
    const power = sPower + pPower
    const cutoff = options.minPower ?? ray.cutoff
    if (power <= 0 || (depth > 0 && power < cutoff)) continue

    const { nearest: surface, distance } = nearestSurface(surfaces, origin, direction, boundaryDistance(origin, direction, bounds))
    const point = along(origin, direction, distance)
    if (!surface) {
      segments.push({ from, to: point, wavelength, power, depth, sourceId })
      continue
    }

    const outward = surface.shape === 'line' ? surface.normal : scale(minus(point, surface.center), 1 / surface.radius)
    const incidence = Math.abs(dot(direction, outward))
    const sampleDistance = RAY_OFFSET / Math.max(0.01, incidence)
    const before = mediumAt(volumes, along(point, direction, -sampleDistance))
    const after = surface.volume ? mediumAt(volumes, along(point, direction, sampleDistance)) : before
    if (surface.volume && before === after) {
      // A covered boundary has no optical interface in the effective medium.
      wavefront.push({ ...ray, origin: along(point, direction, RAY_OFFSET) })
      continue
    }
    segments.push({ from, to: point, wavelength, power, depth, sourceId })
    const n1 = before?.index(wavelength) ?? VACUUM_INDEX
    const n2 = after?.index(wavelength) ?? VACUUM_INDEX
    const interaction = solveInterface(direction, outward, n1, n2)
    const isMirror = surface.owner.kind === 'mirror'
    const mirrorPower = surface.owner.kind === 'mirror' ? Math.max(0, Math.min(1, surface.owner.reflectivity)) : 0
    const sReflectance = surface.volume ? interaction.reflectanceS : mirrorPower
    const pReflectance = surface.volume ? interaction.reflectanceP : mirrorPower
    const reflectedS = sPower * sReflectance
    const reflectedP = pPower * pReflectance
    const transmitted = surface.volume ? interaction.transmitted : null

    if (options.collectHits !== false) {
      hits.push({ point, normal: interaction.normal, incident: direction, reflected: interaction.reflected,
        transmitted, wavelength, power, n1, n2, incidentAngle: interaction.incidentAngle,
        refractedAngle: surface.volume ? interaction.refractedAngle : null,
        reflectance: (reflectedS + reflectedP) / power, objectId: surface.owner.id, tir: interaction.tir })
    }

    const launch = (outgoing: Vec, s: number, p: number, normalSide: number) => {
      if (s + p <= 0 || s + p < cutoff) return
      if (depth >= maxBounces) {
        truncated = true
        return
      }
      const start = along(point, interaction.normal, RAY_OFFSET * normalSide)
      wavefront.push({ from: point, origin: along(start, outgoing, RAY_OFFSET), direction: outgoing,
        sPower: s, pPower: p, depth: depth + 1, sourceId, wavelength, cutoff })
    }

    if (transmitted) launch(transmitted, sPower - reflectedS, pPower - reflectedP, -1)
    if (surface.volume || isMirror) launch(interaction.reflected, reflectedS, reflectedP, 1)
  }

  return { segments, hits, emitted, truncated }
}
