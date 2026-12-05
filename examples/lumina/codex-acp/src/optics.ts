import type {
  Aperture,
  Bounds,
  Element,
  Guide,
  Interaction,
  Lens,
  Material,
  Mirror,
  Prism,
  Segment,
  Source,
  TraceOptions,
  TraceResult,
  Vec,
} from './model'
import { WHITE_CHANNELS, lensShape, localPoint, prismVertices } from './model'

export type InterfaceOpticsResult = {
  normal: Vec
  reflected: Vec
  transmitted: Vec | null
  angleIn: number
  angleOut: number | null
  R: number
  T: number
  tir: boolean
}

export type RayHitPoint = {
  t: number
  point: Vec
}

type FresnelDetail = InterfaceOpticsResult & {
  Rs: number
  Rp: number
}

type WorldEdge = {
  a: Vec
  b: Vec
  outwardNormal: Vec
}

type Aabb = {
  minX: number
  minY: number
  maxX: number
  maxY: number
}

type CompiledGlass =
  | {
      kind: 'prism'
      id: string
      glassIndex: number
      material: Material
      index: number
      dispersion: number
      aabb: Aabb
      edges: WorldEdge[]
    }
  | {
      kind: 'guide'
      id: string
      glassIndex: number
      material: Material
      index: number
      dispersion: number
      aabb: Aabb
      x: number
      y: number
      cos: number
      sin: number
      hx: number
      hy: number
      edges: WorldEdge[]
    }
  | {
      kind: 'lens'
      id: string
      glassIndex: number
      material: Material
      index: number
      dispersion: number
      aabb: Aabb
      x: number
      y: number
      cos: number
      sin: number
      half: number
      radius: number
      edge: number
      center: number
    }

type CompiledMirror = {
  kind: 'mirror'
  id: string
  aabb: Aabb
  a: Vec
  b: Vec
  normal: Vec
  reflectivity: number
}

type CompiledAperture = {
  kind: 'aperture'
  id: string
  aabb: Aabb
  blades: { a: Vec; b: Vec }[]
  normal: Vec
}

type CompiledElement = CompiledGlass | CompiledMirror | CompiledAperture

type SurfaceHit = {
  t: number
  point: Vec
  outwardNormal: Vec
  element: CompiledElement
}

type QueuedRay = {
  origin: Vec
  queryOrigin: Vec
  dir: Vec
  wavelength: number
  powerS: number
  powerP: number
  power: number
  sourceId: string
  depth: number
  inside: number[]
  seq: number
}

// Geometric & numerical tolerances
const EPS_T = 1e-9
const EPS_OFFSET = 1e-6
const EPS_COINCIDENT = 1e-5
const EPS_SEG_U = 1e-9
const EPS_ARC = 1e-7
const EPS_GRAZE = 1e-9
const AABB_PAD = 1e-4
const MAX_GHOST_STEPS = 32

// Reference d-line wavelength in micrometers (587.56 nm)
const LAMBDA_D_UM = 0.58756
const INV_LAMBDA_D_SQ = 1 / (LAMBDA_D_UM * LAMBDA_D_UM)

// Official SCHOTT Sellmeier coefficients (wavelength in micrometers)
const SELLMEIER_NBK7 = {
  B1: 1.03961212,
  B2: 0.231792344,
  B3: 1.01046945,
  C1: 0.00600069867,
  C2: 0.0200179144,
  C3: 103.560653,
} as const

const SELLMEIER_NSF11 = {
  B1: 1.73759695,
  B2: 0.313747346,
  B3: 1.89878101,
  C1: 0.013188707,
  C2: 0.0623068142,
  C3: 155.23629,
} as const

// Standard Peter (1923) two-term Sellmeier formula for diamond (wavelength in micrometers)
const SELLMEIER_DIAMOND = {
  B1: 0.3306,
  C1: 0.175 * 0.175,
  B2: 4.3356,
  C2: 0.106 * 0.106,
} as const

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value
}

function dot(a: Vec, b: Vec): number {
  return a.x * b.x + a.y * b.y
}

function cross(a: Vec, b: Vec): number {
  return a.x * b.y - a.y * b.x
}

function normalize(v: Vec, fallback: Vec = { x: 1, y: 0 }): Vec {
  const len = Math.hypot(v.x, v.y)
  if (!(len > 0)) return fallback
  return { x: v.x / len, y: v.y / len }
}

function offsetPoint(point: Vec, dir: Vec, distance: number): Vec {
  return { x: point.x + dir.x * distance, y: point.y + dir.y * distance }
}

function sellmeier3(
  lambdaSq: number,
  c: { B1: number; B2: number; B3: number; C1: number; C2: number; C3: number },
): number {
  const d1 = lambdaSq - c.C1
  const d2 = lambdaSq - c.C2
  const d3 = lambdaSq - c.C3
  const t1 = Math.abs(d1) > 1e-12 ? (c.B1 * lambdaSq) / d1 : 0
  const t2 = Math.abs(d2) > 1e-12 ? (c.B2 * lambdaSq) / d2 : 0
  const t3 = Math.abs(d3) > 1e-12 ? (c.B3 * lambdaSq) / d3 : 0
  return Math.sqrt(Math.max(1, 1 + t1 + t2 + t3))
}

function sellmeier2(
  lambdaSq: number,
  c: { B1: number; C1: number; B2: number; C2: number },
): number {
  const d1 = lambdaSq - c.C1
  const d2 = lambdaSq - c.C2
  const t1 = Math.abs(d1) > 1e-12 ? (c.B1 * lambdaSq) / d1 : 0
  const t2 = Math.abs(d2) > 1e-12 ? (c.B2 * lambdaSq) / d2 : 0
  return Math.sqrt(Math.max(1, 1 + t1 + t2))
}

/**
 * Refractive index n(lambda) for supported optical materials.
 * Wavelength is specified in nanometers (nm).
 */
