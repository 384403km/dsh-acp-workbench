import { describe, expect, it } from 'vitest'
import { PRESETS } from './scenes'
import { traceScene, WHITE_WAVELENGTHS } from './optics'

describe('built-in experiments', () => {
  it('passes every visible channel through the far face of the Newton prism', () => {
    const { hits, emitted } = traceScene(PRESETS[0].elements)
    const prism = PRESETS[0].elements[1]
    const exiting = hits.filter(hit => hit.objectId === prism.id && hit.point.x > prism.x &&
      hit.n1 > hit.n2 && hit.transmitted && !hit.tir)
    expect(emitted).toBe(297)
    expect([...new Set(exiting.map(hit => hit.wavelength))].sort((a, b) => a - b)).toEqual(WHITE_WAVELENGTHS)
  })

  it('supports repeated total reflection and eventual end-face transmission in the guide', () => {
    const { hits, emitted } = traceScene(PRESETS[1].elements)
    expect(emitted).toBe(363)
    expect(hits.filter(hit => hit.tir && hit.reflectance === 1).length).toBeGreaterThan(1000)
    expect(hits.some(hit => hit.point.x > 859 && hit.n1 > hit.n2 && hit.transmitted)).toBe(true)
  })

  it('traces through both spherical lenses and across the slit', () => {
    const { hits } = traceScene(PRESETS[2].elements)
    for (const id of ['objective', 'ocular']) {
      const outward = hits.filter(hit => hit.objectId === id && hit.n1 > hit.n2 && hit.transmitted)
      expect(outward.length).toBeGreaterThan(15)
    }
  })

  it('retains two wavelengths and builds long paths in the mirror garden', () => {
    const { segments } = traceScene(PRESETS[3].elements)
    const late = segments.filter(segment => segment.depth >= 8)
    expect(new Set(late.map(segment => segment.wavelength))).toEqual(new Set([472, 594]))
  })
})
