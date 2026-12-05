type RGB = [number, number, number]

// CIE 1931 2° standard observer, sampled at 10 nm from 380 to 700 nm.
// CIE 018:2019 table 6, DOI 10.25039/CIE.DS.xvudnb9b.
const observer: RGB[] = [
  [.001368, .000039, .006450], [.004243, .000120, .020050], [.014310, .000396, .067850],
  [.043510, .001210, .207400], [.134380, .004000, .645600], [.283900, .011600, 1.385600],
  [.348280, .023000, 1.747060], [.336200, .038000, 1.772110], [.290800, .060000, 1.669200],
  [.195360, .090980, 1.287640], [.095640, .139020, .812950], [.032010, .208020, .465180],
  [.004900, .323000, .272000], [.009300, .503000, .158200], [.063270, .710000, .078250],
  [.165500, .862000, .042160], [.290400, .954000, .020300], [.433450, .994950, .008750],
  [.594500, .995000, .003900], [.762100, .952000, .002100], [.916300, .870000, .001650],
  [1.026300, .757000, .001100], [1.062200, .631000, .000800], [1.002600, .503000, .000340],
  [.854450, .381000, .000190], [.642400, .265000, .000050], [.447900, .175000, .000020],
  [.283500, .107000, 0], [.164900, .061000, 0], [.087400, .032000, 0],
  [.046770, .017000, 0], [.022700, .008210, 0], [.011359, .004102, 0],
]

const linearCache = new Map<number, RGB>()
const cssCache = new Map<number, string>()

export function spectralLinear(wavelength: number): RGB {
  const cached = linearCache.get(wavelength)
  if (cached) return cached
  const sample = Math.max(0, Math.min(32, (wavelength - 380) / 10))
  const i = Math.floor(sample)
  const f = sample - i
  const a = observer[i]
  const b = observer[Math.min(32, i + 1)]
  const x = a[0] + f * (b[0] - a[0])
  const y = a[1] + f * (b[1] - a[1])
  const z = a[2] + f * (b[2] - a[2])
  const value: RGB = [
    3.24097 * x - 1.53738 * y - .49861 * z,
    -.96924 * x + 1.87597 * y + .04156 * z,
    .05563 * x - .20398 * y + 1.05697 * z,
  ]
  linearCache.set(wavelength, value)
  return value
}

const encode = (n: number) => n <= .0031308 ? 12.92 * n : 1.055 * n ** (1 / 2.4) - .055

export function displayColor(linear: RGB): RGB {
  const max = Math.max(1e-9, ...linear)
  return linear.map(channel => Math.round(255 * encode(Math.max(0, channel) / max))) as RGB
}

export function spectralCSS(wavelength: number) {
  let color = cssCache.get(wavelength)
  if (!color) {
    color = `rgb(${displayColor(spectralLinear(wavelength)).join(' ')})`
    cssCache.set(wavelength, color)
  }
  return color
}