export function indexAt(
  material: Material,
  wavelength: number,
  index?: number,
  dispersion?: number,
): number {
  const lambdaNm = Number.isFinite(wavelength) && wavelength > 0 ? wavelength : 587.56
  const lambdaUm = Math.max(1e-3, lambdaNm * 1e-3)
  const lambdaSq = lambdaUm * lambdaUm

  switch (material) {
    case 'BK7':
      return sellmeier3(lambdaSq, SELLMEIER_NBK7)
    case 'SF11':
      return sellmeier3(lambdaSq, SELLMEIER_NSF11)
    case 'diamond':
      return sellmeier2(lambdaSq, SELLMEIER_DIAMOND)
    case 'custom': {
      const baseIndex = index !== undefined && Number.isFinite(index) ? index : 1.52
      const disp = dispersion !== undefined && Number.isFinite(dispersion) ? dispersion : 0.006
      return Math.max(1, baseIndex + disp * (1 / lambdaSq - INV_LAMBDA_D_SQ))
    }
  }
}

function computeFresnelInterface(
  incoming: Vec,
  outwardNormal: Vec,
  n1Raw: number,
  n2Raw: number,
): FresnelDetail {
  const d = normalize(incoming, { x: 1, y: 0 })
  const nOut = normalize(outwardNormal, { x: -d.x, y: -d.y })

  // Orient normal to oppose incoming ray (pointing back into incident medium n1)
  const dDotNOut = dot(d, nOut)
  const normal: Vec = dDotNOut > 0 ? { x: -nOut.x, y: -nOut.y } : nOut

  const cosI = clamp(-dot(d, normal), 0, 1)
  const angleIn = Math.acos(cosI)

  const reflected = normalize(
    {
      x: d.x + 2 * cosI * normal.x,
      y: d.y + 2 * cosI * normal.y,
    },
    { x: -d.x, y: -d.y },
  )

  const n1 = Number.isFinite(n1Raw) && n1Raw > 0 ? n1Raw : 1
  const n2 = Number.isFinite(n2Raw) && n2Raw > 0 ? n2Raw : 1

  // Index-matched interface: zero Fresnel reflection, straight transmission
  if (Math.abs(n1 - n2) < 1e-12) {
    return {
      normal,
      reflected,
      transmitted: d,
      angleIn,
      angleOut: angleIn,
      R: 0,
      T: 1,
      tir: false,
      Rs: 0,
      Rp: 0,
    }
  }

  const eta = n1 / n2
  const sin2I = Math.max(0, 1 - cosI * cosI)
  const sin2T = eta * eta * sin2I
  const cos2T = 1 - sin2T

  // Total internal reflection
  if (cos2T <= 0 || (n1 > n2 && cos2T <= 1e-15)) {
    return {
      normal,
      reflected,
      transmitted: null,
      angleIn,
      angleOut: null,
      R: 1,
      T: 0,
      tir: true,
      Rs: 1,
      Rp: 1,
    }
  }

  const cosT = Math.sqrt(cos2T)
  const angleOut = Math.acos(clamp(cosT, 0, 1))
  const k = eta * cosI - cosT
  const transmitted = normalize(
    {
      x: eta * d.x + k * normal.x,
      y: eta * d.y + k * normal.y,
    },
    d,
  )

  // Exact Fresnel power reflectances for s (TE) and p (TM) polarizations
  const rsDen = n1 * cosI + n2 * cosT
  const rpDen = n1 * cosT + n2 * cosI
  const rs = rsDen > 0 ? (n1 * cosI - n2 * cosT) / rsDen : 1
  const rp = rpDen > 0 ? (n1 * cosT - n2 * cosI) / rpDen : 1
  const Rs = clamp(rs * rs, 0, 1)
  const Rp = clamp(rp * rp, 0, 1)
  const R = clamp(0.5 * (Rs + Rp), 0, 1)
  const T = 1 - R

  return {
    normal,
    reflected,
    transmitted,
    angleIn,
    angleOut,
    R,
    T,
    tir: false,
    Rs,
    Rp,
  }
}

/**
 * Exact 2D Snell's law, TIR, and unpolarized Fresnel reflectance/transmittance at an interface.
 */
export function interfaceOptics(
  incoming: Vec,
  outwardNormal: Vec,
  n1: number,
  n2: number,
): InterfaceOpticsResult {
  const { normal, reflected, transmitted, angleIn, angleOut, R, T, tir } =
    computeFresnelInterface(incoming, outwardNormal, n1, n2)
  return { normal, reflected, transmitted, angleIn, angleOut, R, T, tir }
}

/**
 * Analytic forward ray-segment intersection.
 * Returns { t, point } for the forward intersection (t > 0) along origin + t * direction, or null.
 */
export function intersectSegment(
  origin: Vec,
  direction: Vec,
  a: Vec,
  b: Vec,
): RayHitPoint | null {
  const ex = b.x - a.x
  const ey = b.y - a.y
  const denom = direction.x * ey - direction.y * ex

  const dirLenSq = direction.x * direction.x + direction.y * direction.y
  const edgeLenSq = ex * ex + ey * ey
  if (dirLenSq <= 1e-24 || edgeLenSq <= 1e-24) return null
  if (denom * denom <= 1e-24 * dirLenSq * edgeLenSq) return null

  const wx = a.x - origin.x
  const wy = a.y - origin.y

  const t = (wx * ey - wy * ex) / denom
  if (t <= EPS_T) return null

  const u = (wx * direction.y - wy * direction.x) / denom
  if (u < -EPS_SEG_U || u > 1 + EPS_SEG_U) return null

  return {
    t,
    point: {
      x: origin.x + t * direction.x,
      y: origin.y + t * direction.y,
    },
  }
}

/**
 * Numerically stable analytic forward ray-circle intersection.
 * Returns forward intersections (t > 0) sorted ascending by t.
 */
