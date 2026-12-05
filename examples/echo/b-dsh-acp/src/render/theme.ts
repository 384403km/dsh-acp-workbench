/**
 * ECHO / 回声 —— 主题色板与回声色相映射
 * 视觉基调：近黑底 + 极细霓虹线框，克制低饱和，分辨率无关。
 */

export interface ThemeColors {
  bg0: string;
  bg1: string;
  grid: string;
  gridStrong: string;
  live: string;
  liveCore: string;
  liveGlow: string;
  echoSoft: string;
  hunter: string;
  hunterAlert: string;
  plate: string;
  plateOn: string;
  beam: string;
  beamHot: string;
  wall: string;
  wallEdge: string;
  gate: string;
  gateOpen: string;
  exit: string;
  exitGlow: string;
  text: string;
  accent: string;
  danger: string;
  vignette: string;
  scanline: string;
}

export const THEME: ThemeColors = {
  bg0: '#07080d',
  bg1: '#0d1019',

  grid: 'rgba(130, 152, 184, 0.065)',
  gridStrong: 'rgba(150, 176, 212, 0.14)',

  live: '#58ead5',
  liveCore: '#dcfcf7',
  liveGlow: 'rgba(88, 234, 213, 0.34)',

  echoSoft: '#e463c4',

  hunter: '#efa956',
  hunterAlert: '#ff6e54',

  plate: '#287a60',
  plateOn: '#3be6a2',

  beam: '#f03e5d',
  beamHot: '#ffc4cf',

  wall: '#131724',
  wallEdge: '#2c354f',

  gate: '#3b4b6b',
  gateOpen: 'rgba(59, 230, 162, 0.24)',

  exit: '#edf3fa',
  exitGlow: 'rgba(237, 243, 250, 0.34)',

  text: '#dbe4f0',
  accent: '#58ead5',
  danger: '#f03e5d',

  vignette: 'rgba(3, 4, 8, 0.72)',
  scanline: 'rgba(182, 208, 238, 0.032)',
};

const DEFAULT_ECHO_HUE = 312;
const ECHO_SATURATION = 0.72;
const ECHO_LIGHTNESS = 0.65;

function hueToChannel(p: number, q: number, t: number): number {
  let u = t;
  if (u < 0) u += 1;
  if (u > 1) u -= 1;
  if (u < 1 / 6) return p + (q - p) * 6 * u;
  if (u < 1 / 2) return q;
  if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
  return p;
}

/**
 * 将回声色相（度）转为克制低饱和的 rgba(...) 字符串，供回声按序号/年龄渐变使用。
 */
export function echoColor(hue: number, alpha = 1): string {
  const safeHue = Number.isFinite(hue) ? ((hue % 360) + 360) % 360 : DEFAULT_ECHO_HUE;
  const safeAlpha = Number.isFinite(alpha)
    ? Math.max(0, Math.min(1, alpha))
    : 1;

  const h = safeHue / 360;
  const s = ECHO_SATURATION;
  const l = ECHO_LIGHTNESS;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;

  const r = Math.round(hueToChannel(p, q, h + 1 / 3) * 255);
  const g = Math.round(hueToChannel(p, q, h) * 255);
  const b = Math.round(hueToChannel(p, q, h - 1 / 3) * 255);
  const a = safeAlpha < 0.0005 ? 0 : Number(safeAlpha.toFixed(3));

  return `rgba(${r}, ${g}, ${b}, ${a})`;
}
