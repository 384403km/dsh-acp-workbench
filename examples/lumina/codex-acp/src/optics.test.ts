import { describe, expect, it } from 'vitest'
import {
  WHITE_CHANNELS,
  lensShape,
  makeElement,
  type Aperture,
  type Guide,
  type Interaction,
  type Lens,
  type Mirror,
  type Source,
  type TraceOptions,
  type TraceResult,
  type Vec,
} from './model'
import {
  indexAt,
  interfaceOptics,
  intersectCircle,
  intersectSegment,
  trace,
} from './optics'

const DEG = Math.PI / 180
const EPS = 1e-7

function vec(x: number, y: number): Vec {
  return { x, y }
}

function unit(angle: number): Vec {
  return { x: Math.cos(angle), y: Math.sin(angle) }
}

function len(v: Vec): number {
  return Math.hypot(v.x, v.y)
}

function dot(a: Vec, b: Vec): number {
  return a.x * b.x + a.y * b.y
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function angleBetween(a: Vec, b: Vec): number {
  const denominator = len(a) * len(b)
  if (denominator === 0) return Number.NaN
  return Math.acos(clamp(dot(a, b) / denominator, -1, 1))
}

function expectFiniteNumber(value: number): void {
  expect(Number.isFinite(value)).toBe(true)
}

function expectFiniteVec(v: Vec): void {
  expectFiniteNumber(v.x)
  expectFiniteNumber(v.y)
}

function expectUnitVec(v: Vec): void {
  expectFiniteVec(v)
  expect(len(v)).toBeCloseTo(1, 9)
}

function expectFiniteInteraction(hit: Interaction): void {
  expectFiniteVec(hit.point)
  expectUnitVec(hit.normal)
  expectUnitVec(hit.incoming)
  if (hit.reflected) expectUnitVec(hit.reflected)
  if (hit.transmitted) expectUnitVec(hit.transmitted)
  expectFiniteNumber(hit.angleIn)
  expect(hit.angleIn).toBeGreaterThanOrEqual(0)
  expect(hit.angleIn).toBeLessThanOrEqual(Math.PI / 2 + EPS)
  if (hit.angleOut !== null) {
    expectFiniteNumber(hit.angleOut)
    expect(hit.angleOut).toBeGreaterThanOrEqual(0)
    expect(hit.angleOut).toBeLessThanOrEqual(Math.PI / 2 + EPS)
  }
  expectFiniteNumber(hit.n1)
  expectFiniteNumber(hit.n2)
  expectFiniteNumber(hit.wavelength)
  expectFiniteNumber(hit.power)
  expect(hit.power).toBeGreaterThanOrEqual(0)
  expectFiniteNumber(hit.R)
  expectFiniteNumber(hit.T)
  expect(hit.R).toBeGreaterThanOrEqual(-EPS)
  expect(hit.R).toBeLessThanOrEqual(1 + EPS)
  expect(hit.T).toBeGreaterThanOrEqual(-EPS)
  expect(hit.T).toBeLessThanOrEqual(1 + EPS)
  expect(typeof hit.elementId).toBe('string')
  expectFiniteNumber(hit.depth)
  expect(hit.depth).toBeGreaterThanOrEqual(0)

  if (hit.tir) {
    expect(hit.transmitted ?? null).toBeNull()
    expect(hit.angleOut).toBeNull()
    expect(hit.R).toBeCloseTo(1, 6)
    expect(hit.T).toBeCloseTo(0, 6)
  }
}

function expectFiniteTrace(result: TraceResult): void {
  expect(Array.isArray(result.segments)).toBe(true)
  expect(Array.isArray(result.interactions)).toBe(true)
  expectFiniteNumber(result.emitted)
  expect(result.emitted).toBeGreaterThanOrEqual(0)
  expect(typeof result.truncated).toBe('boolean')

  for (const segment of result.segments) {
    expectFiniteVec(segment.from)
    expectFiniteVec(segment.to)
    expectFiniteNumber(segment.wavelength)
    expectFiniteNumber(segment.power)
    expect(segment.power).toBeGreaterThanOrEqual(0)
    expect(typeof segment.sourceId).toBe('string')
    expectFiniteNumber(segment.depth)
    expect(segment.depth).toBeGreaterThanOrEqual(0)
  }

  for (const hit of result.interactions) expectFiniteInteraction(hit)
}

function expectBounded(result: TraceResult, options: TraceOptions): void {
  expect(result.segments.length).toBeLessThanOrEqual(options.maxSegments)
  for (const hit of result.interactions) {
    expect(hit.depth).toBeLessThanOrEqual(options.maxBounces)
  }
}

function traceOptions(overrides: Partial<TraceOptions> = {}): TraceOptions {
  return {
    bounds: { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000 },
    maxBounces: 12,
    minPower: 1e-8,
    maxSegments: 5000,
    ...overrides,
  }
}

function makeSource(
  x: number,
  y: number,
  angle = 0,
  overrides: Partial<Source> = {},
): Source {
  return {
    ...(makeElement('source', x, y, overrides.id ?? 'source') as Source),
    width: 0,
    samples: 1,
    spread: 0,
    spectrum: 'mono',
    wavelength: 540,
    power: 1,
    ...overrides,
    x,
    y,
    angle,
  }
}

function makeMirror(
  x: number,
  y: number,
  angle = 0,
  overrides: Partial<Mirror> = {},
): Mirror {
  return {
    ...(makeElement('mirror', x, y, overrides.id ?? 'mirror') as Mirror),
    length: 200,
    reflectivity: 0.97,
    ...overrides,
    x,
    y,
    angle,
  }
}

function makeAperture(
  x: number,
  y: number,
  angle = 0,
  overrides: Partial<Aperture> = {},
): Aperture {
  return {
    ...(makeElement('aperture', x, y, overrides.id ?? 'aperture') as Aperture),
    length: 180,
    gap: 20,
    ...overrides,
    x,
    y,
    angle,
  }
}

function makeGuide(
  x: number,
  y: number,
  angle = 0,
  overrides: Partial<Guide> = {},
): Guide {
  return {
    ...(makeElement('guide', x, y, overrides.id ?? 'guide') as Guide),
    length: 380,
    height: 85,
    material: 'BK7',
    index: 1.52,
    dispersion: 0.006,
    ...overrides,
    x,
    y,
    angle,
  }
}

function makeLens(
  x: number,
  y: number,
  angle = 0,
  overrides: Partial<Lens> = {},
): Lens {
  return {
    ...(makeElement('lens', x, y, overrides.id ?? 'lens') as Lens),
    radius: 150,
    height: 142,
    thickness: 48,
    material: 'BK7',
    index: 1.52,
    dispersion: 0.006,
    ...overrides,
    x,
    y,
    angle,
  }
}

function maxEndpointX(result: TraceResult): number {
  let maximum = -Infinity
  for (const segment of result.segments) {
    maximum = Math.max(maximum, segment.from.x, segment.to.x)
  }
  return maximum
}

function roundKey(value: number): string {
  return value.toFixed(5)
}

describe('indexAt', () => {
  it('applies the custom Cauchy offset in micrometres exactly', () => {
    const index = 1.62
    const dispersion = 0.013
    const wavelength = 420
    const lambdaUm = wavelength / 1000
    const expected =
      index + dispersion * (1 / (lambdaUm * lambdaUm) - 1 / (0.58756 * 0.58756))

    expect(indexAt('custom', wavelength, index, dispersion)).toBeCloseTo(
      expected,
      12,
    )
    expect(indexAt('custom', 587.56, index, dispersion)).toBeCloseTo(index, 12)
    expect(indexAt('custom', 700, index, dispersion)).toBeCloseTo(
      index + dispersion * (1 / 0.49 - 1 / (0.58756 * 0.58756)),
      12,
    )
  })

  it('reports normal dispersion and the expected glass families', () => {
    for (const material of ['BK7', 'SF11', 'diamond'] as const) {
      const blue = indexAt(material, 400)
      const green = indexAt(material, 540)
      const red = indexAt(material, 700)
      expectFiniteNumber(blue)
      expectFiniteNumber(green)
      expectFiniteNumber(red)
      expect(blue).toBeGreaterThan(green)
      expect(green).toBeGreaterThan(red)
      expect(blue).toBeGreaterThan(1)
    }

    expect(indexAt('BK7', 587.56)).toBeCloseTo(1.5168, 3)
    expect(indexAt('SF11', 587.56)).toBeCloseTo(1.7847, 3)
    expect(indexAt('diamond', 587.56)).toBeGreaterThan(2.3)
    expect(indexAt('diamond', 587.56)).toBeLessThan(2.5)
    expect(indexAt('SF11', 540)).toBeGreaterThan(indexAt('BK7', 540))
  })
})

describe('interfaceOptics', () => {
  it('matches Snell law absolutely at normal and oblique incidence', () => {
    const n1 = 1
    const n2 = 1.5
    for (const degrees of [0, 10, 30, 45, 70]) {
      const incidence = degrees * DEG
      const incoming = unit(incidence)
      const result = interfaceOptics(incoming, vec(-1, 0), n1, n2)
      const expectedOut = Math.asin((n1 / n2) * Math.sin(incidence))

      expect(result.tir).toBe(false)
      expect(result.transmitted).not.toBeNull()
      expect(result.angleIn).toBeCloseTo(incidence, 8)
      expect(result.angleOut).not.toBeNull()
      expect(Math.abs((result.angleOut ?? NaN) - expectedOut)).toBeLessThan(1e-7)
      expect(result.normal).toBeDefined()
      expectUnitVec(result.normal)
      expectUnitVec(result.reflected)
      expectUnitVec(result.transmitted as Vec)
      expect(result.R).toBeCloseTo(1 - result.T, 10)
      expect(result.R).toBeGreaterThanOrEqual(0)
      expect(result.T).toBeGreaterThan(0)

      const measured = Math.atan2(
        Math.abs((result.transmitted as Vec).y),
        Math.abs((result.transmitted as Vec).x),
      )
      expect(Math.abs(measured - expectedOut)).toBeLessThan(1e-7)
    }
  })

  it('transmits just below and reflects totally just above the critical angle', () => {
    const n1 = 1.5
    const n2 = 1
    const critical = Math.asin(n2 / n1)

    const below = interfaceOptics(
      unit(critical - 0.25 * DEG),
      vec(-1, 0),
      n1,
      n2,
    )
    expect(below.tir).toBe(false)
    expect(below.transmitted).not.toBeNull()
    expect(below.angleOut).not.toBeNull()
    expect(below.angleOut as number).toBeLessThan(Math.PI / 2)
    expect(below.angleOut as number).toBeGreaterThan(80 * DEG)
    expect(below.R + below.T).toBeCloseTo(1, 10)
    expect(below.T).toBeGreaterThan(0)

    const above = interfaceOptics(
      unit(critical + 0.25 * DEG),
      vec(-1, 0),
      n1,
      n2,
    )
    expect(above.tir).toBe(true)
    expect(above.transmitted).toBeNull()
    expect(above.angleOut).toBeNull()
    expect(above.R).toBeCloseTo(1, 10)
    expect(above.T).toBeCloseTo(0, 10)

    const reverse = interfaceOptics(unit(80 * DEG), vec(-1, 0), 1, 1.5)
    expect(reverse.tir).toBe(false)
    expect(reverse.transmitted).not.toBeNull()
    expect(reverse.R + reverse.T).toBeCloseTo(1, 10)
  })

  it('conserves Fresnel power at normal and oblique incidence', () => {
    const normal = interfaceOptics(vec(1, 0), vec(-1, 0), 1, 1.5)
    expect(normal.R).toBeCloseTo(0.04, 10)
    expect(normal.T).toBeCloseTo(0.96, 10)
    expect(normal.R + normal.T).toBeCloseTo(1, 12)
    expect(normal.angleIn).toBeCloseTo(0, 9)
    expect(normal.angleOut).toBeCloseTo(0, 9)
    expect(normal.reflected.x).toBeLessThan(0)
    expect(Math.abs(normal.reflected.y)).toBeLessThan(1e-10)
    expect((normal.transmitted as Vec).x).toBeGreaterThan(0)
    expect(Math.abs((normal.transmitted as Vec).y)).toBeLessThan(1e-10)

    const oblique = interfaceOptics(unit(75 * DEG), vec(-1, 0), 1, 1.5)
    expect(oblique.R).toBeGreaterThan(normal.R)
    expect(oblique.R).toBeLessThan(1)
    expect(oblique.T).toBeGreaterThan(0)
    expect(oblique.R + oblique.T).toBeCloseTo(1, 12)
    expect(oblique.angleIn).toBeCloseTo(75 * DEG, 8)
    expect(oblique.angleOut).toBeCloseTo(
      Math.asin(Math.sin(75 * DEG) / 1.5),
      8,
    )
    expectUnitVec(oblique.reflected)
    expectUnitVec(oblique.transmitted as Vec)

    const denseToSparse = interfaceOptics(unit(30 * DEG), vec(-1, 0), 1.5, 1)
    expect(denseToSparse.tir).toBe(false)
    expect(denseToSparse.R + denseToSparse.T).toBeCloseTo(1, 12)
    expect(denseToSparse.angleOut).toBeCloseTo(
      Math.asin(1.5 * Math.sin(30 * DEG)),
      8,
    )
  })

  it('bends blue more than red and SF11 more than BK7', () => {
    const incidence = 55 * DEG
    const blueIndex = indexAt('BK7', 400)
    const redIndex = indexAt('BK7', 700)
    const blue = interfaceOptics(unit(incidence), vec(-1, 0), 1, blueIndex)
    const red = interfaceOptics(unit(incidence), vec(-1, 0), 1, redIndex)

    expect(blue.angleOut).not.toBeNull()
    expect(red.angleOut).not.toBeNull()
    expect(blue.angleOut as number).toBeLessThan(red.angleOut as number)
    expect(blue.angleOut as number).toBeCloseTo(
      Math.asin(Math.sin(incidence) / blueIndex),
      8,
    )
    expect(red.angleOut as number).toBeCloseTo(
      Math.asin(Math.sin(incidence) / redIndex),
      8,
    )

    const sfBlueIndex = indexAt('SF11', 400)
    const sfBlue = interfaceOptics(unit(incidence), vec(-1, 0), 1, sfBlueIndex)
    expect(sfBlue.angleOut).not.toBeNull()
    expect(sfBlue.angleOut as number).toBeLessThan(blue.angleOut as number)
    expect(Math.abs(incidence - (sfBlue.angleOut as number))).toBeGreaterThan(
      Math.abs(incidence - (blue.angleOut as number)),
    )
    expect(sfBlue.angleOut as number).toBeCloseTo(
      Math.asin(Math.sin(incidence) / sfBlueIndex),
      8,
    )
  })
})

describe('analytic intersections', () => {
  it('finds forward segment hits, including endpoints, and rejects collinear rays', () => {
    const a = vec(0, 0)
    const b = vec(10, 0)

    const middle = intersectSegment(vec(5, -5), vec(0, 1), a, b)
    expect(middle).not.toBeNull()
    expect(middle?.t).toBeCloseTo(5, 10)
    expect(middle?.point.x).toBeCloseTo(5, 10)
    expect(middle?.point.y).toBeCloseTo(0, 10)

    const endpoint = intersectSegment(vec(10, -5), vec(0, 1), a, b)
    expect(endpoint).not.toBeNull()
    expect(endpoint?.t).toBeCloseTo(5, 10)
    expect(endpoint?.point.x).toBeCloseTo(10, 10)

    const vertical = intersectSegment(vec(2, -4), vec(0, 1), a, b)
    expect(vertical).not.toBeNull()
    expect(vertical?.t).toBeCloseTo(4, 10)
    expect(vertical?.point.x).toBeCloseTo(2, 10)
    expect(vertical?.point.y).toBeCloseTo(0, 10)

    expect(intersectSegment(vec(0, 1), vec(1, 0), a, b)).toBeNull()
    expect(intersectSegment(vec(15, 0), vec(1, 0), a, b)).toBeNull()
    expect(intersectSegment(vec(-5, 0), vec(-1, 0), a, b)).toBeNull()
    expect(intersectSegment(vec(5, 5), vec(-1, 0), a, b)).toBeNull()
    expect(intersectSegment(vec(-5, 0), vec(1, 0), a, b)).toBeNull()

    const nearEndpoint = intersectSegment(vec(9.999, -1), vec(0, 1), a, b)
    expect(nearEndpoint).not.toBeNull()
    expect(nearEndpoint?.t).toBeCloseTo(1, 9)
    expect(nearEndpoint?.point.x).toBeCloseTo(9.999, 9)
  })

  it('returns sorted forward circle roots, including near-tangent cases', () => {
    const center = vec(0, 0)
    const roots = intersectCircle(vec(-10, 0), vec(1, 0), center, 2)
    expect(roots.length).toBe(2)
    expect(roots[0].t).toBeLessThan(roots[1].t)
    expect(roots[0].t).toBeCloseTo(8, 9)
    expect(roots[1].t).toBeCloseTo(12, 9)
    expect(roots[0].point.x).toBeCloseTo(-2, 9)
    expect(roots[1].point.x).toBeCloseTo(2, 9)
    for (const root of roots) {
      expect(root.t).toBeGreaterThan(0)
      expect(Math.hypot(root.point.x, root.point.y)).toBeCloseTo(2, 9)
      expect(root.t).toBeCloseTo(root.point.x + 10, 9)
    }

    const tangent = intersectCircle(vec(-10, 2), vec(1, 0), center, 2)
    expect(tangent.length).toBeGreaterThanOrEqual(1)
    expect(tangent.length).toBeLessThanOrEqual(2)
    for (const root of tangent) {
      expect(root.t).toBeCloseTo(10, 8)
      expect(root.point.x).toBeCloseTo(0, 8)
      expect(root.point.y).toBeCloseTo(2, 8)
    }

    const nearTangent = intersectCircle(vec(-10, 1.999), vec(1, 0), center, 2)
    expect(nearTangent.length).toBe(2)
    expect(nearTangent[0].t).toBeLessThan(nearTangent[1].t)
    for (const root of nearTangent) {
      expect(root.t).toBeGreaterThan(9.9)
      expect(root.t).toBeLessThan(10.1)
      expect(Math.hypot(root.point.x, root.point.y)).toBeCloseTo(2, 8)
    }

    expect(intersectCircle(vec(-10, 2.001), vec(1, 0), center, 2)).toEqual([])

    const inside = intersectCircle(vec(0, 0), vec(1, 0), center, 2)
    expect(inside.length).toBe(1)
    expect(inside[0].t).toBeCloseTo(2, 9)
    expect(inside[0].point.x).toBeCloseTo(2, 9)
  })
})

describe('trace', () => {
  it('bounces between two mirrors without cycles or zero-length self hits', () => {
    const source = makeSource(100, 0, 20 * DEG, { id: 'source' })
    const left = makeMirror(0, 0, 0, { id: 'left', length: 1400 })
    const right = makeMirror(200, 0, 0, { id: 'right', length: 1400 })
    const options = traceOptions({
      bounds: { minX: -100, minY: -400, maxX: 300, maxY: 900 },
      maxBounces: 5,
      maxSegments: 100,
    })
    const result = trace([source, left, right], options)

    expectFiniteTrace(result)
    expectBounded(result, options)

    const hits = result.interactions.filter(
      (hit) => hit.elementId === 'left' || hit.elementId === 'right',
    )
    expect(hits.length).toBeGreaterThanOrEqual(3)
    expect(hits.length).toBe(options.maxBounces + 1)
    expect(Math.max(...result.segments.map(segment => segment.depth))).toBe(options.maxBounces)
    expect(result.truncated).toBe(true)

    const ordered = [...hits].sort((a, b) => a.point.y - b.point.y)
    expect(Math.abs(ordered[0].point.x - 200)).toBeLessThan(1e-6)
    for (let index = 0; index < ordered.length; index += 1) {
      const expectedX = index % 2 === 0 ? 200 : 0
      expect(Math.abs(ordered[index].point.x - expectedX)).toBeLessThan(1e-6)
      if (index > 0) {
        expect(ordered[index].point.y - ordered[index - 1].point.y).toBeGreaterThan(
          1,
        )
      }
    }

    const keys = new Set(hits.map((hit) => `${roundKey(hit.point.x)}:${roundKey(hit.point.y)}`))
    expect(keys.size).toBe(hits.length)

    for (const segment of result.segments) {
      expect(Math.hypot(segment.to.x - segment.from.x, segment.to.y - segment.from.y)).toBeGreaterThan(
        1e-7,
      )
    }
  })

  it('keeps a source born inside a guide bouncing by TIR until it exits', () => {
    const guide = makeGuide(0, 0, 0, {
      id: 'guide',
      length: 380,
      height: 85,
      material: 'BK7',
      index: 1.52,
      dispersion: 0.006,
    })
    const source = makeSource(-100, 0, 30 * DEG, { id: 'inside-source' })
    const options = traceOptions({
      bounds: { minX: -300, minY: -200, maxX: 400, maxY: 200 },
      maxBounces: 20,
      maxSegments: 200,
    })
    const result = trace([source, guide], options)

    expectFiniteTrace(result)
    expectBounded(result, options)

    const guideHits = result.interactions.filter(
      (hit) => hit.elementId === 'guide',
    )
    const wallHits = guideHits.filter(
      (hit) => Math.abs(Math.abs(hit.point.y) - guide.height / 2) < 1e-6,
    )
    expect(wallHits.length).toBeGreaterThanOrEqual(2)
    for (const hit of wallHits) {
      expect(Math.abs(hit.point.x)).toBeLessThanOrEqual(guide.length / 2 + 1e-6)
      expect(hit.tir).toBe(true)
      expect(hit.transmitted ?? null).toBeNull()
    }

    const end = guideHits.find(hit => Math.abs(hit.point.x - guide.length / 2) < 1e-6 && hit.incoming.x > 0)
    expect(end?.transmitted).toBeDefined()
    expect(end?.reflected?.x).toBeLessThan(0)
    const orderedHits = guideHits.filter(hit => hit.incoming.x > 0 && hit.depth <= end!.depth).sort((a, b) => a.depth - b.depth)
    for (let index = 1; index < orderedHits.length; index += 1) {
      expect(orderedHits[index].point.x - orderedHits[index - 1].point.x).toBeGreaterThan(
        1e-6,
      )
    }

    const halfHeight = guide.height / 2
    for (const segment of result.segments) {
      if (Math.abs(segment.from.x) <= guide.length / 2 + 1e-6 && Math.abs(segment.to.x) <= guide.length / 2 + 1e-6) {
        expect(Math.abs(segment.from.y)).toBeLessThanOrEqual(halfHeight + 1e-6)
        expect(Math.abs(segment.to.y)).toBeLessThanOrEqual(halfHeight + 1e-6)
      }
    }

    expect(maxEndpointX(result)).toBeGreaterThan(guide.length / 2)
  })

  it('passes through a physical slit gap and blocks rays outside it', () => {
    const slit = makeAperture(0, 0, 0, { id: 'slit', length: 180, gap: 20 })
    const options = traceOptions({
      bounds: { minX: -300, minY: -200, maxX: 300, maxY: 200 },
      maxBounces: 8,
      maxSegments: 100,
    })

    const through = trace([makeSource(-120, 8, 0, { id: 'through' }), slit], options)
    expectFiniteTrace(through)
    expectBounded(through, options)
    expect(through.segments.length).toBeGreaterThan(0)
    expect(maxEndpointX(through)).toBeGreaterThan(100)

    const blocked = trace([makeSource(-120, 24, 0, { id: 'blocked' }), slit], options)
    expectFiniteTrace(blocked)
    expectBounded(blocked, options)
    expect(blocked.segments.length).toBeGreaterThan(0)
    expect(maxEndpointX(blocked)).toBeLessThan(0.01)
    expect(
      blocked.segments.every(
        (segment) => segment.from.x <= 0.01 && segment.to.x <= 0.01,
      ),
    ).toBe(true)
  })

  it('refracts through curved lens surfaces and emits all white channels', () => {
    const lens = makeLens(0, 0, 0, {
      id: 'lens',
      radius: 150,
      height: 142,
      thickness: 48,
      material: 'BK7',
      index: 1.52,
      dispersion: 0.006,
    })
    const source = makeSource(-250, 20, 0, { id: 'lens-source' })
    const options = traceOptions({
      bounds: { minX: -400, minY: -200, maxX: 400, maxY: 200 },
      maxBounces: 12,
      maxSegments: 500,
    })
    const result = trace([source, lens], options)
    const shape = lensShape(lens)

    expectFiniteTrace(result)
    expectBounded(result, options)

    const lensHits = result.interactions
      .filter((hit) => hit.elementId === 'lens')
      .sort((a, b) => a.point.x - b.point.x)
    expect(lensHits.length).toBeGreaterThanOrEqual(1)
    expect(Math.abs(lensHits[0].point.y)).toBeLessThanOrEqual(shape.half + 1e-6)
    expect(lensHits[0].point.x).toBeGreaterThan(-shape.vertex + 1e-6)

    const onCurvedArc = lensHits.some((hit) => {
      const leftDistance = Math.hypot(
        hit.point.x - (lens.x + shape.center),
        hit.point.y - lens.y,
      )
      const rightDistance = Math.hypot(
        hit.point.x - (lens.x - shape.center),
        hit.point.y - lens.y,
      )
      return (
        Math.abs(leftDistance - shape.radius) < 1e-5 ||
        Math.abs(rightDistance - shape.radius) < 1e-5
      )
    })
    expect(onCurvedArc).toBe(true)

    for (const hit of lensHits) {
      expect(hit.R + hit.T).toBeCloseTo(1, 6)
      if (!hit.tir) {
        expect(hit.transmitted).not.toBeNull()
        expectUnitVec(hit.transmitted as Vec)
      }
    }

    const entry = lensHits[0]
    expect(entry.transmitted).not.toBeNull()
    expect(angleBetween(entry.transmitted as Vec, vec(1, 0))).toBeGreaterThan(
      1e-3,
    )
    expect(maxEndpointX(result)).toBeGreaterThan(100)

    const white = makeSource(-250, 10, 0, {
      id: 'white-source',
      spectrum: 'white',
      wavelength: 540,
      samples: 1,
      power: 1,
    })
    const whiteOptions = traceOptions({
      bounds: { minX: -400, minY: -200, maxX: 400, maxY: 200 },
      maxBounces: 12,
      maxSegments: 20000,
    })
    const whiteResult = trace([white, lens], whiteOptions)
    expectFiniteTrace(whiteResult)
    expectBounded(whiteResult, whiteOptions)
    expect(whiteResult.emitted).toBeGreaterThan(0)

    const allowed = new Set(WHITE_CHANNELS.map((value) => roundKey(value)))
    const used = new Set(whiteResult.segments.map((segment) => roundKey(segment.wavelength)))
    expect(used.size).toBeGreaterThanOrEqual(5)
    expect(used.size).toBeLessThanOrEqual(WHITE_CHANNELS.length)
    for (const wavelength of used) expect(allowed.has(wavelength)).toBe(true)
    for (const segment of whiteResult.segments) {
      expect(segment.wavelength).toBeGreaterThanOrEqual(WHITE_CHANNELS[0])
      expect(segment.wavelength).toBeLessThanOrEqual(
        WHITE_CHANNELS[WHITE_CHANNELS.length - 1],
      )
      expect(segment.power).toBeLessThanOrEqual(white.power + 1e-9)
    }
  })
})