export function intersectCircle(
  origin: Vec,
  direction: Vec,
  center: Vec,
  radius: number,
): RayHitPoint[] {
  if (!(radius > 0)) return []
  const a = direction.x * direction.x + direction.y * direction.y
  if (a <= 1e-24) return []

  const mx = origin.x - center.x
  const my = origin.y - center.y
  const b = mx * direction.x + my * direction.y

  // Closest-approach formulation avoids catastrophic cancellation for large radii
  const tca = -b / a
  const px = mx + tca * direction.x
  const py = my + tca * direction.y
  const distSq = px * px + py * py
  const disc = radius * radius - distSq

  if (disc < 0) return []

  const halfChord = Math.sqrt(disc / a)
  const hits: RayHitPoint[] = []

  if (halfChord <= 1e-12) {
    if (tca > EPS_T) {
      hits.push({
        t: tca,
        point: {
          x: origin.x + tca * direction.x,
          y: origin.y + tca * direction.y,
        },
      })
    }
    return hits
  }

  const t1 = tca - halfChord
  const t2 = tca + halfChord

  if (t1 > EPS_T) {
    hits.push({
      t: t1,
      point: {
        x: origin.x + t1 * direction.x,
        y: origin.y + t1 * direction.y,
      },
    })
  }
  if (t2 > EPS_T) {
    hits.push({
      t: t2,
      point: {
        x: origin.x + t2 * direction.x,
        y: origin.y + t2 * direction.y,
      },
    })
  }

  return hits
}

// --- Geometry compilation & analytic broadphase ---

function aabbFromPoints(points: Vec[]): Aabb {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const p of points) {
    if (p.x < minX) minX = p.x
    if (p.y < minY) minY = p.y
    if (p.x > maxX) maxX = p.x
    if (p.y > maxY) maxY = p.y
  }
  return {
    minX: minX - AABB_PAD,
    minY: minY - AABB_PAD,
    maxX: maxX + AABB_PAD,
    maxY: maxY + AABB_PAD,
  }
}

function buildPolygonEdges(vertices: Vec[]): WorldEdge[] {
  const edges: WorldEdge[] = []
  const count = vertices.length
  if (count < 3) return edges

  // Ensure outward normals match winding sign (signedArea2 > 0 for clockwise in Y-down)
  let signedArea2 = 0
  for (let i = 0; i < count; i++) {
    const a = vertices[i]!
    const b = vertices[(i + 1) % count]!
    signedArea2 += cross(a, b)
  }
  const sign = signedArea2 >= 0 ? 1 : -1

  for (let i = 0; i < count; i++) {
    const a = vertices[i]!
    const b = vertices[(i + 1) % count]!
    const ex = b.x - a.x
    const ey = b.y - a.y
    const outwardNormal = normalize({ x: sign * ey, y: -sign * ex })
    edges.push({ a, b, outwardNormal })
  }
  return edges
}

function compilePrism(prism: Prism, glassIndex: number): CompiledGlass | null {
  if (!(prism.size > 0)) return null
  const worldVerts = prismVertices(prism.size).map((v) => localPoint(prism, v))
  return {
    kind: 'prism',
    id: prism.id,
    glassIndex,
    material: prism.material,
    index: prism.index,
    dispersion: prism.dispersion,
    aabb: aabbFromPoints(worldVerts),
    edges: buildPolygonEdges(worldVerts),
  }
}

function compileGuide(guide: Guide, glassIndex: number): CompiledGlass | null {
  if (!(guide.length > 0) || !(guide.height > 0)) return null
  const hx = guide.length / 2
  const hy = guide.height / 2
  const localVerts: Vec[] = [
    { x: -hx, y: -hy },
    { x: hx, y: -hy },
    { x: hx, y: hy },
    { x: -hx, y: hy },
  ]
  const worldVerts = localVerts.map((v) => localPoint(guide, v))
  return {
    kind: 'guide',
    id: guide.id,
    glassIndex,
    material: guide.material,
    index: guide.index,
    dispersion: guide.dispersion,
    aabb: aabbFromPoints(worldVerts),
    x: guide.x,
    y: guide.y,
    cos: Math.cos(guide.angle),
    sin: Math.sin(guide.angle),
    hx,
    hy,
    edges: buildPolygonEdges(worldVerts),
  }
}

function compileLens(lens: Lens, glassIndex: number): CompiledGlass | null {
  if (!(lens.height > 0) || !(lens.radius > 0)) return null
  const shape = lensShape(lens)
  const cos = Math.cos(lens.angle)
  const sin = Math.sin(lens.angle)
  // Rotated tight bound of the local [-vertex, +vertex] x [-half, +half] enclosing box
  const ex = Math.abs(cos) * shape.vertex + Math.abs(sin) * shape.half
  const ey = Math.abs(sin) * shape.vertex + Math.abs(cos) * shape.half
  return {
    kind: 'lens',
    id: lens.id,
    glassIndex,
    material: lens.material,
    index: lens.index,
    dispersion: lens.dispersion,
    aabb: {
      minX: lens.x - ex - AABB_PAD,
      minY: lens.y - ey - AABB_PAD,
      maxX: lens.x + ex + AABB_PAD,
      maxY: lens.y + ey + AABB_PAD,
    },
    x: lens.x,
    y: lens.y,
    cos,
    sin,
    half: shape.half,
    radius: shape.radius,
    edge: shape.edge,
    center: shape.center,
  }
}

function compileMirror(mirror: Mirror): CompiledMirror | null {
  if (!(mirror.length > 0)) return null
  const half = mirror.length / 2
  const a = localPoint(mirror, { x: 0, y: -half })
  const b = localPoint(mirror, { x: 0, y: half })
  const normal = { x: Math.cos(mirror.angle), y: Math.sin(mirror.angle) }
  return {
    kind: 'mirror',
    id: mirror.id,
    aabb: aabbFromPoints([a, b]),
    a,
    b,
    normal,
    reflectivity: clamp(mirror.reflectivity, 0, 1),
  }
}

