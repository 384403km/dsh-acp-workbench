/**
 * ECHO — renderer theme.
 *
 * Palette, bake sizes and motion tuning for the "dark-room neon / sonar" look.
 * Renderer-only module: it never reaches into the simulation.
 */

export const COLORS = {
  /** page / letterbox background */
  bg: '#04060b',
  /** baked wall slab */
  wall: '#0a1524',
  wallEdge: 'rgba(111, 233, 255, 0.22)',
  wallTop: 'rgba(111, 233, 255, 0.44)',
  gridMinor: 'rgba(111, 233, 255, 0.050)',
  gridMajor: 'rgba(111, 233, 255, 0.100)',
  gridCorner: 'rgba(111, 233, 255, 0.26)',
  /** primary signal */
  cyan: '#6FE9FF',
  white: '#FFFFFF',
  /** shards */
  magenta: '#FF4D9D',
  /** pressure plates */
  amber: '#FFC46B',
  /** gates / danger */
  red: '#FF5A3D',
  /** exit */
  mint: '#7CFFC4',
  /** sentinel */
  sentinel: '#FF3B4E',
} as const;

export const TUNING = {
  /** offscreen bake factor (grid / walls / scanlines need the extra pixels) */
  bakeScale: 2,
  /** glow sprite texture edge, px */
  glowSize: 128,
  /** max screen shake amplitude, logical px */
  shakeMaxPx: 14,
  /** particle pool size */
  particleCap: 400,
  /** trail stroke width at the newest / oldest segment */
  echoTrailWidthMin: 1,
  echoTrailWidthMax: 6,
  /** ambient overlay strength */
  scanlineAlpha: 0.34,
  noiseAlpha: 0.22,
} as const;
