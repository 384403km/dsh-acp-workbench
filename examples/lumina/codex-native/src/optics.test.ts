import { describe, expect, it } from 'vitest'
import type { Barrier, Lens, Mirror, Prism, Source, Vec } from './model'
import { intersectRaySegment, lensGeometry, mirrorGeometry, refractiveIndex, solveInterface, traceScene } from './optics'

const bounds = { left: -300, top: -280, right: 300, bottom: 280 }
const unitFromDegrees = (angle: number): Vec => ({ x: Math.cos(angle * Math.PI / 180), y: Math.sin(angle * Math.PI / 180) })
const source: Source = {
  id: 'source', name: 'test source', kind: 'source', x: -100, y: 0, angle: 0,
  mode: 'mono', wavelength: 550, width: 0, spread: 0, rays: 1, power: 1,
}
const slab: Prism = {
  id: 'slab', name: 'test slab', kind: 'prism', x: 0, y: 0, angle: 0,
  shape: 'slab', size: 24, height: 120, material: 'bk7', indexOffset: 0,
}

describe('analytic geometry', () => {
  it('finds a line segment hit and rejects parallel, behind and out-of-span lines', () => {
    const origin = { x: 0, y: 0 }
    const direction = { x: 1, y: 0 }
    expect(intersectRaySegment(origin, direction, { x: 12, y: -2 }, { x: 12, y: 2 })).toBe(12)
    expect(intersectRaySegment(origin, direction, { x: 12, y: 2 }, { x: 12, y: 3 })).toBeNull()
    expect(intersectRaySegment(origin, direction, { x: -12, y: -2 }, { x: -12, y: 2 })).toBeNull()
    expect(intersectRaySegment(origin, direction, { x: 10, y: 2 }, { x: 40, y: 2 })).toBeNull()
  })

  it('hits the analytic spherical surface and resolves its outward normal', () => {
    const lens: Lens = {
      id: 'lens', name: 'test lens', kind: 'lens', x: 0, y: 0, angle: 0,
      radius: 100, thickness: 30, aperture: 80, material: 'bk7', indexOffset: 0,
    }
    const hit = traceScene([{ ...source, y: 25 }, lens], { bounds }).hits[0]!
    const geometry = lensGeometry(lens)
    const dx = -Math.sqrt(geometry.radius ** 2 - 25 ** 2)
    expect(hit.point.x).toBeCloseTo(geometry.leftCenter + dx, 10)
    expect(hit.point.y).toBeCloseTo(25, 10)
    expect(hit.normal.x).toBeCloseTo(dx / geometry.radius, 10)
    expect(hit.normal.y).toBeCloseTo(0.25, 10)
    expect(hit.n1).toBe(1)
    expect(hit.n2).toBeCloseTo(refractiveIndex('bk7', 550), 12)
  })

  it('selects the far root when approaching the active arc from behind', () => {
    const mirror: Mirror = {
      id: 'curve', name: 'test spherical mirror', kind: 'mirror', x: 0, y: 0, angle: 0,
      length: 80, curvature: 60, reflectivity: 1,
    }
    const geometry = mirrorGeometry(mirror)
    const hit = traceScene([{ ...source, x: 150, y: 20, angle: 180 }, mirror], { bounds }).hits[0]!
    expect(hit.point.x).toBeCloseTo(geometry.center - Math.sqrt(geometry.radius ** 2 - 20 ** 2), 10)
    expect(hit.reflected.x).toBeGreaterThan(0)
  })

  it('lets a ray through the slit while absorbing an off-axis ray', () => {
    const slit: Barrier = {
      id: 'slit', name: 'test slit', kind: 'barrier', x: 0, y: 0, angle: 0, length: 80, gap: 20,
    }
    const result = traceScene([source, { ...source, id: 'blocked', y: 25 }, slit], { bounds })
    expect(result.segments.find(segment => segment.sourceId === 'source')?.to.x).toBe(bounds.right)
    expect(result.segments.find(segment => segment.sourceId === 'blocked')?.to.x).toBe(0)
    expect(result.hits).toHaveLength(1)
    expect(result.hits[0]?.reflectance).toBe(0)
  })
})