function compileAperture(aperture: Aperture): CompiledAperture | null {
  if (!(aperture.length > 0)) return null
  const halfLen = aperture.length / 2
  const halfGap = clamp(aperture.gap / 2, 0, halfLen)
  if (halfGap >= halfLen - 1e-9) return null

  const blades: { a: Vec; b: Vec }[] = []
  const pts: Vec[] = []

  if (halfGap <= 1e-9) {
    const a = localPoint(aperture, { x: 0, y: -halfLen })
    const b = localPoint(aperture, { x: 0, y: halfLen })
    blades.push({ a, b })
    pts.push(a, b)
  } else {
    const topA = localPoint(aperture, { x: 0, y: -halfLen })
    const topB = localPoint(aperture, { x: 0, y: -halfGap })
    const botA = localPoint(aperture, { x: 0, y: halfGap })
    const botB = localPoint(aperture, { x: 0, y: halfLen })
    blades.push({ a: topA, b: topB }, { a: botA, b: botB })
    pts.push(topA, topB, botA, botB)
  }

  return {
    kind: 'aperture',
    id: aperture.id,
    aabb: aabbFromPoints(pts),
    blades,
    normal: { x: Math.cos(aperture.angle), y: Math.sin(aperture.angle) },
  }
}

function isGlassElement(el: CompiledElement): el is CompiledGlass {
  return el.kind === 'prism' || el.kind === 'guide' || el.kind === 'lens'
}

// --- Point containment for medium state ---

function glassContainsPoint(glass: CompiledGlass, p: Vec): boolean {
  if (
    p.x < glass.aabb.minX ||
    p.x > glass.aabb.maxX ||
    p.y < glass.aabb.minY ||
    p.y > glass.aabb.maxY
  ) {
    return false
  }

  if (glass.kind === 'prism') {
    for (const edge of glass.edges) {
      const signedDist =
        (p.x - edge.a.x) * edge.outwardNormal.x + (p.y - edge.a.y) * edge.outwardNormal.y
      if (signedDist >= 0) return false
    }
    return true
  }

  const dx = p.x - glass.x
  const dy = p.y - glass.y
  const lx = dx * glass.cos + dy * glass.sin
  const ly = -dx * glass.sin + dy * glass.cos

  if (glass.kind === 'guide') {
    return Math.abs(lx) < glass.hx && Math.abs(ly) < glass.hy
  }

  // Spherical lens exact interior (valid for both thin center >= 0 and thick center < 0)
  if (Math.abs(ly) >= glass.half) return false
  const radSqMinusY = glass.radius * glass.radius - ly * ly
  if (radSqMinusY <= 0) return false
  const spanX = Math.sqrt(radSqMinusY)
  const leftX = glass.center - spanX
  const rightX = -glass.center + spanX
  return lx > leftX && lx < rightX
}

function findContainingGlass(point: Vec, glasses: CompiledGlass[]): number[] {
  const inside: number[] = []
  for (const g of glasses) {
    if (glassContainsPoint(g, point)) {
      inside.push(g.glassIndex)
    }
  }
  return inside
}

function activeGlassIndex(inside: number[]): number {
  return inside.length > 0 ? inside[inside.length - 1]! : -1
}

function addGlassSorted(inside: number[], glassIndex: number): number[] {
  if (inside.includes(glassIndex)) return inside
  const next = inside.slice()
  let pos = next.length
  while (pos > 0 && next[pos - 1]! > glassIndex) {
    pos--
  }
  next.splice(pos, 0, glassIndex)
  return next
}

function removeGlassSorted(inside: number[], glassIndex: number): number[] {
  const idx = inside.indexOf(glassIndex)
  if (idx === -1) return inside
  const next = inside.slice()
  next.splice(idx, 1)
  return next
}

function reconcileTouchedGlass(
  candidate: number[],
  queryPoint: Vec,
  touchedIndices: number[],
  glasses: CompiledGlass[],
): number[] {
  let result = candidate
  for (const gIdx of touchedIndices) {
    const glass = glasses[gIdx]
    if (!glass) continue
    const actuallyInside = glassContainsPoint(glass, queryPoint)
    const markedInside = result.includes(gIdx)
    if (actuallyInside && !markedInside) {
      result = addGlassSorted(result, gIdx)
    } else if (!actuallyInside && markedInside) {
      result = removeGlassSorted(result, gIdx)
    }
  }
  return result
}

// --- Ray-AABB & Ray-Bounds utilities ---

function rayIntersectsAabb(
  origin: Vec,
  dir: Vec,
  invDx: number,
  invDy: number,
  aabb: Aabb,
  maxT: number,
): boolean {
  let tMin = -Infinity
  let tMax = maxT

  if (dir.x === 0) {
    if (origin.x < aabb.minX || origin.x > aabb.maxX) return false
  } else {
    let tx1 = (aabb.minX - origin.x) * invDx
    let tx2 = (aabb.maxX - origin.x) * invDx
    if (tx1 > tx2) {
      const tmp = tx1
      tx1 = tx2
      tx2 = tmp
    }
    if (tx1 > tMin) tMin = tx1
    if (tx2 < tMax) tMax = tx2
    if (tMin > tMax) return false
  }

  if (dir.y === 0) {
    if (origin.y < aabb.minY || origin.y > aabb.maxY) return false
  } else {
    let ty1 = (aabb.minY - origin.y) * invDy
    let ty2 = (aabb.maxY - origin.y) * invDy
    if (ty1 > ty2) {
      const tmp = ty1
      ty1 = ty2
      ty2 = tmp
    }
    if (ty1 > tMin) tMin = ty1
    if (ty2 < tMax) tMax = ty2
    if (tMin > tMax) return false
  }

  return tMax >= EPS_T && tMin <= maxT
}

