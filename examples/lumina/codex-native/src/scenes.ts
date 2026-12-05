import type { Barrier, Element, ElementKind, Lens, Mirror, Prism, Source, Vec } from './model'

export interface Preset {
  id: string
  name: string
  english: string
  description: string
  elements: Element[]
  selectedId: string | null
}

export const ELEMENT_NAMES: Record<ElementKind, string> = {
  source: '光源',
  prism: '玻璃棱镜',
  mirror: '反射镜',
  lens: '球面透镜',
  barrier: '挡板 / 狭缝',
}

let serial = 0

export function makeElement(kind: ElementKind, point: Vec): Element {
  const base = { ...point, id: `optic-${++serial}`, name: ELEMENT_NAMES[kind], angle: 0 }
  switch (kind) {
    case 'source': return { ...base, kind, mode: 'white', wavelength: 532, width: 12, spread: 0, rays: 9, power: 1 }
    case 'prism': return { ...base, kind, shape: 'triangle', size: 170, height: 170 * Math.sqrt(3) / 2, material: 'bk7', indexOffset: 0 }
    case 'mirror': return { ...base, kind, length: 150, curvature: 0, reflectivity: 0.94 }
    case 'lens': return { ...base, kind, radius: 125, aperture: 135, thickness: 50, material: 'bk7', indexOffset: 0 }
    case 'barrier': return { ...base, kind, length: 170, gap: 24 }
  }
}

const sun: Source = {
  id: 'sun', kind: 'source', name: '白光准直器', x: 107, y: 338, angle: -15,
  mode: 'white', wavelength: 550, width: 13, spread: 0, rays: 9, power: 1.1,
}
const prism: Prism = {
  id: 'prism', kind: 'prism', name: '等边三棱镜', x: 491, y: 333, angle: 18,
  shape: 'triangle', size: 316, height: 158 * Math.sqrt(3), material: 'sf11', indexOffset: 0,
}
const guide: Prism = {
  id: 'guide', kind: 'prism', name: '冕牌玻璃波导', x: 537, y: 321, angle: 0,
  shape: 'slab', size: 646, height: 108, material: 'bk7', indexOffset: 0,
}
const guideSource: Source = {
  id: 'guide-source', kind: 'source', name: '波导内置光源', x: 254, y: 331, angle: -27,
  mode: 'white', wavelength: 490, width: 2, spread: 9, rays: 11, power: 1.35,
}
const objective: Lens = {
  id: 'objective', kind: 'lens', name: '会聚物镜', x: 361, y: 315, angle: 0,
  radius: 178, aperture: 225, thickness: 88, material: 'bk7', indexOffset: 0,
}
const ocular: Lens = {
  id: 'ocular', kind: 'lens', name: '准直目镜', x: 631, y: 315, angle: 0,
  radius: 112, aperture: 144, thickness: 58, material: 'bk7', indexOffset: 0,
}
const parallelSource: Source = {
  id: 'collimated', kind: 'source', name: '平行激光束', x: 128, y: 315, angle: 0,
  mode: 'mono', wavelength: 492, width: 165, spread: 0, rays: 27, power: .78,
}
const spatialFilter: Barrier = {
  id: 'filter', kind: 'barrier', name: '焦平面狭缝', x: 522, y: 315, angle: 0,
  length: 152, gap: 28,
}
const cavityL: Mirror = {
  id: 'cavity-l', kind: 'mirror', name: '左侧凹面镜', x: 215, y: 315, angle: 0,
  length: 334, curvature: 398, reflectivity: .84,
}
const cavityR: Mirror = {
  ...cavityL, id: 'cavity-r', name: '右侧凹面镜', x: 826, angle: 180,
}
const cold: Source = {
  id: 'cavity-cold', kind: 'source', name: '靛蓝激光', x: 500, y: 294, angle: 2,
  mode: 'mono', wavelength: 472, width: 0, spread: 30, rays: 24, power: .135,
}
const warm: Source = {
  ...cold, id: 'cavity-warm', name: '琥珀激光', x: 548, y: 340, angle: 182, wavelength: 594, power: .095,
}

export const PRESETS: Preset[] = [
  {
    id: 'newton', name: '牛顿分光', english: 'NEWTON SPECTRUM',
    description: '让一束白光穿过火石玻璃，观察可见波长从同一束光中分离。',
    elements: [sun, prism], selectedId: prism.id,
  },
  {
    id: 'waveguide', name: '光纤波导', english: 'LIGHT PIPE',
    description: '光从玻璃内部出发，在上下界面全反射，最后由端面耦出。',
    elements: [guide, guideSource], selectedId: guide.id,
  },
  {
    id: 'telescope', name: '双镜会聚', english: 'DOUBLE FOCUS',
    description: '两枚球面透镜与一条焦平面狭缝，把一面宽光束收成细线。',
    elements: [parallelSource, objective, ocular, spatialFilter], selectedId: objective.id,
  },
  {
    id: 'cavity', name: '反射花房', english: 'MIRROR GARDEN',
    description: '两面凹镜之间，琥珀与靛蓝随多次反射织出不断衰减的光纤纹理。',
    elements: [cavityL, cavityR, cold, warm], selectedId: cavityR.id,
  },
]
