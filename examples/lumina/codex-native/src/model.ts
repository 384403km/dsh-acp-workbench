export interface Vec { x: number; y: number }
export type Material = 'bk7' | 'sf11' | 'diamond' | 'water'
export const MATERIAL_LABELS: Record<Material, string> = {
  bk7: 'BK7 · 冕牌玻璃',
  sf11: 'SF11 · 火石玻璃',
  diamond: '钻石',
  water: '水',
}

interface BaseElement extends Vec {
  id: string
  name: string
  angle: number
}

export interface Source extends BaseElement {
  kind: 'source'
  mode: 'white' | 'mono'
  wavelength: number
  width: number
  spread: number
  rays: number
  power: number
}

export interface Prism extends BaseElement {
  kind: 'prism'
  shape: 'triangle' | 'slab'
  size: number
  height: number
  material: Material
  indexOffset: number
}

export interface Lens extends BaseElement {
  kind: 'lens'
  radius: number
  aperture: number
  thickness: number
  material: Material
  indexOffset: number
}

export interface Mirror extends BaseElement {
  kind: 'mirror'
  length: number
  curvature: number
  reflectivity: number
}

export interface Barrier extends BaseElement {
  kind: 'barrier'
  length: number
  gap: number
}

export type Element = Source | Prism | Mirror | Lens | Barrier
export type ElementKind = Element['kind']
export type BenchTool = 'select' | 'pan' | ElementKind

export interface RaySegment {
  from: Vec
  to: Vec
  wavelength: number
  power: number
  depth: number
  sourceId: string
}

export interface HitSample {
  point: Vec
  normal: Vec
  incident: Vec
  reflected: Vec
  transmitted: Vec | null
  wavelength: number
  power: number
  n1: number
  n2: number
  incidentAngle: number
  refractedAngle: number | null
  reflectance: number
  objectId: string
  tir: boolean
}

export interface TraceResult {
  segments: RaySegment[]
  hits: HitSample[]
  emitted: number
  truncated: boolean
}

export interface BenchStats {
  emitted: number
  segments: number
  truncated: boolean
}