function intersectBounds(
  origin: Vec,
  dir: Vec,
  bounds: Bounds,
): { tEnter: number; tExit: number } | null {
  if (bounds.minX >= bounds.maxX || bounds.minY >= bounds.maxY) return null

  let tMin = -Infinity
  let tMax = Infinity

  if (Math.abs(dir.x) < 1e-15) {
    if (origin.x < bounds.minX || origin.x > bounds.maxX) return null
  } else {
    const invX = 1 / dir.x
    let t1 = (bounds.minX - origin.x) * invX
    let t2 = (bounds.maxX - origin.x) * invX
    if (t1 > t2) {
      const tmp = t1
      t1 = t2
      t2 = tmp
    }
    if (t1 > tMin) tMin = t1
    if (t2 < tMax) tMax = t2
    if (tMin > tMax) return null
  }

  if (Math.abs(dir.y) < 1e-15) {
    if (origin.y < bounds.minY || origin.y > bounds.maxY) return null
  } else {
    const invY = 1 / dir.y
    let t1 = (bounds.minY - origin.y) * invY
    let t2 = (bounds.maxY - origin.y) * invY
    if (t1 > t2) {
      const tmp = t1
      t1 = t2
      t2 = tmp
    }
    if (t1 > tMin) tMin = t1
    if (t2 < tMax) tMax = t2
    if (tMin > tMax) return null
  }

  if (tMax <= EPS_T) return null
  return { tEnter: tMin, tExit: tMax }
}

function pointInBounds(p: Vec, bounds: Bounds): boolean {
  const eps = 1e-6
  return (
    p.x >= bounds.minX - eps &&
    p.x <= bounds.maxX + eps &&
    p.y >= bounds.minY - eps &&
    p.y <= bounds.maxY + eps
  )
}

function clipSegmentToBounds(
  from: Vec,
  to: Vec,
  bounds: Bounds,
): { from: Vec; to: Vec } | null {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (dx * dx + dy * dy <= 1e-24) return null

  let t0 = 0
  let t1 = 1

  const pVals = [-dx, dx, -dy, dy] as const
  const qVals = [
    from.x - bounds.minX,
    bounds.maxX - from.x,
    from.y - bounds.minY,
    bounds.maxY - from.y,
  ] as const

  for (let i = 0; i < 4; i++) {
    const p = pVals[i]!
    const q = qVals[i]!
    if (Math.abs(p) < 1e-15) {
      if (q < -1e-9) return null
    } else {
      const r = q / p
      if (p < 0) {
        if (r > t1) return null
        if (r > t0) t0 = r
      } else {
        if (r < t0) return null
        if (r < t1) t1 = r
      }
    }
  }

  if (t1 - t0 <= 1e-12) return null

  return {
    from: t0 <= 0 ? from : { x: from.x + t0 * dx, y: from.y + t0 * dy },
    to: t1 >= 1 ? to : { x: from.x + t1 * dx, y: from.y + t1 * dy },
  }
}

// --- Element analytic intersections ---

function intersectCompiledLens(
  origin: Vec,
  dir: Vec,
  lens: Extract<CompiledGlass, { kind: 'lens' }>,
  maxT: number,
): SurfaceHit | null {
  const dx = origin.x - lens.x
  const dy = origin.y - lens.y
  const lo: Vec = {
    x: dx * lens.cos + dy * lens.sin,
    y: -dx * lens.sin + dy * lens.cos,
  }
  const ld: Vec = {
    x: dir.x * lens.cos + dir.y * lens.sin,
    y: -dir.x * lens.sin + dir.y * lens.cos,
  }

  let bestT = maxT
  let bestLocalPt: Vec | null = null
  let bestLocalNormal: Vec | null = null

  // Left circular arc: center (+center, 0), facing branch near angle pi (x <= center)
  const leftCenter: Vec = { x: lens.center, y: 0 }
  for (const hit of intersectCircle(lo, ld, leftCenter, lens.radius)) {
    if (hit.t > bestT) break
    if (Math.abs(hit.point.y) <= lens.half + EPS_ARC && hit.point.x <= lens.center + EPS_ARC) {
      bestT = hit.t
      bestLocalPt = hit.point
      bestLocalNormal = normalize({
        x: (hit.point.x - lens.center) / lens.radius,
        y: hit.point.y / lens.radius,
      })
      break
    }
  }

  // Right circular arc: center (-center, 0), facing branch near angle 0 (x >= -center)
  const rightCenter: Vec = { x: -lens.center, y: 0 }
  for (const hit of intersectCircle(lo, ld, rightCenter, lens.radius)) {
    if (hit.t > bestT) break
    if (Math.abs(hit.point.y) <= lens.half + EPS_ARC && hit.point.x >= -lens.center - EPS_ARC) {
      bestT = hit.t
      bestLocalPt = hit.point
      bestLocalNormal = normalize({
        x: (hit.point.x + lens.center) / lens.radius,
        y: hit.point.y / lens.radius,
      })
      break
    }
  }

  // Top flat closure: y = -half, x in [-edge, +edge], outward normal (0, -1)
  const topHit = intersectSegment(
    lo,
    ld,
    { x: -lens.edge, y: -lens.half },
    { x: lens.edge, y: -lens.half },
  )
  if (topHit && topHit.t <= bestT) {
    bestT = topHit.t
    bestLocalPt = topHit.point
    bestLocalNormal = { x: 0, y: -1 }
  }

  // Bottom flat closure: y = +half, x in [-edge, +edge], outward normal (0, +1)
  const botHit = intersectSegment(
    lo,
    ld,
    { x: lens.edge, y: lens.half },
    { x: -lens.edge, y: lens.half },
  )
  if (botHit && botHit.t <= bestT) {
    bestT = botHit.t
    bestLocalPt = botHit.point
    bestLocalNormal = { x: 0, y: 1 }
  }

  if (!bestLocalPt || !bestLocalNormal) return null

  const worldPoint: Vec = {
    x: lens.x + bestLocalPt.x * lens.cos - bestLocalPt.y * lens.sin,
    y: lens.y + bestLocalPt.x * lens.sin + bestLocalPt.y * lens.cos,
  }
  const worldNormal = normalize({
    x: bestLocalNormal.x * lens.cos - bestLocalNormal.y * lens.sin,
    y: bestLocalNormal.x * lens.sin + bestLocalNormal.y * lens.cos,
  })

  return {
    t: bestT,
    point: worldPoint,
    outwardNormal: worldNormal,
    element: lens,
  }
}

