export type Vec = { x: number; y: number }
export type Material = 'BK7' | 'SF11' | 'diamond' | 'custom'
export type Kind = 'source' | 'prism' | 'mirror' | 'lens' | 'aperture' | 'guide'
type Base<K extends Kind> = { id: string; kind: K; x: number; y: number; angle: number; label?: string }
type Glass = { material: Material; index: number; dispersion: number }
export type Source = Base<'source'> & { spectrum: 'white' | 'mono'; wavelength: number; width: number; spread: number; samples: number; power: number }
export type Prism = Base<'prism'> & Glass & { size: number }
export type Mirror = Base<'mirror'> & { length: number; reflectivity: number }
export type Lens = Base<'lens'> & Glass & { radius: number; height: number; thickness: number }
export type Aperture = Base<'aperture'> & { length: number; gap: number }
export type Guide = Base<'guide'> & Glass & { length: number; height: number }
export type Element = Source | Prism | Mirror | Lens | Aperture | Guide
export type Bounds = { minX: number; minY: number; maxX: number; maxY: number }
export type TraceOptions = { bounds: Bounds; maxBounces: number; minPower: number; maxSegments: number }
export type Segment = { from: Vec; to: Vec; wavelength: number; power: number; sourceId: string; depth: number }
export type Interaction = { point: Vec; normal: Vec; incoming: Vec; reflected?: Vec; transmitted?: Vec; angleIn: number; angleOut: number | null; n1: number; n2: number; wavelength: number; power: number; R: number; T: number; tir: boolean; elementId: string; depth: number }
export type TraceResult = { segments: Segment[]; interactions: Interaction[]; emitted: number; truncated: boolean }
export type Preset = { id: string; name: string; description: string; caption: string; color: string; elements: Element[] }
export const MATERIALS: Record<Material, string> = { BK7: 'N-BK7 · 冕牌玻璃', SF11: 'N-SF11 · 火石玻璃', diamond: '钻石', custom: '自定义 · 柯西' }
export const KIND_NAMES: Record<Kind, string> = { source: '光源', prism: '玻璃棱镜', mirror: '平面镜', lens: '球面透镜', aperture: '遮光狭缝', guide: '介质波导' }
export const WHITE_CHANNELS = Array.from({ length: 17 }, (_, index) => 380 + 20 * index)
export const LAB = { width: 1000, height: 660 }

export function localPoint(element: Element, point: Vec): Vec {
  const c = Math.cos(element.angle), s = Math.sin(element.angle)
  return { x: element.x + point.x * c - point.y * s, y: element.y + point.x * s + point.y * c }
}

export function prismVertices(size: number): Vec[] {
  const h = Math.sqrt(3) * size / 2
  return [{ x: 0, y: -2 * h / 3 }, { x: size / 2, y: h / 3 }, { x: -size / 2, y: h / 3 }]
}

export function lensShape(lens: Lens) {
  const half = lens.height / 2
  const radius = Math.max(lens.radius, half + 0.01)
  const sag = radius - Math.sqrt(radius * radius - half * half)
  const edge = Math.max(2, lens.thickness / 2 - sag)
  const vertex = edge + sag
  return { half, radius, edge, vertex, center: radius - vertex, span: Math.asin(half / radius) }
}

export function makeElement(kind: Kind, x: number, y: number, id: string): Element {
  const base = { id, x, y, angle: 0 }
  const glass = { material: 'BK7' as const, index: 1.52, dispersion: 0.006 }
  switch (kind) {
    case 'source': return { ...base, kind, spectrum: 'white', wavelength: 540, width: 24, spread: 0, samples: 19, power: 1 }
    case 'prism': return { ...base, ...glass, kind, material: 'SF11', size: 210 }
    case 'mirror': return { ...base, kind, length: 158, reflectivity: 0.97 }
    case 'lens': return { ...base, ...glass, kind, radius: 150, height: 142, thickness: 48 }
    case 'aperture': return { ...base, kind, length: 180, gap: 20 }
    case 'guide': return { ...base, ...glass, kind, length: 380, height: 85 }
  }
}