describe('geometrical optics', () => {
  it('satisfies Snell’s law for an oblique air-to-glass ray', () => {
    const solution = solveInterface(unitFromDegrees(51), { x: -1, y: 0 }, 1, 1.52)
    const expected = Math.asin(Math.sin(51 * Math.PI / 180) / 1.52) * 180 / Math.PI
    expect(solution.incidentAngle).toBeCloseTo(51, 12)
    expect(solution.refractedAngle).toBeCloseTo(expected, 12)
    expect(Math.hypot(solution.transmitted!.x, solution.transmitted!.y)).toBeCloseTo(1, 12)
    expect(Math.atan2(solution.transmitted!.y, solution.transmitted!.x) * 180 / Math.PI).toBeCloseTo(expected, 12)
  })

  it('locates the critical angle and carries all power into total internal reflection above it', () => {
    const critical = Math.asin(1 / 1.5) * 180 / Math.PI
    const at = (angle: number) => solveInterface(unitFromDegrees(angle), { x: 1, y: 0 }, 1.5, 1)
    expect(at(critical - 0.00001).tir).toBe(false)
    expect(at(critical).refractedAngle).toBeCloseTo(90, 5)
    const above = at(critical + 0.00001)
    expect(above.tir).toBe(true)
    expect(above.transmitted).toBeNull()
    expect(above.reflectanceS).toBe(1)
    expect(above.reflectanceP).toBe(1)
  })

  it('uses Sellmeier indices to separate violet farther from the incident direction than red', () => {
    expect(refractiveIndex('bk7', 587.5618)).toBeCloseTo(1.51680, 5)
    expect(refractiveIndex('sf11', 587.5618)).toBeCloseTo(1.78472, 5)
    const violet = solveInterface(unitFromDegrees(48), { x: -1, y: 0 }, 1, refractiveIndex('sf11', 400))
    const red = solveInterface(unitFromDegrees(48), { x: -1, y: 0 }, 1, refractiveIndex('sf11', 690))
    expect(48 - violet.refractedAngle!).toBeGreaterThan(48 - red.refractedAngle!)
    const white = traceScene([{ ...source, mode: 'white', rays: 3 }], { bounds })
    expect(white.emitted).toBe(99)
    expect(new Set(white.segments.map(segment => segment.wavelength)).size).toBe(33)
    expect(Math.min(...white.segments.map(segment => segment.wavelength))).toBe(380)
    expect(Math.max(...white.segments.map(segment => segment.wavelength))).toBe(700)
    expect(white.segments.reduce((power, segment) => power + segment.power, 0)).toBeCloseTo(1, 12)
  })

  it('conserves energy between the reflected and transmitted rays at an oblique interface', () => {
    const result = traceScene([{ ...source, angle: 15 }, slab], { bounds, maxBounces: 1, minPower: 0 })
    const first = result.hits[0]!
    const reflected = result.segments.find(segment => segment.depth === 1 && segment.to.x < segment.from.x)!
    const transmitted = result.segments.find(segment => segment.depth === 1 && segment.to.x > segment.from.x)!
    expect(reflected.power).toBeCloseTo(first.reflectance, 12)
    expect(transmitted.power + reflected.power).toBeCloseTo(first.power, 12)
    expect(first.reflectance).toBeGreaterThan(0)
    expect(first.reflectance).toBeLessThan(1)
    const normal = solveInterface({ x: 1, y: 0 }, { x: -1, y: 0 }, 1, 1.5)
    expect(normal.reflectanceS).toBeCloseTo(0.04, 12)
    expect(normal.reflectanceP).toBeCloseTo(0.04, 12)
    const brewster = solveInterface(unitFromDegrees(Math.atan(1.5) * 180 / Math.PI), { x: -1, y: 0 }, 1, 1.5)
    expect(brewster.reflectanceP).toBeCloseTo(0, 12)
    expect(brewster.reflectanceS).toBeGreaterThan(0)
  })

  it('keeps a source born inside glass in the correct medium across repeated total internal reflections', () => {
    const guide = { ...slab, size: 180, height: 12 }
    const result = traceScene([{ ...source, x: -60, angle: 30 }, guide], { bounds })
    const guideHits = result.hits.filter(hit => hit.tir)
    expect(guideHits.length).toBeGreaterThan(3)
    for (const hit of guideHits) {
      expect(hit.n1).toBeCloseTo(refractiveIndex('bk7', 550), 12)
      expect(hit.n2).toBe(1)
      expect(hit.incidentAngle).toBeCloseTo(60, 9)
      expect(hit.reflectance).toBe(1)
    }
  })

  it('does not spend a bounce on a boundary covered by the active medium', () => {
    const surroundingGlass = { ...slab, id: 'surrounding', size: 120, height: 140 }
    const result = traceScene([{ ...source, x: -30 }, slab, surroundingGlass], { bounds, maxBounces: 0 })
    expect(result.hits).toHaveLength(1)
    expect(result.hits[0]?.objectId).toBe('surrounding')
    expect(result.segments[0]?.to.x).toBeCloseTo(60, 10)
    expect(result.segments[0]?.depth).toBe(0)
    expect(result.truncated).toBe(true)
  })

  it('stops a perfectly reflecting cavity at independent bounce and segment caps', () => {
    const left: Mirror = { id: 'left', name: 'left mirror', kind: 'mirror', x: -25, y: 0, angle: 0,
      length: 100, curvature: 0, reflectivity: 1 }
    const right = { ...left, id: 'right', x: 25 }
    const scene = [{ ...source, x: 0 }, left, right]
    const result = traceScene(scene, { bounds, maxBounces: 64 })
    expect(result.truncated).toBe(true)
    expect(result.segments).toHaveLength(65)
    for (const [i, segment] of result.segments.entries()) {
      expect(segment.to.x).toBeCloseTo(i % 2 ? -25 : 25, 8)
      expect(segment.power).toBe(1)
      expect(segment.depth).toBe(i)
    }
    const limited = traceScene(scene, { bounds, maxBounces: 64, maxSegments: 7 })
    expect(limited.segments).toHaveLength(7)
    expect(limited.truncated).toBe(true)
  })
})
