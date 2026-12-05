/**
 * ECHO — Canvas 2D renderer.
 *
 * Pure view consumer: reads FrameView / GameEvent only. All static layers
 * (grid floor, wall slabs, vignettes, scanlines, noise, glow sprites) are
 * baked into offscreen canvases once, so the per-frame cost stays a handful
 * of drawImage calls plus the dynamic actors.
 *
 * Everything is drawn in the fixed 960x600 logical arena, letterboxed into the
 * canvas with a DPR-aware transform; shake is a translate inside the arena
 * clip, screen overlays stay still.
 */

import { ARENA_H, ARENA_W, PLAYER_MAX_SPEED } from '../game/constants';
import type {
  FrameView,
  GameEvent,
  PlateView,
  Rect,
  Renderer,
} from '../game/types';
import { ParticleSystem } from './particles';
import { COLORS, TUNING } from './theme';

const TAU = Math.PI * 2;
const TRAIL_BANDS = 6;
const GHOST_MAX = 18;
const GHOST_LIFE = 0.28;

const DASH_PLATE: number[] = [5, 5];
const DASH_THREAT: number[] = [3, 7];

interface Ghost {
  x: number;
  y: number;
  life: number;
}

interface Assets {
  floor: HTMLCanvasElement;
  vignette: HTMLCanvasElement;
  danger: HTMLCanvasElement;
  scanlines: HTMLCanvasElement;
  sweep: HTMLCanvasElement;
  noise: CanvasPattern;
  glows: Map<string, HTMLCanvasElement>;
  blades: Path2D;
  wallLayer: HTMLCanvasElement;
  wallLevel: number;
}

// ---------------------------------------------------------------------------
// small math / path helpers
// ---------------------------------------------------------------------------

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.max(0, Math.min(r, Math.min(w, h) * 0.5));
  ctx.beginPath();
  if (rad <= 0.01) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.arcTo(x + w, y, x + w, y + rad, rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad);
  ctx.lineTo(x + rad, y + h);
  ctx.arcTo(x, y + h, x, y + h - rad, rad);
  ctx.lineTo(x, y + rad);
  ctx.arcTo(x, y, x + rad, y, rad);
  ctx.closePath();
}

function cornerBrackets(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  len: number,
  inset: number,
): void {
  const x0 = x + inset;
  const y0 = y + inset;
  const x1 = x + w - inset;
  const y1 = y + h - inset;
  ctx.beginPath();
  ctx.moveTo(x0, y0 + len);
  ctx.lineTo(x0, y0);
  ctx.lineTo(x0 + len, y0);
  ctx.moveTo(x1 - len, y0);
  ctx.lineTo(x1, y0);
  ctx.lineTo(x1, y0 + len);
  ctx.moveTo(x1, y1 - len);
  ctx.lineTo(x1, y1);
  ctx.lineTo(x1 - len, y1);
  ctx.moveTo(x0 + len, y1);
  ctx.lineTo(x0, y1);
  ctx.lineTo(x0, y1 - len);
  ctx.stroke();
}

function hexToRgb(hex: string): [number, number, number] {
  const v = hex.charAt(0) === '#' ? hex.slice(1) : hex;
  const n = parseInt(v, 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

function canvasOf(w: number, h: number): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ECHO renderer: unable to create 2d context');
  return { canvas, ctx };
}

// ---------------------------------------------------------------------------
// baked layers
// ---------------------------------------------------------------------------

function makeFloor(): HTMLCanvasElement {
  const s = TUNING.bakeScale;
  const { canvas, ctx } = canvasOf(ARENA_W * s, ARENA_H * s);
  ctx.scale(s, s);

  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, ARENA_W, ARENA_H);

  // faint cold light welling up from the middle of the room
  const glow = ctx.createRadialGradient(
    ARENA_W * 0.5,
    ARENA_H * 0.44,
    30,
    ARENA_W * 0.5,
    ARENA_H * 0.5,
    560,
  );
  glow.addColorStop(0, 'rgba(64, 150, 190, 0.10)');
  glow.addColorStop(0.45, 'rgba(34, 78, 110, 0.05)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, ARENA_W, ARENA_H);

  // 32px minor grid, 160px major grid
  ctx.lineWidth = 1;
  ctx.strokeStyle = COLORS.gridMinor;
  ctx.beginPath();
  for (let x = 32; x < ARENA_W; x += 32) {
    if (x % 160 === 0) continue;
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, ARENA_H);
  }
  for (let y = 32; y < ARENA_H; y += 32) {
    if (y % 160 === 0) continue;
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(ARENA_W, y + 0.5);
  }
  ctx.stroke();

  ctx.strokeStyle = COLORS.gridMajor;
  ctx.beginPath();
  for (let x = 160; x < ARENA_W; x += 160) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, ARENA_H);
  }
  for (let y = 160; y < ARENA_H; y += 160) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(ARENA_W, y + 0.5);
  }
  ctx.stroke();

  // CRT rim: one hairline + corner ticks
  ctx.strokeStyle = 'rgba(111, 233, 255, 0.12)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(1, 1, ARENA_W - 2, ARENA_H - 2);

  ctx.strokeStyle = COLORS.gridCorner;
  ctx.lineWidth = 1.5;
  cornerBrackets(ctx, 0, 0, ARENA_W, ARENA_H, 26, 8);

  return canvas;
}