function intersectCompiledElement(
  origin: Vec,
  dir: Vec,
  el: CompiledElement,
  maxT: number,
): SurfaceHit | null {
  switch (el.kind) {
    case 'prism':
    case 'guide': {
      let best: SurfaceHit | null = null
      let bestT = maxT
      for (const edge of el.edges) {
        const hit = intersectSegment(origin, dir, edge.a, edge.b)
        if (hit && hit.t <= bestT) {
          bestT = hit.t
          best = {
            t: hit.t,
            point: hit.point,
            outwardNormal: edge.outwardNormal,
            element: el,
          }
        }
      }
      return best
    }
    case 'lens':
      return intersectCompiledLens(origin, dir, el, maxT)
    case 'mirror': {
      const hit = intersectSegment(origin, dir, el.a, el.b)
      if (!hit || hit.t > maxT) return null
      return {
        t: hit.t,
        point: hit.point,
        outwardNormal: el.normal,
        element: el,
      }
    }
    case 'aperture': {
      let best: SurfaceHit | null = null
      let bestT = maxT
      for (const blade of el.blades) {
        const hit = intersectSegment(origin, dir, blade.a, blade.b)
        if (hit && hit.t <= bestT) {
          bestT = hit.t
          best = {
            t: hit.t,
            point: hit.point,
            outwardNormal: el.normal,
            element: el,
          }
        }
      }
      return best
    }
  }
}

function findNearestHits(
  origin: Vec,
  dir: Vec,
  elements: CompiledElement[],
  maxT: number,
): SurfaceHit[] {
  const invDx = dir.x !== 0 ? 1 / dir.x : Infinity
  const invDy = dir.y !== 0 ? 1 / dir.y : Infinity

  let minT = maxT
  const candidates: SurfaceHit[] = []

  for (const el of elements) {
    const searchLimit = Math.min(maxT, minT + EPS_COINCIDENT)
    if (!rayIntersectsAabb(origin, dir, invDx, invDy, el.aabb, searchLimit)) {
      continue
    }
    const hit = intersectCompiledElement(origin, dir, el, searchLimit)
    if (!hit) continue

    if (hit.t < minT) {
      minT = hit.t
    }
    candidates.push(hit)
  }

  if (candidates.length === 0) return candidates

  const threshold = minT + EPS_COINCIDENT
  const coincident: SurfaceHit[] = []
  for (const hit of candidates) {
    if (hit.t <= threshold) {
      coincident.push(hit)
    }
  }
  coincident.sort((a, b) => a.t - b.t)
  return coincident
}

// --- Power-prioritized binary max-heap for deterministic ray scheduling ---

function rayHigherPriority(a: QueuedRay, b: QueuedRay): boolean {
  if (a.power !== b.power) return a.power > b.power
  if (a.depth !== b.depth) return a.depth < b.depth
  return a.seq < b.seq
}

function heapPush(heap: QueuedRay[], item: QueuedRay): void {
  heap.push(item)
  let i = heap.length - 1
  while (i > 0) {
    const parent = (i - 1) >> 1
    if (rayHigherPriority(heap[i]!, heap[parent]!)) {
      const tmp = heap[parent]!
      heap[parent] = heap[i]!
      heap[i] = tmp
      i = parent
    } else {
      break
    }
  }
}

function heapPop(heap: QueuedRay[]): QueuedRay | undefined {
  if (heap.length === 0) return undefined
  const top = heap[0]!
  const last = heap.pop()!
  if (heap.length > 0) {
    heap[0] = last
    let i = 0
    const len = heap.length
    while (true) {
      let best = i
      const left = (i << 1) + 1
      const right = left + 1
      if (left < len && rayHigherPriority(heap[left]!, heap[best]!)) {
        best = left
      }
      if (right < len && rayHigherPriority(heap[right]!, heap[best]!)) {
        best = right
      }
      if (best === i) break
      const tmp = heap[i]!
      heap[i] = heap[best]!
      heap[best] = tmp
      i = best
    }
  }
  return top
}

/**
 * Trace all light sources through the 2D optical scene with exact analytic geometry,
 * Sellmeier/Cauchy dispersion, polarized Fresnel splitting, TIR, and bounds clipping.
 */
