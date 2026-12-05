import table from './cie-1931.csv?raw'

// CIE 1931 2° standard observer, 1 nm samples (CIE 2019, CC BY-SA 4.0).
// https://doi.org/10.25039/CIE.DS.xvudnb9b
const cmf = table.trim().split(/\r?\n/).map(row => row.split(',').slice(1).map(Number))
const cache = new Map<number, readonly [number, number, number]>()

export function spectralRgb(wavelength: number): readonly [number, number, number] {
  const nm = Math.round(Math.max(380, Math.min(700, wavelength)))
  const cached = cache.get(nm)
  if (cached) return cached
  const [x, y, z] = cmf[nm - 360]
  const linear = [
    Math.max(0, 3.2404542 * x - 1.5371385 * y - 0.4985314 * z),
    Math.max(0, -0.969266 * x + 1.8760108 * y + 0.041556 * z),
    Math.max(0, 0.0556434 * x - 0.2040259 * y + 1.0572252 * z),
  ]
  const peak = Math.max(1e-12, ...linear)
  // Normalize display chroma, with a low exposure floor for violet/deep red.
  // The tracer and probe retain the original wavelength power independently.
  const level = Math.min(1, 0.49 + 0.51 * Math.pow(peak, 0.32))
  const encode = (v: number) => Math.round(255 * level * (v < 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055))
  const rgb = [encode(linear[0] / peak), encode(linear[1] / peak), encode(linear[2] / peak)] as const
  cache.set(nm, rgb)
  return rgb
}