function makeVignette(): HTMLCanvasElement {
  const { canvas, ctx } = canvasOf(ARENA_W, ARENA_H);
  const g = ctx.createRadialGradient(
    ARENA_W / 2,
    ARENA_H / 2,
    ARENA_H * 0.28,
    ARENA_W / 2,
    ARENA_H / 2,
    ARENA_W * 0.62,
  );
  g.addColorStop(0, 'rgba(2, 3, 6, 0)');
  g.addColorStop(0.55, 'rgba(2, 3, 6, 0.16)');
  g.addColorStop(1, 'rgba(2, 3, 6, 0.58)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, ARENA_W, ARENA_H);
  return canvas;
}

function makeDanger(): HTMLCanvasElement {
  const { canvas, ctx } = canvasOf(ARENA_W, ARENA_H);
  const g = ctx.createRadialGradient(
    ARENA_W / 2,
    ARENA_H / 2,
    ARENA_H * 0.24,
    ARENA_W / 2,
    ARENA_H / 2,
    ARENA_W * 0.62,
  );
  g.addColorStop(0, 'rgba(255, 59, 78, 0)');
  g.addColorStop(0.55, 'rgba(255, 59, 78, 0.20)');
  g.addColorStop(1, 'rgba(255, 59, 78, 0.62)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, ARENA_W, ARENA_H);
  return canvas;
}

function makeScanlines(): HTMLCanvasElement {
  const s = TUNING.bakeScale;
  const { canvas, ctx } = canvasOf(ARENA_W * s, ARENA_H * s);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
  const step = 4; // 2 logical px
  for (let y = 0; y < canvas.height; y += step) {
    ctx.fillRect(0, y, canvas.width, step * 0.5);
  }
  return canvas;
}

function makeSweep(): HTMLCanvasElement {
  const { canvas, ctx } = canvasOf(8, 160);
  const g = ctx.createLinearGradient(0, 0, 0, 160);
  g.addColorStop(0, 'rgba(111, 233, 255, 0)');
  g.addColorStop(0.42, 'rgba(111, 233, 255, 0.05)');
  g.addColorStop(0.5, 'rgba(111, 233, 255, 0.10)');
  g.addColorStop(0.58, 'rgba(111, 233, 255, 0.05)');
  g.addColorStop(1, 'rgba(111, 233, 255, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 8, 160);
  return canvas;
}

function makeNoisePattern(ctx: CanvasRenderingContext2D): CanvasPattern {
  const size = 256;
  const { canvas, ctx: nctx } = canvasOf(size, size);
  const img = nctx.createImageData(size, size);
  const data = img.data;
  let seed = 0x1234567;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = ((seed >>> 16) & 0xff) / 255;
    data[i] = 150;
    data[i + 1] = 200;
    data[i + 2] = 220;
    data[i + 3] = Math.floor(v * v * 40);
  }
  nctx.putImageData(img, 0, 0);
  const pattern = ctx.createPattern(canvas, 'repeat');
  if (!pattern) throw new Error('ECHO renderer: noise pattern unavailable');
  return pattern;
}

function makeGlowSprite(color: string): HTMLCanvasElement {
  const size = TUNING.glowSize;
  const { canvas, ctx } = canvasOf(size, size);
  const [r, g, b] = hexToRgb(color);
  const c = size * 0.5;
  const grad = ctx.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.95)`);
  grad.addColorStop(0.22, `rgba(${r}, ${g}, ${b}, 0.55)`);
  grad.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, 0.20)`);
  grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

function paintWalls(target: HTMLCanvasElement, walls: readonly Rect[]): void {
  const ctx = target.getContext('2d');
  if (!ctx) return;
  const s = TUNING.bakeScale;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, target.width, target.height);
  ctx.scale(s, s);
  for (let i = 0; i < walls.length; i++) {
    const r = walls[i];
    roundRectPath(ctx, r.x, r.y, r.w, r.h, 3);
    ctx.fillStyle = COLORS.wall;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = COLORS.wallEdge;
    ctx.stroke();

    // top / left lit edge
    ctx.lineWidth = 1;
    ctx.strokeStyle = COLORS.wallTop;
    ctx.beginPath();
    const inset = 3;
    if (r.w >= r.h) {
      ctx.moveTo(r.x + inset, r.y + 1.5);
      ctx.lineTo(r.x + r.w - inset, r.y + 1.5);
    } else {
      ctx.moveTo(r.x + 1.5, r.y + inset);
      ctx.lineTo(r.x + 1.5, r.y + r.h - inset);
    }
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------
// renderer
// ---------------------------------------------------------------------------

class EchoRenderer implements Renderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private disposed = false;
  private assets: Assets | null = null;

  private readonly particles = new ParticleSystem();
  private readonly doorAnim = new Map<string, number>();
  private readonly plateAnim = new Map<string, number>();
  private readonly doorRects = new Map<string, Rect>();
  private readonly plateRects = new Map<string, Rect>();

  private readonly ghosts: Ghost[] = [];
  private ghostCursor = 0;

  private lastPlayerX = ARENA_W * 0.5;
  private lastPlayerY = ARENA_H * 0.5;
  private lastExitX = ARENA_W * 0.5;
  private lastExitY = ARENA_H * 0.5;
  private desyncX = -1;
  private desyncY = -1;

  private titleDust = 0;
  private sonar = 0;
  private stepAcc = 0;

  constructor(canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('ECHO renderer: 2d context unavailable');
    this.canvas = canvas;
    this.ctx = ctx;
    for (let i = 0; i < GHOST_MAX; i++) {
      this.ghosts.push({ x: 0, y: 0, life: 0 });
    }
  }

  // -- sizing ---------------------------------------------------------------

  /**
   * DPR-aware letterboxing. Runtime resize is detected here (cheap integer
   * compare) so no listeners / ResizeObserver need to be torn down on dispose.
   */
  private prepare(): void {
    const canvas = this.canvas;
    const ctx = this.ctx;
    const cw = canvas.clientWidth > 0 ? canvas.clientWidth : ARENA_W;
    const ch = canvas.clientHeight > 0 ? canvas.clientHeight : ARENA_H;
    const dpr =
      typeof window !== 'undefined' && window.devicePixelRatio
        ? Math.min(window.devicePixelRatio, 2)
        : 1;
    const pw = Math.max(1, Math.round(cw * dpr));
    const ph = Math.max(1, Math.round(ch * dpr));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = COLORS.bg;
    ctx.fillRect(0, 0, pw, ph);

    const scale = Math.min(pw / ARENA_W, ph / ARENA_H);
    const ox = (pw - ARENA_W * scale) * 0.5;
    const oy = (ph - ARENA_H * scale) * 0.5;
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
  }

  private buildAssets(): Assets {
    const { canvas: wallLayer } = canvasOf(
      ARENA_W * TUNING.bakeScale,
      ARENA_H * TUNING.bakeScale,
    );
    const blades = new Path2D();
    blades.arc(0, 0, 12, -0.95, 0.95, false);
    blades.arc(0, 0, 6.2, 0.95, -0.95, true);
    blades.closePath();
    return {
      floor: makeFloor(),
      vignette: makeVignette(),
      danger: makeDanger(),
      scanlines: makeScanlines(),
      sweep: makeSweep(),
      noise: makeNoisePattern(this.ctx),
      glows: new Map<string, HTMLCanvasElement>(),
      blades,
      wallLayer,
      wallLevel: -1,
    };
  }

  private ensureAssets(): Assets {
    let a = this.assets;
    if (!a) {
      a = this.buildAssets();
      this.assets = a;
    }
    return a;
  }

  private drawGlow(
    a: Assets,
    color: string,
    x: number,
    y: number,
    size: number,
    alpha: number,
  ): void {
    if (alpha <= 0.005 || size <= 0) return;
    let sprite = a.glows.get(color);
    if (!sprite) {
      sprite = makeGlowSprite(color);
      a.glows.set(color, sprite);
    }
    const ctx = this.ctx;
    const prevAlpha = ctx.globalAlpha;
    const prevOp = ctx.globalCompositeOperation;
    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = 'lighter';
    ctx.drawImage(sprite, x - size * 0.5, y - size * 0.5, size, size);
    ctx.globalAlpha = prevAlpha;
    ctx.globalCompositeOperation = prevOp;
  }

  // -- frame ----------------------------------------------------------------

  draw(view: FrameView, dtSeconds: number): void {
    if (this.disposed) return;
    const a = this.ensureAssets();
    const dt = dtSeconds > 0 ? Math.min(dtSeconds, 0.05) : 0;
    const ctx = this.ctx;
    this.prepare();

    this.lastPlayerX = view.player.x;
    this.lastPlayerY = view.player.y;
    this.lastExitX = view.exit.x + view.exit.w * 0.5;
    this.lastExitY = view.exit.y + view.exit.h * 0.5;

    this.particles.update(dt);
    this.spawnAmbient(view, dt);

    const isTitle = view.screen === 'title';

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, ARENA_W, ARENA_H);
    ctx.clip();

    const shakeAmp = view.fx.shake * TUNING.shakeMaxPx;
    const shakeX = shakeAmp > 0.01 ? Math.sin(view.time * 83.1) * shakeAmp : 0;
    const shakeY = shakeAmp > 0.01 ? Math.cos(view.time * 71.7) * shakeAmp * 0.8 : 0;
    const shaking = shakeX !== 0 || shakeY !== 0;

    if (shaking) {
      ctx.save();
      ctx.translate(shakeX, shakeY);
    }

    // baked room
    ctx.drawImage(a.floor, 0, 0, ARENA_W, ARENA_H);
    if (a.wallLevel !== view.levelIndex) {
      paintWalls(a.wallLayer, view.walls);
      a.wallLevel = view.levelIndex;
    }
    ctx.drawImage(a.wallLayer, 0, 0, ARENA_W, ARENA_H);

    this.drawExit(ctx, a, view);
    this.drawPlates(ctx, a, view, dt);
    this.drawDoors(ctx, a, view, dt);
    this.drawShards(ctx, a, view);

    this.drawEchoTrails(ctx, view);
    this.drawThreatLines(ctx, view);
    this.drawSentinels(ctx, a, view);
    this.drawEchoBodies(ctx, a, view);

    this.updateGhosts(view, dt);
    this.drawGhosts(ctx);
    this.drawPlayer(ctx, a, view, dt);

    if (shaking) ctx.restore();

    // title backdrop is dim so React can lay its menu over the world
    if (isTitle) {
      ctx.fillStyle = 'rgba(4, 6, 11, 0.52)';
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    }

    if (shaking) {
      ctx.save();
      ctx.translate(shakeX, shakeY);
    }
    this.particles.draw(ctx);
    if (shaking) ctx.restore();

    this.drawOverlay(a, view, isTitle);

    ctx.restore();
  }

  // -- ambience -------------------------------------------------------------

  private spawnAmbient(view: FrameView, dt: number): void {
    if (view.screen !== 'title') {
      this.titleDust = 0;
      this.sonar = 0;
      return;
    }
    this.titleDust += dt;
    while (this.titleDust >= 0.1) {
      this.titleDust -= 0.1;
      this.particles.dust(
        Math.random() * ARENA_W,
        ARENA_H * 0.35 + Math.random() * ARENA_H * 0.65,
        1,
        COLORS.cyan,
      );
    }
    this.sonar += dt;
    while (this.sonar >= 2.6) {
      this.sonar -= 2.6;
      this.particles.ring(
        ARENA_W * 0.5,
        ARENA_H * 0.5,
        16,
        545,
        2.8,
        1.2,
        COLORS.cyan,
        0.22,
      );
    }
  }

  // -- world actors ---------------------------------------------------------

  private drawExit(
    ctx: CanvasRenderingContext2D,
    a: Assets,
    view: FrameView,
  ): void {
    const r = view.exit;
    const cx = r.x + r.w * 0.5;
    const cy = r.y + r.h * 0.5;
    const t = view.time;
    const ready = view.exitReady;
    const deny = view.exitDeniedPulse;
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.6);

    this.drawGlow(
      a,
      ready ? COLORS.mint : COLORS.red,
      cx,
      cy,
      r.w * 1.7,
      ready ? 0.3 + 0.12 * pulse : 0.14 + 0.06 * pulse,
    );

    ctx.save();
    ctx.lineWidth = 1.6;
    roundRectPath(ctx, r.x, r.y, r.w, r.h, 6);
    ctx.strokeStyle = ready ? COLORS.mint : 'rgba(255, 90, 61, 0.55)';
    ctx.stroke();

    ctx.lineWidth = 1;
    roundRectPath(ctx, r.x + 5, r.y + 5, r.w - 10, r.h - 10, 4);
    ctx.strokeStyle = ready
      ? 'rgba(124, 255, 196, 0.35)'
      : 'rgba(255, 90, 61, 0.22)';
    ctx.stroke();

    if (ready) {
      // expanding readiness ring
      const k = (t * 0.62) % 1;
      ctx.globalAlpha = (1 - k) * 0.5;
      ctx.strokeStyle = COLORS.mint;
      ctx.lineWidth = 1.5;
      roundRectPath(
        ctx,
        r.x - 4 - k * 22,
        r.y - 4 - k * 22,
        r.w + 8 + k * 44,
        r.h + 8 + k * 44,
        8,
      );
      ctx.stroke();
      ctx.globalAlpha = 1;

      // four arrows pulling inward
      const ax = 8 + 2 * pulse;
      ctx.strokeStyle = COLORS.mint;
      ctx.lineWidth = 1.6;
      ctx.globalAlpha = 0.55 + 0.35 * pulse;
      ctx.beginPath();
      ctx.moveTo(r.x + ax, cy - 5);
      ctx.lineTo(r.x + ax + 6, cy);
      ctx.lineTo(r.x + ax, cy + 5);
      ctx.moveTo(r.x + r.w - ax, cy - 5);
      ctx.lineTo(r.x + r.w - ax - 6, cy);
      ctx.lineTo(r.x + r.w - ax, cy + 5);
      ctx.moveTo(cx - 5, r.y + ax);
      ctx.lineTo(cx, r.y + ax + 6);
      ctx.lineTo(cx + 5, r.y + ax);
      ctx.moveTo(cx - 5, r.y + r.h - ax);
      ctx.lineTo(cx, r.y + r.h - ax - 6);
      ctx.lineTo(cx + 5, r.y + r.h - ax);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else {
      // locked: dim red slash
      ctx.globalAlpha = 0.4 + deny * 0.4;
      ctx.strokeStyle = COLORS.red;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(r.x + 8, r.y + 8);
      ctx.lineTo(r.x + r.w - 8, r.y + r.h - 8);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    if (deny > 0.01) {
      const k = 1 - deny;
      ctx.fillStyle = `rgba(255, 90, 61, ${0.1 * deny})`;
      roundRectPath(ctx, r.x, r.y, r.w, r.h, 6);
      ctx.fill();

      ctx.globalAlpha = deny * 0.7;
      ctx.strokeStyle = COLORS.red;
      ctx.lineWidth = 2;
      roundRectPath(
        ctx,
        r.x - 3 - k * 14,
        r.y - 3 - k * 14,
        r.w + 6 + k * 28,
        r.h + 6 + k * 28,
        8,
      );
      ctx.stroke();
      ctx.globalAlpha = 1;
      this.drawGlow(a, COLORS.red, cx, cy, r.w * 1.3, deny * 0.4);
    }

    ctx.restore();
  }

  private drawPlates(
    ctx: CanvasRenderingContext2D,
    a: Assets,
    view: FrameView,
    dt: number,
  ): void {
    const t = view.time;
    for (let i = 0; i < view.plates.length; i++) {
      const p = view.plates[i];
      let anim = this.plateAnim.get(p.id) ?? 0;
      anim += ((p.pressed ? 1 : 0) - anim) * Math.min(1, dt * 12);
      this.plateAnim.set(p.id, anim);
      this.plateRects.set(p.id, p.rect);

      const r = p.rect;
      const cx = r.x + r.w * 0.5;
      const cy = r.y + r.h * 0.5;

      if (anim > 0.02) {
        this.drawGlow(a, COLORS.amber, cx, cy, 86, 0.18 + 0.22 * anim);
      }

      ctx.save();
      roundRectPath(ctx, r.x, r.y, r.w, r.h, 5);
      ctx.fillStyle = `rgba(255, 196, 107, ${0.07 + 0.09 * anim})`;
      ctx.fill();

      ctx.lineWidth = 1.5;
      if (anim > 0.5) {
        ctx.setLineDash([]);
        ctx.strokeStyle = COLORS.amber;
      } else {
        ctx.setLineDash(DASH_PLATE);
        ctx.strokeStyle = 'rgba(255, 196, 107, 0.45)';
      }
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = `rgba(255, 196, 107, ${0.35 + 0.5 * anim})`;
      ctx.lineWidth = 1.6;
      cornerBrackets(ctx, r.x, r.y, r.w, r.h, 9, 2.5);

      if (anim > 0.05) {
        // three pressure bars
        ctx.fillStyle = `rgba(255, 196, 107, ${0.9 * anim})`;
        const bw = 2.6;
        const bh = 20;
        for (let k = -1; k <= 1; k++) {
          ctx.fillRect(cx + k * 9 - bw * 0.5, cy - bh * 0.5, bw, bh);
        }
        // sonar ping from the plate
        const pk = (t * 0.8 + i * 0.37) % 1;
        ctx.globalAlpha = (1 - pk) * 0.4 * anim;
        ctx.strokeStyle = COLORS.amber;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(cx, cy, 8 + pk * 44, 0, TAU);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    }
  }

  private drawDoors(
    ctx: CanvasRenderingContext2D,
    a: Assets,
    view: FrameView,
    dt: number,
  ): void {
    for (let i = 0; i < view.doors.length; i++) {
      const d = view.doors[i];
      let anim = this.doorAnim.get(d.id) ?? 0;
      const target = d.open ? 1 : 0;
      // ~0.2s opening / closing transition
      anim += (target - anim) * Math.min(1, dt * 9);
      if (Math.abs(target - anim) < 0.002) anim = target;
      this.doorAnim.set(d.id, anim);
      this.doorRects.set(d.id, d.rect);

      const r = d.rect;
      const alpha = 1 - 0.88 * anim;
      if (anim < 0.02) {
        this.paintDoor(ctx, r.x, r.y, r.w, r.h, 1);
      } else {
        const vertical = r.h >= r.w;
        const gap = (vertical ? r.h : r.w) * 0.42 * anim;
        if (vertical) {
          this.paintDoor(
            ctx,
            r.x,
            r.y,
            r.w,
            Math.max(1, r.h * 0.5 - gap),
            alpha,
          );
          this.paintDoor(
            ctx,
            r.x,
            r.y + r.h * 0.5 + gap,
            r.w,
            Math.max(1, r.h * 0.5 - gap),
            alpha,
          );
        } else {
          this.paintDoor(
            ctx,
            r.x,
            r.y,
            Math.max(1, r.w * 0.5 - gap),
            r.h,
            alpha,
          );
          this.paintDoor(
            ctx,
            r.x + r.w * 0.5 + gap,
            r.y,
            Math.max(1, r.w * 0.5 - gap),
            r.h,
            alpha,
          );
        }
        const cx = r.x + r.w * 0.5;
        const cy = r.y + r.h * 0.5;
        this.drawGlow(a, COLORS.red, cx, cy, 70, 0.22 * anim);
        // hot seam in the gap
        ctx.save();
        ctx.globalAlpha = 0.25 + 0.45 * anim;
        ctx.strokeStyle = 'rgba(255, 196, 107, 0.65)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (vertical) {
          ctx.moveTo(r.x + 2, cy);
          ctx.lineTo(r.x + r.w - 2, cy);
        } else {
          ctx.moveTo(cx, r.y + 2);
          ctx.lineTo(cx, r.y + r.h - 2);
        }
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  private paintDoor(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    alpha: number,
  ): void {
    if (w <= 0.2 || h <= 0.2 || alpha <= 0.01) return;
    ctx.save();
    ctx.globalAlpha = alpha;

    roundRectPath(ctx, x, y, w, h, 2);
    ctx.fillStyle = 'rgba(52, 14, 11, 0.92)';
    ctx.fill();

    ctx.save();
    ctx.clip();
    ctx.strokeStyle = 'rgba(255, 90, 61, 0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const step = 9;
    for (let o = -h; o < w + h; o += step) {
      ctx.moveTo(x + o, y);
      ctx.lineTo(x + o + h, y + h);
    }
    ctx.stroke();
    ctx.restore();

    ctx.strokeStyle = 'rgba(255, 90, 61, 0.9)';
    ctx.lineWidth = 1.5;
    roundRectPath(
      ctx,
      x + 0.75,
      y + 0.75,
      Math.max(0.5, w - 1.5),
      Math.max(0.5, h - 1.5),
      2,
    );
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 196, 107, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (h >= w) {
      ctx.moveTo(x + w - 2, y + 2);
      ctx.lineTo(x + w - 2, y + h - 2);
    } else {
      ctx.moveTo(x + 2, y + h - 2);
      ctx.lineTo(x + w - 2, y + h - 2);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawShards(
    ctx: CanvasRenderingContext2D,
    a: Assets,
    view: FrameView,
  ): void {
    const t = view.time;
    for (let i = 0; i < view.shards.length; i++) {
      const s = view.shards[i];
      if (s.collected) continue;
      const rot = t * 1.05 + i * 1.6;
      const breathe = 0.82 + 0.18 * Math.sin(t * 2.1 + i * 1.3);

      this.drawGlow(a, COLORS.magenta, s.x, s.y, 52 * breathe, 0.42 + 0.12 * breathe);

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(rot);
      const rr = 9 * (0.94 + 0.06 * breathe);
      ctx.beginPath();
      ctx.moveTo(0, -rr);
      ctx.lineTo(rr, 0);
      ctx.lineTo(0, rr);
      ctx.lineTo(-rr, 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255, 77, 157, 0.16)';
      ctx.fill();
      ctx.strokeStyle = COLORS.magenta;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // inner facet
      ctx.rotate(-rot * 0.7);
      ctx.beginPath();
      ctx.moveTo(0, -4.2);
      ctx.lineTo(4.2, 0);
      ctx.lineTo(0, 4.2);
      ctx.lineTo(-4.2, 0);
      ctx.closePath();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(s.x, s.y, 2.3, 0, TAU);
      ctx.fill();
      this.drawGlow(a, COLORS.white, s.x, s.y, 16, 0.4 * breathe);
    }
  }

  // -- echoes ---------------------------------------------------------------

  private echoOnPlate(
    x: number,
    y: number,
    plates: readonly PlateView[],
  ): boolean {
    for (let i = 0; i < plates.length; i++) {
      const r = plates[i].rect;
      if (
        x >= r.x - 10 &&
        x <= r.x + r.w + 10 &&
        y >= r.y - 10 &&
        y <= r.y + r.h + 10
      ) {
        return true;
      }
    }
    return false;
  }

  private drawEchoTrails(
    ctx: CanvasRenderingContext2D,
    view: FrameView,
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = COLORS.cyan;

    for (let e = 0; e < view.echoes.length; e++) {
      const echo = view.echoes[e];
      const end = Math.min(
        echo.path.length,
        Math.max(0, Math.floor(echo.tick)),
      );
      if (end < 2) continue;

      for (let b = 0; b < TRAIL_BANDS; b++) {
        const start = Math.floor((end * b) / TRAIL_BANDS);
        const stop = Math.floor((end * (b + 1)) / TRAIL_BANDS);
        if (stop - start < 1) continue;
        const from = Math.max(0, start - 1);
        const f = (b + 1) / TRAIL_BANDS;
        ctx.globalAlpha = (0.06 + 0.42 * Math.pow(f, 1.6)) * 0.85;
        ctx.lineWidth =
          TUNING.echoTrailWidthMin +
          (TUNING.echoTrailWidthMax - TUNING.echoTrailWidthMin) * f;
        ctx.beginPath();
        const p0 = echo.path[from];
        ctx.moveTo(p0.x, p0.y);
        for (let i = from + 1; i < stop; i++) {
          const p = echo.path[i];
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawEchoBodies(
    ctx: CanvasRenderingContext2D,
    a: Assets,
    view: FrameView,
  ): void {
    const t = view.time;
    for (let e = 0; e < view.echoes.length; e++) {
      const echo = view.echoes[e];
      const overPlate = this.echoOnPlate(echo.x, echo.y, view.plates);
      const pulse = echo.tick <= 10 ? 1 - echo.tick / 10 : 0;
      const baseAlpha = 0.32 + (overPlate ? 0.14 : 0) + pulse * 0.12;
      const r = 12.5 + Math.sin(t * 2.6 + echo.index * 1.7) * 1.2;

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      ctx.globalAlpha = baseAlpha;
      ctx.strokeStyle = COLORS.cyan;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(echo.x, echo.y, r, 0, TAU);
      ctx.stroke();

      ctx.globalAlpha = baseAlpha * 0.45;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(echo.x, echo.y, r + 3.4, 0, TAU);
      ctx.stroke();

      // little identity ticks instead of text
      if (echo.index > 0) {
        ctx.globalAlpha = baseAlpha * 0.8;
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        const ticks = Math.min(echo.index, 8);
        for (let k = 0; k < ticks; k++) {
          const ang = -Math.PI * 0.5 + k * 0.42;
          const ca = Math.cos(ang);
          const sa = Math.sin(ang);
          ctx.moveTo(echo.x + ca * (r + 2), echo.y + sa * (r + 2));
          ctx.lineTo(echo.x + ca * (r + 5.5), echo.y + sa * (r + 5.5));
        }
        ctx.stroke();
      }

      ctx.globalAlpha = baseAlpha * 1.15;
      ctx.fillStyle = COLORS.white;
      ctx.beginPath();
      ctx.arc(echo.x, echo.y, 2.6, 0, TAU);
      ctx.fill();

      // rewind pulse ring while the echo is at tick ~0
      if (pulse > 0) {
        ctx.globalAlpha = pulse * 0.45;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(echo.x, echo.y, r + 6 + (1 - pulse) * 26, 0, TAU);
        ctx.stroke();
      }

      ctx.restore();

      if (overPlate) {
        this.drawGlow(
          a,
          COLORS.amber,
          echo.x,
          echo.y,
          40,
          0.12 + 0.05 * Math.sin(t * 5 + echo.index),
        );
      } else {
        this.drawGlow(a, COLORS.cyan, echo.x, echo.y, 44, 0.1);
      }
    }
  }

  // -- sentinels ------------------------------------------------------------

  private drawThreatLines(
    ctx: CanvasRenderingContext2D,
    view: FrameView,
  ): void {
    if (view.sentinels.length === 0) return;
    ctx.save();
    ctx.setLineDash(DASH_THREAT);
    ctx.lineDashOffset = -view.time * 26;
    ctx.strokeStyle = COLORS.sentinel;
    ctx.globalAlpha = 0.15;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < view.sentinels.length; i++) {
      const s = view.sentinels[i];
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.targetX, s.targetY);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawSentinels(
    ctx: CanvasRenderingContext2D,
    a: Assets,
    view: FrameView,
  ): void {
    const t = view.time;
    for (let i = 0; i < view.sentinels.length; i++) {
      const s = view.sentinels[i];
      const rot = t * 2.1 + i * 1.9;

      this.drawGlow(a, COLORS.sentinel, s.x, s.y, s.radius * 7.5, 0.38);

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(rot);
      ctx.globalCompositeOperation = 'lighter';
      for (let b = 0; b < 3; b++) {
        ctx.rotate(TAU / 3);
        // dull red blade body under additive blending, bright cutting edge
        ctx.fillStyle = 'rgba(88, 15, 25, 0.9)';
        ctx.fill(a.blades);
        ctx.strokeStyle = 'rgba(255, 59, 78, 0.85)';
        ctx.lineWidth = 1.1;
        ctx.stroke(a.blades);
      }
      ctx.restore();

      // body + eye
      const dx = s.targetX - s.x;
      const dy = s.targetY - s.y;
      const d = Math.hypot(dx, dy) || 1;
      const ex = (dx / d) * 2.1;
      const ey = (dy / d) * 2.1;

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(4, s.radius - 3), 0, TAU);
      ctx.fillStyle = 'rgba(28, 6, 12, 0.85)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 59, 78, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(ex, ey, 4.6, 0, TAU);
      ctx.fillStyle = COLORS.sentinel;
      ctx.globalAlpha = 0.85;
      ctx.fill();
      ctx.globalAlpha = 1;

      ctx.beginPath();
      ctx.arc(ex * 1.15, ey * 1.15, 2.1, 0, TAU);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.restore();

      this.drawGlow(a, COLORS.white, s.x + ex, s.y + ey, 20, 0.3);
    }
  }

  // -- player ---------------------------------------------------------------

  private updateGhosts(view: FrameView, dt: number): void {
    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      if (g.life > 0) g.life -= dt;
    }
    if (view.player.dashTicks > 0) {
      const g = this.ghosts[this.ghostCursor];
      this.ghostCursor = (this.ghostCursor + 1) % this.ghosts.length;
      g.x = view.player.x;
      g.y = view.player.y;
      g.life = GHOST_LIFE;
    }
  }

  private drawGhosts(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = COLORS.cyan;
    for (let i = 0; i < this.ghosts.length; i++) {
      const g = this.ghosts[i];
      if (g.life <= 0) continue;
      const k = g.life / GHOST_LIFE;
      ctx.globalAlpha = k * k * 0.22;
      ctx.lineWidth = 1 + k;
      ctx.beginPath();
      ctx.arc(g.x, g.y, 8.5, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPlayer(
    ctx: CanvasRenderingContext2D,
    a: Assets,
    view: FrameView,
    dt: number,
  ): void {
    const p = view.player;
    const speed = Math.hypot(p.vx, p.vy);
    const ratio = Math.min(1, speed / PLAYER_MAX_SPEED);
    const dashing = p.dashTicks > 0;
    const boost = dashing ? 1 : 0;
    const facing =
      speed > 12
        ? Math.atan2(p.vy, p.vx)
        : Math.atan2(p.facingY, p.facingX);

    // restrained footstep dust while moving (dash already throws streaks)
    if (!dashing && ratio > 0.15) {
      this.stepAcc += dt * ratio;
      while (this.stepAcc > 0.22) {
        this.stepAcc -= 0.22;
        this.particles.burst(
          p.x - Math.cos(facing) * 7,
          p.y - Math.sin(facing) * 7,
          1,
          'rgba(111, 233, 255, 0.55)',
          4,
          22,
          0.16,
          0.34,
          0.8,
          1.5,
          6,
        );
      }
    }

    this.drawGlow(
      a,
      COLORS.cyan,
      p.x,
      p.y,
      66 + 26 * ratio + 26 * boost,
      0.3 + 0.18 * ratio + 0.18 * boost,
    );

    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(facing);
    const stretch = ratio * 0.18 + boost * 0.26;
    ctx.scale(1 + stretch, 1 - stretch * 0.6);

    // facing wedge
    ctx.beginPath();
    ctx.moveTo(15, 0);
    ctx.lineTo(6, -4.2);
    ctx.lineTo(6, 4.2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(111, 233, 255, 0.55)';
    ctx.fill();

    // outer halo ring
    ctx.beginPath();
    ctx.arc(0, 0, 11.2, 0, TAU);
    ctx.strokeStyle = 'rgba(111, 233, 255, 0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // cyan shell
    ctx.beginPath();
    ctx.arc(0, 0, 8.4, 0, TAU);
    ctx.strokeStyle = COLORS.cyan;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // white core
    ctx.beginPath();
    ctx.arc(0, 0, 5.4, 0, TAU);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.restore();
  }

  // -- screen overlays ------------------------------------------------------

  private drawPulses(ctx: CanvasRenderingContext2D, view: FrameView): void {
    const fx = view.fx;
    const cx = this.lastPlayerX;
    const cy = this.lastPlayerY;

    if (fx.phasePulse > 0.01) {
      const p = fx.phasePulse;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 2; k++) {
        const r = 34 + (1 - p) * 720 + k * 96;
        ctx.globalAlpha = p * (0.3 - k * 0.11);
        ctx.strokeStyle = COLORS.cyan;
        ctx.lineWidth = 1.5 + 3 * p;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (fx.desyncPulse > 0.01) {
      const p = fx.desyncPulse;
      const dx = this.desyncX >= 0 ? this.desyncX : cx;
      const dy = this.desyncY >= 0 ? this.desyncY : cy;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(255, 59, 78, ${0.12 * p})`;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
      for (let k = 0; k < 3; k++) {
        const r = 30 + (1 - p) * 600 + k * 70;
        ctx.globalAlpha = p * (0.45 - k * 0.11);
        ctx.strokeStyle = COLORS.sentinel;
        ctx.lineWidth = 1.4 + 2.5 * p;
        ctx.beginPath();
        ctx.arc(dx, dy, r, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }

    if (fx.clearPulse > 0.01) {
      const p = fx.clearPulse;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 2; k++) {
        const r = 24 + (1 - p) * 420 + k * 52;
        ctx.globalAlpha = p * (0.5 - k * 0.18);
        ctx.strokeStyle = COLORS.mint;
        ctx.lineWidth = 2 + 3 * p;
        ctx.beginPath();
        ctx.arc(this.lastExitX, this.lastExitY, r, 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawOverlay(
    a: Assets,
    view: FrameView,
    isTitle: boolean,
  ): void {
    const ctx = this.ctx;
    const t = view.time;

    ctx.drawImage(a.vignette, 0, 0, ARENA_W, ARENA_H);

    // sentinel proximity = red creeping in from the edges
    let close = 0;
    for (let i = 0; i < view.sentinels.length; i++) {
      const s = view.sentinels[i];
      const dx = s.x - view.player.x;
      const dy = s.y - view.player.y;
      const d = Math.hypot(dx, dy);
      const c = clamp(1 - (d - 64) / 170, 0, 1);
      if (c > close) close = c;
    }
    if (close > 0.01) {
      const pulse = 0.82 + 0.18 * Math.sin(t * 8.4);
      ctx.globalAlpha = close * 0.55 * pulse;
      ctx.drawImage(a.danger, 0, 0, ARENA_W, ARENA_H);
      ctx.globalAlpha = 1;
    }
    if (close > 0.35) {
      const k = (t * 1.7) % 1;
      ctx.globalAlpha = (1 - k) * 0.3 * close;
      ctx.strokeStyle = COLORS.sentinel;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(view.player.x, view.player.y, 18 + k * 28, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // faint CRT edge bleed
    ctx.strokeStyle = 'rgba(111, 233, 255, 0.07)';
    ctx.lineWidth = 3;
    ctx.strokeRect(1.5, 1.5, ARENA_W - 3, ARENA_H - 3);

    ctx.globalAlpha = isTitle ? 0.62 : TUNING.scanlineAlpha;
    ctx.drawImage(a.scanlines, 0, 0, ARENA_W, ARENA_H);
    ctx.globalAlpha = 1;

    // static grain, cached tile dragged slowly so it reads as film noise
    const ox = (t * 9) % 256;
    const oy = (t * 5) % 256;
    ctx.save();
    ctx.globalAlpha = TUNING.noiseAlpha;
    ctx.translate(-ox, -oy);
    ctx.fillStyle = a.noise;
    ctx.fillRect(0, 0, ARENA_W + 256, ARENA_H + 256);
    ctx.restore();

    // slow sonar sweep
    const sy = ((t * 46) % (ARENA_H + 160)) - 160;
    ctx.globalAlpha = isTitle ? 0.85 : 0.5;
    ctx.drawImage(a.sweep, 0, sy, ARENA_W, 160);
    ctx.globalAlpha = 1;

    this.drawPulses(ctx, view);

    if (view.fx.flash > 0.005) {
      ctx.fillStyle = `rgba(234, 251, 255, ${0.55 * view.fx.flash})`;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
    }

    if (view.fx.hitstop > 0.01) {
      ctx.fillStyle = `rgba(96, 22, 48, ${0.1 * view.fx.hitstop})`;
      ctx.fillRect(0, 0, ARENA_W, ARENA_H);
      ctx.globalAlpha = 0.22 * view.fx.hitstop;
      ctx.drawImage(a.vignette, 0, 0, ARENA_W, ARENA_H);
      ctx.globalAlpha = 1;
    }
  }

  // -- events ---------------------------------------------------------------

  onEvents(events: readonly GameEvent[]): void {
    if (this.disposed) return;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      switch (ev.type) {
        case 'phaseStart': {
          this.particles.ring(
            this.lastPlayerX,
            this.lastPlayerY,
            18,
            240,
            0.55,
            3,
            COLORS.cyan,
            0.6,
          );
          this.particles.ring(
            this.lastPlayerX,
            this.lastPlayerY,
            10,
            120,
            0.35,
            1.4,
            COLORS.white,
            0.35,
          );
          this.particles.burst(
            this.lastPlayerX,
            this.lastPlayerY,
            12,
            COLORS.cyan,
            60,
            240,
            0.25,
            0.5,
            1,
            2.2,
            3,
          );
          break;
        }
        case 'phaseEnd': {
          const red = ev.cause === 'desync';
          this.particles.ring(
            this.lastPlayerX,
            this.lastPlayerY,
            12,
            red ? 190 : 150,
            0.45,
            2,
            red ? COLORS.sentinel : COLORS.cyan,
            red ? 0.55 : 0.4,
          );
          break;
        }
        case 'echoSpawn': {
          this.particles.ring(
            this.lastPlayerX,
            this.lastPlayerY,
            8,
            80,
            0.4,
            1.5,
            COLORS.cyan,
            0.4,
          );
          break;
        }
        case 'shard': {
          this.particles.burst(
            ev.x,
            ev.y,
            24,
            COLORS.magenta,
            30,
            190,
            0.25,
            0.7,
            1,
            2.8,
            2.6,
          );
          this.particles.burst(
            ev.x,
            ev.y,
            6,
            COLORS.white,
            20,
            90,
            0.18,
            0.4,
            1,
            2,
            3,
          );
          this.particles.ring(
            ev.x,
            ev.y,
            4,
            30,
            0.32,
            1.6,
            COLORS.magenta,
            0.65,
          );
          break;
        }
        case 'plate': {
          const r = this.plateRects.get(ev.id);
          if (r) {
            const cx = r.x + r.w * 0.5;
            const cy = r.y + r.h * 0.5;
            this.particles.ring(
              cx,
              cy,
              8,
              48,
              0.4,
              2,
              COLORS.amber,
              ev.pressed ? 0.7 : 0.3,
            );
            this.particles.burst(
              cx,
              cy,
              ev.pressed ? 10 : 4,
              COLORS.amber,
              20,
              110,
              0.2,
              0.45,
              1,
              2,
              3.5,
            );
          }
          break;
        }
        case 'door': {
          const r = this.doorRects.get(ev.id);
          if (r) {
            const cx = r.x + r.w * 0.5;
            const cy = r.y + r.h * 0.5;
            this.particles.ring(
              cx,
              cy,
              10,
              70,
              0.45,
              2,
              COLORS.red,
              0.6,
            );
            this.particles.burst(
              cx,
              cy,
              16,
              COLORS.red,
              40,
              180,
              0.25,
              0.55,
              1,
              2.4,
              2.4,
            );
            this.particles.burst(
              cx,
              cy,
              6,
              COLORS.amber,
              20,
              120,
              0.2,
              0.45,
              1,
              2,
              3,
            );
          }
          break;
        }
        case 'dash': {
          this.particles.streak(
            ev.x,
            ev.y,
            ev.dirX,
            ev.dirY,
            10,
            COLORS.cyan,
            90,
            0.28,
          );
          this.particles.burst(
            ev.x,
            ev.y,
            5,
            COLORS.white,
            10,
            60,
            0.15,
            0.3,
            1,
            1.8,
            4,
          );
          break;
        }
        case 'desync': {
          this.desyncX = ev.x;
          this.desyncY = ev.y;
          this.particles.burst(
            ev.x,
            ev.y,
            34,
            COLORS.red,
            50,
            260,
            0.3,
            0.8,
            1.2,
            3,
            2.2,
          );
          this.particles.burst(
            ev.x,
            ev.y,
            10,
            COLORS.sentinel,
            20,
            120,
            0.2,
            0.5,
            1,
            2,
            3,
          );
          this.particles.ring(ev.x, ev.y, 6, 60, 0.4, 2.4, COLORS.red, 0.7);
          this.particles.ring(
            ev.x,
            ev.y,
            4,
            110,
            0.6,
            1.4,
            COLORS.sentinel,
            0.45,
          );
          break;
        }
        case 'exitDenied': {
          this.particles.burst(
            ev.x,
            ev.y,
            8,
            COLORS.red,
            20,
            110,
            0.18,
            0.4,
            1,
            2,
            3.2,
          );
          this.particles.ring(
            ev.x,
            ev.y,
            4,
            34,
            0.28,
            1.4,
            COLORS.red,
            0.55,
          );
          break;
        }
        case 'levelClear': {
          const x = this.lastExitX;
          const y = this.lastExitY;
          this.particles.burst(
            x,
            y,
            40,
            COLORS.mint,
            60,
            300,
            0.35,
            0.9,
            1.2,
            3,
            2,
          );
          this.particles.burst(
            x,
            y,
            12,
            COLORS.white,
            20,
            140,
            0.2,
            0.5,
            1,
            2,
            3,
          );
          this.particles.ring(x, y, 10, 150, 0.7, 2.6, COLORS.mint, 0.7);
          break;
        }
        case 'runFailed': {
          this.particles.burst(
            this.lastPlayerX,
            this.lastPlayerY,
            16,
            COLORS.red,
            30,
            160,
            0.25,
            0.6,
            1,
            2,
            2.8,
          );
          break;
        }
      }
    }
  }

  // -- lifecycle ------------------------------------------------------------

  dispose(): void {
    this.disposed = true;
    this.particles.dispose();
    // no DOM listeners or ResizeObserver were registered: resize is detected
    // in prepare(), so dropping the baked canvases is the whole teardown.
    this.assets = null;
    this.doorAnim.clear();
    this.plateAnim.clear();
    this.doorRects.clear();
    this.plateRects.clear();
  }
}

export function createRenderer(canvas: HTMLCanvasElement): Renderer {
  return new EchoRenderer(canvas);
}