export function trace(elements: Element[], options: TraceOptions): TraceResult {
  const { bounds } = options
  const maxBounces = Math.max(0, Math.floor(options.maxBounces))
  const minPower = Math.max(0, options.minPower)
  const maxSegments = Math.max(0, Math.floor(options.maxSegments))

  const sources: Source[] = []
  const compiled: CompiledElement[] = []
  const glasses: CompiledGlass[] = []

  for (const el of elements) {
    switch (el.kind) {
      case 'source':
        sources.push(el)
        break
      case 'prism': {
        const c = compilePrism(el, glasses.length)
        if (c) {
          glasses.push(c)
          compiled.push(c)
        }
        break
      }
      case 'guide': {
        const c = compileGuide(el, glasses.length)
        if (c) {
          glasses.push(c)
          compiled.push(c)
        }
        break
      }
      case 'lens': {
        const c = compileLens(el, glasses.length)
        if (c) {
          glasses.push(c)
          compiled.push(c)
        }
        break
      }
      case 'mirror': {
        const c = compileMirror(el)
        if (c) compiled.push(c)
        break
      }
      case 'aperture': {
        const c = compileAperture(el)
        if (c) compiled.push(c)
        break
      }
    }
  }

  // Per-wavelength refractive index lookup cache across glass elements
  const nCache = new Map<number, Float64Array>()
  const getIndicesForWavelength = (wavelength: number): Float64Array => {
    let table = nCache.get(wavelength)
    if (!table) {
      table = new Float64Array(glasses.length)
      for (let i = 0; i < glasses.length; i++) {
        const g = glasses[i]!
        table[i] = indexAt(g.material, wavelength, g.index, g.dispersion)
      }
      nCache.set(wavelength, table)
    }
    return table
  }

  const queue: QueuedRay[] = []
  let seq = 0
  let emitted = 0

  // Emit primary rays from all sources
  for (const source of sources) {
    if (!(source.power > 0)) continue
    const sampleCount = Math.max(1, Math.round(source.samples))
    const channels: readonly number[] =
      source.spectrum === 'white' ? WHITE_CHANNELS : [source.wavelength]
    const totalRays = sampleCount * channels.length
    if (totalRays <= 0) continue

    const rayPower = source.power / totalRays
    if (rayPower < minPower) continue

    const halfPower = rayPower * 0.5

    for (let s = 0; s < sampleCount; s++) {
      // Midpoint sampling over [-0.5, +0.5]
      const fraction = (s + 0.5) / sampleCount - 0.5
      const origin = localPoint(source, { x: 0, y: fraction * source.width })
      const rayAngle = source.angle + fraction * source.spread
      const dir: Vec = { x: Math.cos(rayAngle), y: Math.sin(rayAngle) }

      // Probe slightly forward so sources placed directly on a glass face start in the true medium
      const probe = offsetPoint(origin, dir, EPS_T * 2)
      const initialInside = findContainingGlass(probe, glasses)

      for (const wavelength of channels) {
        emitted++
        heapPush(queue, {
          origin,
          queryOrigin: origin,
          dir,
          wavelength,
          powerS: halfPower,
          powerP: halfPower,
          power: rayPower,
          sourceId: source.id,
          depth: 0,
          inside: initialInside,
          seq: seq++,
        })
      }
    }
  }

  const segments: Segment[] = []
  const interactions: Interaction[] = []
  let truncated = false

  while (queue.length > 0) {
    if (segments.length >= maxSegments) {
      truncated = true
      break
    }

    const ray = heapPop(queue)!
    const nTable = getIndicesForWavelength(ray.wavelength)

    let curQueryOrigin = ray.queryOrigin
    let curInside = ray.inside

    for (let ghostStep = 0; ghostStep < MAX_GHOST_STEPS; ghostStep++) {
      const boundsSpan = intersectBounds(curQueryOrigin, ray.dir, bounds)
      if (!boundsSpan) break

      const maxT = boundsSpan.tExit
      const hits = findNearestHits(curQueryOrigin, ray.dir, compiled, maxT)

      if (hits.length === 0) {
        const exitPoint = offsetPoint(curQueryOrigin, ray.dir, maxT)
        const clipped = clipSegmentToBounds(ray.origin, exitPoint, bounds)
        if (clipped) {
          segments.push({
            from: clipped.from,
            to: clipped.to,
            wavelength: ray.wavelength,
            power: ray.power,
            sourceId: ray.sourceId,
            depth: ray.depth,
          })
        }
        break
      }

      // Non-glass hits (aperture / mirror) take precedence if coincident with glass boundaries
      const apertureHit = hits.find((h) => h.element.kind === 'aperture')
      if (apertureHit) {
        const clipped = clipSegmentToBounds(ray.origin, apertureHit.point, bounds)
        if (clipped) {
          segments.push({
            from: clipped.from,
            to: clipped.to,
            wavelength: ray.wavelength,
            power: ray.power,
            sourceId: ray.sourceId,
            depth: ray.depth,
          })
        }
        if (pointInBounds(apertureHit.point, bounds)) {
          const nOut = apertureHit.outwardNormal
          const normal: Vec =
            dot(ray.dir, nOut) > 0 ? { x: -nOut.x, y: -nOut.y } : nOut
          const angleIn = Math.acos(clamp(-dot(ray.dir, normal), 0, 1))
          const activeIdx = activeGlassIndex(curInside)
          const nCur = activeIdx >= 0 ? nTable[activeIdx]! : 1
          interactions.push({
            point: apertureHit.point,
            normal,
            incoming: ray.dir,
            angleIn,
            angleOut: null,
            n1: nCur,
            n2: nCur,
            wavelength: ray.wavelength,
            power: ray.power,
            R: 0,
            T: 0,
            tir: false,
            elementId: apertureHit.element.id,
            depth: ray.depth,
          })
        }
        break
      }

      const mirrorHit = hits.find((h) => h.element.kind === 'mirror')
      if (mirrorHit && mirrorHit.element.kind === 'mirror') {
        const clipped = clipSegmentToBounds(ray.origin, mirrorHit.point, bounds)
        if (clipped) {
          segments.push({
            from: clipped.from,
            to: clipped.to,
            wavelength: ray.wavelength,
            power: ray.power,
            sourceId: ray.sourceId,
            depth: ray.depth,
          })
        }

        const nOut = mirrorHit.outwardNormal
        const normal: Vec =
          dot(ray.dir, nOut) > 0 ? { x: -nOut.x, y: -nOut.y } : nOut
        const cosI = clamp(-dot(ray.dir, normal), 0, 1)
        const angleIn = Math.acos(cosI)
        const reflected = normalize(
          {
            x: ray.dir.x + 2 * cosI * normal.x,
            y: ray.dir.y + 2 * cosI * normal.y,
          },
          { x: -ray.dir.x, y: -ray.dir.y },
        )
        const reflectivity = mirrorHit.element.reflectivity
        const activeIdx = activeGlassIndex(curInside)
        const nCur = activeIdx >= 0 ? nTable[activeIdx]! : 1

        if (pointInBounds(mirrorHit.point, bounds)) {
          interactions.push({
            point: mirrorHit.point,
            normal,
            incoming: ray.dir,
            ...(reflectivity > 0 ? { reflected } : {}),
            angleIn,
            angleOut: null,
            n1: nCur,
            n2: nCur,
            wavelength: ray.wavelength,
            power: ray.power,
            R: reflectivity,
            T: 0,
            tir: false,
            elementId: mirrorHit.element.id,
            depth: ray.depth,
          })
        }

        const refS = ray.powerS * reflectivity
        const refP = ray.powerP * reflectivity
        const refPower = refS + refP
        if (refPower >= minPower) {
          if (ray.depth + 1 <= maxBounces) {
            const refQuery = offsetPoint(mirrorHit.point, normal, EPS_OFFSET)
            heapPush(queue, {
              origin: mirrorHit.point,
              queryOrigin: refQuery,
              dir: reflected,
              wavelength: ray.wavelength,
              powerS: refS,
              powerP: refP,
              power: refPower,
              sourceId: ray.sourceId,
              depth: ray.depth + 1,
              inside: curInside,
              seq: seq++,
            })
          } else {
            truncated = true
          }
        }
        break
      }

      // Dielectric glass hit(s)
      const glassHits: (SurfaceHit & { element: CompiledGlass })[] = []
      const touchedIndices: number[] = []
      let nextInside = curInside
      let hasTangentGraze = false

      for (const hit of hits) {
        if (!isGlassElement(hit.element)) continue
        glassHits.push(hit as SurfaceHit & { element: CompiledGlass })
        const gIdx = hit.element.glassIndex
        touchedIndices.push(gIdx)

        const dDotN = dot(ray.dir, hit.outwardNormal)
        if (Math.abs(dDotN) < EPS_GRAZE) {
          hasTangentGraze = true
        } else if (dDotN < 0) {
          nextInside = addGlassSorted(nextInside, gIdx)
        } else {
          nextInside = removeGlassSorted(nextInside, gIdx)
        }
      }

      if (glassHits.length === 0) break

      const activeBefore = activeGlassIndex(curInside)
      const activeAfter = activeGlassIndex(nextInside)

      // Buried lower-priority boundary or exact tangent graze: no active medium change
      if (activeBefore === activeAfter) {
        const primary = glassHits[0]!
        if (hasTangentGraze) {
          curQueryOrigin = offsetPoint(
            offsetPoint(primary.point, primary.outwardNormal, EPS_OFFSET),
            ray.dir,
            EPS_OFFSET,
          )
        } else {
          curQueryOrigin = offsetPoint(primary.point, ray.dir, EPS_OFFSET)
        }
        curInside = reconcileTouchedGlass(nextInside, curQueryOrigin, touchedIndices, glasses)
        continue
      }

      // Select governing boundary for normal and metadata
      const mainHit =
        glassHits.find((h) => h.element.glassIndex === activeAfter) ??
        glassHits.find((h) => h.element.glassIndex === activeBefore) ??
        glassHits[0]!

      const n1 = activeBefore >= 0 ? nTable[activeBefore]! : 1
      const n2 = activeAfter >= 0 ? nTable[activeAfter]! : 1
      const opt = computeFresnelInterface(ray.dir, mainHit.outwardNormal, n1, n2)

      // Polarized s/p Fresnel power split with exact energy conservation
      const refS = ray.powerS * opt.Rs
      const refP = ray.powerP * opt.Rp
      const refPower = refS + refP
      const trS = opt.tir ? 0 : ray.powerS * (1 - opt.Rs)
      const trP = opt.tir ? 0 : ray.powerP * (1 - opt.Rp)
      const trPower = trS + trP

      const effR = ray.power > 0 ? clamp(refPower / ray.power, 0, 1) : opt.R
      const effT = opt.tir ? 0 : 1 - effR

      const clipped = clipSegmentToBounds(ray.origin, mainHit.point, bounds)
      if (clipped) {
        segments.push({
          from: clipped.from,
          to: clipped.to,
          wavelength: ray.wavelength,
          power: ray.power,
          sourceId: ray.sourceId,
          depth: ray.depth,
        })
      }

      if (pointInBounds(mainHit.point, bounds)) {
        interactions.push({
          point: mainHit.point,
          normal: opt.normal,
          incoming: ray.dir,
          reflected: opt.reflected,
          ...(opt.transmitted ? { transmitted: opt.transmitted } : {}),
          angleIn: opt.angleIn,
          angleOut: opt.angleOut,
          n1,
          n2,
          wavelength: ray.wavelength,
          power: ray.power,
          R: effR,
          T: effT,
          tir: opt.tir,
          elementId: mainHit.element.id,
          depth: ray.depth,
        })
      }

      // Enqueue reflected ray (stays in incident medium, offset along +opt.normal)
      if (refPower >= minPower) {
        if (ray.depth + 1 <= maxBounces) {
          const refQuery = offsetPoint(mainHit.point, opt.normal, EPS_OFFSET)
          const refInside = reconcileTouchedGlass(curInside, refQuery, touchedIndices, glasses)
          heapPush(queue, {
            origin: mainHit.point,
            queryOrigin: refQuery,
            dir: opt.reflected,
            wavelength: ray.wavelength,
            powerS: refS,
            powerP: refP,
            power: refPower,
            sourceId: ray.sourceId,
            depth: ray.depth + 1,
            inside: refInside,
            seq: seq++,
          })
        } else {
          truncated = true
        }
      }

      // Enqueue transmitted ray (enters next medium, offset along -opt.normal)
      if (!opt.tir && opt.transmitted && trPower >= minPower) {
        if (ray.depth + 1 <= maxBounces) {
          const trQuery = offsetPoint(mainHit.point, opt.normal, -EPS_OFFSET)
          const trInside = reconcileTouchedGlass(nextInside, trQuery, touchedIndices, glasses)
          heapPush(queue, {
            origin: mainHit.point,
            queryOrigin: trQuery,
            dir: opt.transmitted,
            wavelength: ray.wavelength,
            powerS: trS,
            powerP: trP,
            power: trPower,
            sourceId: ray.sourceId,
            depth: ray.depth + 1,
            inside: trInside,
            seq: seq++,
          })
        } else {
          truncated = true
        }
      }

      break
    }
  }

  return { segments, interactions, emitted, truncated }
}
