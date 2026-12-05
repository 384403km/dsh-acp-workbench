import type { Aperture, Guide, Lens, Mirror, Preset, Prism, Source, Vec } from './model'

const degrees = (value: number) => value * Math.PI / 180
const crown = { material: 'BK7', index: 1.5168, dispersion: 0.0042 } as const
const flint = { material: 'SF11', index: 1.7847, dispersion: 0.014 } as const

function emitter(id: string, label: string, x: number, y: number, settings: Partial<Source>): Source {
  return {
    id, label, kind: 'source', x, y, angle: 0,
    spectrum: 'mono', wavelength: 532, width: 0, spread: 0, samples: 1, power: 1,
    ...settings,
  }
}

function sphericalLens(id: string, x: number, y: number, settings: Partial<Lens> = {}): Lens {
  return {
    ...crown, id, kind: 'lens', x, y, angle: 0,
    radius: 139, height: 152, thickness: 48,
    ...settings,
  }
}

function direction(from: Vec, to: Vec) {
  return Math.atan2(to.y - from.y, to.x - from.x)
}

function foldingMirror(id: string, previous: Vec, point: Vec, next: Vec, length: number): Mirror {
  const angle = (direction(previous, point) + direction(point, next)) / 2 + Math.PI / 2
  return { id, kind: 'mirror', ...point, angle, length, reflectivity: 0.96 }
}

const prismSourceAngle = degrees(-33)
const prismSource = emitter('newton-source', '宽谱白光', 118, 464, {
  angle: prismSourceAngle, spectrum: 'white', wavelength: 550,
  width: 11, spread: degrees(0.36), samples: 23, power: 1,
})
const prismSlitX = 221
const prismSlit: Aperture = {
  id: 'newton-slit', kind: 'aperture', label: '准直狭缝',
  x: prismSlitX, y: prismSource.y + (prismSlitX - prismSource.x) * Math.tan(prismSourceAngle),
  angle: prismSourceAngle, length: 82, gap: 18,
}
const newtonPrism: Prism = {
  ...flint, id: 'newton-prism', kind: 'prism', label: 'N-SF11 · 等边棱镜',
  x: 500, y: 280, angle: 0, size: 258,
}

const waveguide: Guide = {
  ...crown, id: 'guide-body', kind: 'guide', label: 'N-BK7 · 矩形波导',
  x: 500, y: 320, angle: degrees(-7), length: 630, height: 92,
}

function guideEmitter(id: string, axisX: number, axisY: number, localAngle: number, wavelength: number) {
  const c = Math.cos(waveguide.angle), s = Math.sin(waveguide.angle)
  return emitter(id, `${wavelength} nm · 介质内光源`,
    waveguide.x + axisX * c - axisY * s,
    waveguide.y + axisX * s + axisY * c, {
      angle: waveguide.angle + degrees(localAngle),
      wavelength, width: 9, spread: degrees(0.7), samples: 13,
    })
}

function sculptureArm(sign: number, wavelength: number, id: string) {
  const start = { x: 132, y: 330 + 92 * sign }
  const firstFold = { x: 278, y: start.y }
  const secondFold = { x: 507, y: 330 + 192 * sign }
  const crossing = { x: 775, y: 330 }
  const lensX = 651
  const lensY = secondFold.y + (crossing.y - secondFold.y) * (lensX - secondFold.x) / (crossing.x - secondFold.x)
  return [
    emitter(`${id}-source`, `${wavelength} nm · 平行光束`, start.x, start.y, {
      wavelength, width: 17, samples: 19,
    }),
    foldingMirror(`${id}-outer`, start, firstFold, secondFold, 112),
    foldingMirror(`${id}-inner`, firstFold, secondFold, crossing, 95),
    sphericalLens(`${id}-lens`, lensX, lensY, {
      angle: direction(secondFold, crossing), radius: 143, height: 77, thickness: 29,
    }),
  ]
}

export const PRESETS: Preset[] = [
  {
    id: 'newton', name: '牛顿分光', color: '#b499ff',
    description: '白光穿过火石玻璃，展开可见光谱',
    caption: 'N-SF11 对短波的折射率更高。观察紫光和红光在出口处分开。',
    elements: [prismSource, prismSlit, newtonPrism],
  },
  {
    id: 'waveguide', name: '光纤回声', color: '#6dedd5',
    description: '两束光在同一玻璃波导内交织',
    caption: '光从介质内部发射，在玻璃长边全反射，到达端面后折射出射。',
    elements: [
      waveguide,
      guideEmitter('guide-green', -292, -18, 32, 516),
      guideEmitter('guide-amber', 292, 20, 207, 599),
    ],
  },
  {
    id: 'relay', name: '双透镜接力', color: '#80b9ff',
    description: '第一枚透镜聚光，第二枚近轴准直',
    caption: '两枚 N-BK7 球面透镜共享近轴焦点。调宽光束可观察球差。',
    elements: [
      emitter('relay-source', '480 nm · 平行光束', 120, 330, { wavelength: 480, width: 110, samples: 31 }),
      sphericalLens('relay-first', 351, 330, { label: '聚光透镜' }),
      { id: 'relay-stop', kind: 'aperture', label: '焦面光阑', x: 500, y: 330, angle: 0, length: 112, gap: 27 },
      sphericalLens('relay-second', 649, 330, { label: '准直透镜' }),
    ],
  },
  {
    id: 'sculpture', name: '折镜共舞', color: '#ffb486',
    description: '蓝光与琥珀光沿折叠的镜路相会',
    caption: '两束光各经两面平面镜折返，再由球面透镜引向同一交叉点。',
    elements: [...sculptureArm(-1, 473, 'sculpture-blue'), ...sculptureArm(1, 597, 'sculpture-amber')],
  },
]
