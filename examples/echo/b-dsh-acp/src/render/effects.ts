/**
 * ECHO / 回声 —— 程序化 Canvas 特效层
 * 约束：逻辑坐标 960x600；粒子池硬上限 320（超出丢最旧）；无大范围 shadowBlur；
 * 零外部资源；所有绘制保持 ctx.save()/restore() 成对。
 */
import type { EffectsApi } from '../game/api';
import { echoColor, type ThemeColors } from './theme';

const MAX_PARTICLES = 320;
const MAX_RINGS = 32;

const SHAKE_MAX_PX = 12;
const SHAKE_DURATION_S = 0.25;

const HITSTOP_MAX_MS = 400;

const FLASH_DURATION_S = 0.14;
const FLASH_MAX_ALPHA = 0.24;

const CHROMA_DURATION_S = 0.28;
const MAX_DT_S = 0.1;

const NOISE_TILE_SIZE = 128;
const NOISE_SEED = 0x51a7e3c9;
const FX_PRNG_SEED = 0x9e3779b9;

const PARTICLE_DOT = 0;
const PARTICLE_SPARK = 1;
const PARTICLE_DIAMOND = 2;

type ParticleKind = typeof PARTICLE_DOT | typeof PARTICLE_SPARK | typeof PARTICLE_DIAMOND;

interface Particle {
  alive: boolean;
  bornSeq: number;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  drag: number;
  age: number;
  life: number;
  size: number;
  color: string;
  baseAlpha: number;
}

interface Ring {
  alive: boolean;
  bornSeq: number;
  x: number;
  y: number;
  rStart: number;
  rEnd: number;
  age: number;
  life: number;
  lineWidth: number;
  color: string;
  baseAlpha: number;
  dashed: boolean;
}

interface BackdropCache {
  ctx: CanvasRenderingContext2D | null;
  w: number;
  h: number;
  vigGrad: CanvasGradient | null;
  noisePattern: CanvasPattern | null;
  scanPattern: CanvasPattern | null;
  patternsReady: boolean;
}

function makePrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createNoiseCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = NOISE_TILE_SIZE;
    canvas.height = NOISE_TILE_SIZE;
    const nctx = canvas.getContext('2d');
    if (!nctx) return null;

    const img = nctx.createImageData(NOISE_TILE_SIZE, NOISE_TILE_SIZE);
    const data = img.data;
    const rand = makePrng(NOISE_SEED);
    const total = NOISE_TILE_SIZE * NOISE_TILE_SIZE;

    for (let i = 0; i < total; i++) {
      const idx = i * 4;
      const v = rand();
      // 稀疏冷白微粒，保持底色纯净
      if (v > 0.72) {
        const luma = 170 + Math.floor(((v - 0.72) / 0.28) * 65);
        data[idx] = luma;
        data[idx + 1] = Math.min(255, luma + 8);
        data[idx + 2] = Math.min(255, luma + 18);
        data[idx + 3] = 5 + Math.floor(rand() * 9);
      } else {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 0;
      }
    }
    nctx.putImageData(img, 0, 0);
    return canvas;
  } catch {
    return null;
  }
}

function createScanlineCanvas(scanlineColor: string): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 4;
    const sctx = canvas.getContext('2d');
    if (!sctx) return null;
    sctx.clearRect(0, 0, 4, 4);
    sctx.fillStyle = scanlineColor;
    sctx.fillRect(0, 0, 4, 1);
    return canvas;
  } catch {
    return null;
  }
}

function createEmptyParticle(): Particle {
  return {
    alive: false,
    bornSeq: 0,
    kind: PARTICLE_DOT,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    drag: 4,
    age: 0,
    life: 0.3,
    size: 2,
    color: '#ffffff',
    baseAlpha: 1,
  };
}

function createEmptyRing(): Ring {
  return {
    alive: false,
    bornSeq: 0,
    x: 0,
    y: 0,
    rStart: 4,
    rEnd: 32,
    age: 0,
    life: 0.35,
    lineWidth: 1.5,
    color: '#ffffff',
    baseAlpha: 1,
    dashed: false,
  };
}

export function createEffects(theme: ThemeColors): EffectsApi {
  const particles: Particle[] = new Array<Particle>(MAX_PARTICLES);
  for (let i = 0; i < MAX_PARTICLES; i++) {
    particles[i] = createEmptyParticle();
  }

  const rings: Ring[] = new Array<Ring>(MAX_RINGS);
  for (let i = 0; i < MAX_RINGS; i++) {
    rings[i] = createEmptyRing();
  }

  let prng = makePrng(FX_PRNG_SEED);
  let particleSeq = 0;
  let ringSeq = 0;

  let shakePeak = 0;
  let shakeTime = 0;
  let shakeX = 0;
  let shakeY = 0;

  let hitstopRemainingMs = 0;

  let flashPeak = 0;
  let flashTime = 0;

  let chromaPeak = 0;
  let chromaTime = 0;

  let beamSparkCounter = 0;
  let simTime = 0;
  let lastBeamRingTime = -1;

  const noiseCanvas = createNoiseCanvas();
  const scanCanvas = createScanlineCanvas(theme.scanline);

  const cache: BackdropCache = {
    ctx: null,
    w: 0,
    h: 0,
    vigGrad: null,
    noisePattern: null,
    scanPattern: null,
    patternsReady: false,
  };

  function randRange(min: number, max: number): number {
    return min + prng() * (max - min);
  }

  function acquireParticleSlot(): Particle {
    let oldest = particles[0];
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (!p.alive) return p;
      if (p.bornSeq < oldest.bornSeq) {
        oldest = p;
      }
    }
    return oldest;
  }

  function spawnParticle(
    kind: ParticleKind,
    x: number,
    y: number,
    vx: number,
    vy: number,
    drag: number,
    life: number,
    size: number,
    color: string,
    baseAlpha: number,
  ): void {
    const p = acquireParticleSlot();
    particleSeq += 1;
    p.alive = true;
    p.bornSeq = particleSeq;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = vx;
    p.vy = vy;
    p.drag = drag;
    p.age = 0;
    p.life = life;
    p.size = size;
    p.color = color;
    p.baseAlpha = baseAlpha;
  }

  function acquireRingSlot(): Ring {
    let oldest = rings[0];
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = rings[i];
      if (!r.alive) return r;
      if (r.bornSeq < oldest.bornSeq) {
        oldest = r;
      }
    }
    return oldest;
  }

  function spawnRing(
    x: number,
    y: number,
    rStart: number,
    rEnd: number,
    life: number,
    lineWidth: number,
    color: string,
    baseAlpha: number,
    dashed = false,
  ): void {
    const r = acquireRingSlot();
    ringSeq += 1;
    r.alive = true;
    r.bornSeq = ringSeq;
    r.x = x;
    r.y = y;
    r.rStart = rStart;
    r.rEnd = rEnd;
    r.age = 0;
    r.life = life;
    r.lineWidth = lineWidth;
    r.color = color;
    r.baseAlpha = baseAlpha;
    r.dashed = dashed;
  }

  function refreshShakeOffset(): void {
    if (shakeTime <= 0 || shakePeak <= 0) {
      shakeX = 0;
      shakeY = 0;
      return;
    }
    const ratio = shakeTime / SHAKE_DURATION_S;
    const amp = Math.min(SHAKE_MAX_PX, shakePeak * ratio * ratio);
    const angle = prng() * Math.PI * 2;
    const mag = amp * (0.55 + prng() * 0.45);
    shakeX = Math.cos(angle) * mag;
    shakeY = Math.sin(angle) * mag;
  }

  function triggerChroma(strength: number): void {
    const clamped = Math.max(0, Math.min(1, strength));
    const current = chromaTime > 0 ? chromaPeak * (chromaTime / CHROMA_DURATION_S) : 0;
    if (clamped >= current) {
      chromaPeak = clamped;
      chromaTime = CHROMA_DURATION_S;
    }
  }

  function ensureBackdropCache(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    const ctxChanged = cache.ctx !== ctx;
    const sizeChanged = cache.w !== w || cache.h !== h;
    if (!ctxChanged && !sizeChanged && cache.patternsReady) return;

    cache.ctx = ctx;
    cache.w = w;
    cache.h = h;

    const cx = w * 0.5;
    const cy = h * 0.5;
    const outerR = Math.hypot(cx, cy);

    const vigGrad = ctx.createRadialGradient(cx, cy, outerR * 0.4, cx, cy, outerR * 1.04);
    vigGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vigGrad.addColorStop(0.74, 'rgba(3, 4, 8, 0.24)');
    vigGrad.addColorStop(1, theme.vignette);
    cache.vigGrad = vigGrad;

    if (ctxChanged || !cache.patternsReady) {
      cache.noisePattern = noiseCanvas ? ctx.createPattern(noiseCanvas, 'repeat') : null;
      cache.scanPattern = scanCanvas ? ctx.createPattern(scanCanvas, 'repeat') : null;
      cache.patternsReady = true;
    }
  }

  return {
    echoSpawnBurst(x: number, y: number, hue: number): void {
      const col = echoColor(hue, 1);
      const softCol = echoColor(hue + 14, 1);

      spawnRing(x, y, 6, 36, 0.42, 1.5, col, 0.85, false);
      spawnRing(x, y, 4, 52, 0.56, 1.0, softCol, 0.5, true);

      const count = 14;
      for (let i = 0; i < count; i++) {
        const baseAngle = (i / count) * Math.PI * 2 + randRange(-0.18, 0.18);
        const speed = randRange(45, 135);
        // 轻微切向旋动，呼应时间回环
        const tx = -Math.sin(baseAngle) * 18;
        const ty = Math.cos(baseAngle) * 18;
        const kind: ParticleKind = i % 3 === 0 ? PARTICLE_DIAMOND : PARTICLE_SPARK;
        spawnParticle(
          kind,
          x + Math.cos(baseAngle) * 3,
          y + Math.sin(baseAngle) * 3,
          Math.cos(baseAngle) * speed + tx,
          Math.sin(baseAngle) * speed + ty,
          5.2,
          randRange(0.28, 0.52),
          kind === PARTICLE_DIAMOND ? randRange(2.0, 3.0) : randRange(1.2, 1.8),
          i % 4 === 0 ? softCol : col,
          randRange(0.7, 0.95),
        );
      }
    },

    commitBurst(x: number, y: number): void {
      spawnRing(x, y, 8, 46, 0.36, 1.6, theme.live, 0.9, false);
      spawnRing(x, y, 5, 24, 0.22, 1.2, theme.liveCore, 0.75, false);

      const count = 18;
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + randRange(-0.14, 0.14);
        const speed = randRange(70, 180);
        const isCore = i % 4 === 0;
        const kind: ParticleKind = isCore ? PARTICLE_DOT : PARTICLE_SPARK;
        spawnParticle(
          kind,
          x,
          y,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
          6.5,
          randRange(0.22, 0.42),
          isCore ? randRange(1.4, 2.2) : randRange(1.1, 1.7),
          isCore ? theme.liveCore : theme.live,
          randRange(0.72, 0.96),
        );
      }
    },

    platePulse(x: number, y: number, on: boolean): void {
      if (on) {
        spawnRing(x, y, 18, 48, 0.38, 1.5, theme.plateOn, 0.88, false);
        const count = 10;
        for (let i = 0; i < count; i++) {
          const angle = (i / count) * Math.PI * 2 + randRange(-0.2, 0.2);
          const speed = randRange(36, 94);
          spawnParticle(
            i % 2 === 0 ? PARTICLE_DOT : PARTICLE_SPARK,
            x + Math.cos(angle) * 16,
            y + Math.sin(angle) * 16,
            Math.cos(angle) * speed,
            Math.sin(angle) * speed,
            5.8,
            randRange(0.24, 0.44),
            randRange(1.3, 2.0),
            theme.plateOn,
            randRange(0.68, 0.92),
          );
        }
      } else {
        // 向内收缩的细虚环表达机关松开
        spawnRing(x, y, 34, 16, 0.28, 1.1, theme.plate, 0.72, true);
        const count = 5;
        for (let i = 0; i < count; i++) {
          const angle = randRange(0, Math.PI * 2);
          const speed = randRange(18, 44);
          spawnParticle(
            PARTICLE_DOT,
            x + Math.cos(angle) * 14,
            y + Math.sin(angle) * 14,
            Math.cos(angle) * speed,
            Math.sin(angle) * speed,
            6.5,
            randRange(0.18, 0.32),
            randRange(1.2, 1.7),
            theme.plate,
            0.65,
          );
        }
      }
    },

    deathBurst(x: number, y: number): void {
      spawnRing(x, y, 6, 68, 0.48, 1.8, theme.danger, 0.95, false);
      spawnRing(x, y, 4, 34, 0.26, 1.3, theme.beamHot, 0.85, false);
      triggerChroma(0.85);

      const count = 32;
      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + randRange(-0.15, 0.15);
        const speed = randRange(85, 275);
        let color = theme.danger;
        let kind: ParticleKind = PARTICLE_SPARK;
        if (i % 5 === 0) {
          color = theme.live;
          kind = PARTICLE_DIAMOND;
        } else if (i % 3 === 0) {
          color = theme.beamHot;
          kind = PARTICLE_DOT;
        }
        spawnParticle(
          kind,
          x,
          y,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
          5.6,
          randRange(0.26, 0.56),
          kind === PARTICLE_DIAMOND ? randRange(2.2, 3.3) : randRange(1.3, 2.1),
          color,
          randRange(0.75, 1.0),
        );
      }
    },

    beamSpark(x: number, y: number): void {
      beamSparkCounter += 1;
      // 持续遮断激光时会高频触发，用时间节流细环并控制粒子数量
      if (simTime - lastBeamRingTime >= 0.085) {
        lastBeamRingTime = simTime;
        spawnRing(x, y, 3, 16, 0.18, 1.0, theme.beam, 0.65, false);
      }

      const count = beamSparkCounter % 2 === 0 ? 3 : 4;
      for (let i = 0; i < count; i++) {
        const angle = randRange(0, Math.PI * 2);
        const speed = randRange(55, 155);
        const hot = i === 0;
        spawnParticle(
          hot ? PARTICLE_DOT : PARTICLE_SPARK,
          x,
          y,
          Math.cos(angle) * speed,
          Math.sin(angle) * speed,
          8.0,
          randRange(0.11, 0.22),
          hot ? randRange(1.2, 1.8) : randRange(1.0, 1.5),
          hot ? theme.beamHot : theme.beam,
          randRange(0.72, 0.95),
        );
      }
    },

    shake(strength: number): void {
      if (!Number.isFinite(strength) || strength <= 0) return;
      const clamped = Math.min(SHAKE_MAX_PX, strength);
      const currentAmp =
        shakeTime > 0 ? shakePeak * (shakeTime / SHAKE_DURATION_S) ** 2 : 0;
      if (clamped >= currentAmp) {
        shakePeak = clamped;
        shakeTime = SHAKE_DURATION_S;
      }
      if (clamped >= 4) {
        triggerChroma(Math.min(0.65, clamped / SHAKE_MAX_PX));
      }
      refreshShakeOffset();
    },

    hitstop(ms: number): void {
      if (!Number.isFinite(ms) || ms <= 0) return;
      const clamped = Math.min(HITSTOP_MAX_MS, ms);
      if (clamped > hitstopRemainingMs) {
        hitstopRemainingMs = clamped;
      }
    },

    consumeHitstop(ms: number): number {
      if (!Number.isFinite(ms) || ms <= 0 || hitstopRemainingMs <= 0) {
        return 0;
      }
      const skipped = Math.min(ms, hitstopRemainingMs);
      hitstopRemainingMs -= skipped;
      if (hitstopRemainingMs < 0.001) {
        hitstopRemainingMs = 0;
      }
      return skipped;
    },

    flash(strength: number): void {
      if (!Number.isFinite(strength) || strength <= 0) return;
      const clamped = Math.min(1, strength);
      const current = flashTime > 0 ? flashPeak * (flashTime / FLASH_DURATION_S) : 0;
      if (clamped >= current) {
        flashPeak = clamped;
        flashTime = FLASH_DURATION_S;
      }
    },

    update(dt: number): void {
      if (!Number.isFinite(dt) || dt <= 0) return;
      const step = Math.min(dt, MAX_DT_S);
      simTime += step;

      // 推进粒子
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const p = particles[i];
        if (!p.alive) continue;
        p.age += step;
        if (p.age >= p.life) {
          p.alive = false;
          continue;
        }
        const damp = Math.exp(-p.drag * step);
        p.vx *= damp;
        p.vy *= damp;
        p.x += p.vx * step;
        p.y += p.vy * step;
      }

      // 推进扩散细环
      for (let i = 0; i < MAX_RINGS; i++) {
        const r = rings[i];
        if (!r.alive) continue;
        r.age += step;
        if (r.age >= r.life) {
          r.alive = false;
        }
      }

      // 屏幕震动衰减
      if (shakeTime > 0) {
        shakeTime = Math.max(0, shakeTime - step);
        if (shakeTime === 0) {
          shakePeak = 0;
        }
        refreshShakeOffset();
      } else {
        shakeX = 0;
        shakeY = 0;
      }

      // 切关/重开闪白衰减
      if (flashTime > 0) {
        flashTime = Math.max(0, flashTime - step);
        if (flashTime === 0) {
          flashPeak = 0;
        }
      }

      // 边缘色差衰减
      if (chromaTime > 0) {
        chromaTime = Math.max(0, chromaTime - step);
        if (chromaTime === 0) {
          chromaPeak = 0;
        }
      }
    },

    drawBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, tMs: number): void {
      if (w <= 0 || h <= 0) return;
      const safeT = Number.isFinite(tMs) ? tMs : 0;
      ctx.save();
      ensureBackdropCache(ctx, w, h);

      // 1. 固定 seed 伪随机轻微噪点（预生成小图平铺，零每帧大图分配）
      if (cache.noisePattern) {
        ctx.fillStyle = cache.noisePattern;
        ctx.fillRect(0, 0, w, h);
      }

      // 2. 极淡扫描线 + 极慢低存在感扫描带
      if (cache.scanPattern) {
        ctx.fillStyle = cache.scanPattern;
        ctx.fillRect(0, 0, w, h);
      }
      const span = h + 120;
      const rawSweep = (safeT * 0.032) % span;
      const sweepY = ((rawSweep + span) % span) - 60;
      ctx.fillStyle = theme.scanline;
      ctx.fillRect(0, sweepY, w, 2);

      // 3. 克制暗角（半透明叠加，不擦除渲染器底色/网格）
      if (cache.vigGrad) {
        ctx.fillStyle = cache.vigGrad;
        ctx.fillRect(0, 0, w, h);
      }

      ctx.restore();
    },

    drawOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, tMs: number): void {
      if (w <= 0 || h <= 0) return;
      const safeT = Number.isFinite(tMs) ? tMs : 0;
      ctx.save();

      // 1. 扩散细环（双层描边模拟微辉光，禁用 shadowBlur）
      ctx.lineCap = 'round';
      for (let i = 0; i < MAX_RINGS; i++) {
        const r = rings[i];
        if (!r.alive) continue;

        const progress = r.age / r.life;
        const eased = 1 - (1 - progress) * (1 - progress) * (1 - progress);
        const radius = r.rStart + (r.rEnd - r.rStart) * eased;
        if (radius <= 0.5) continue;

        const alpha = r.baseAlpha * (1 - progress) * (1 - progress * 0.35);
        if (alpha <= 0.005) continue;

        const width = Math.max(0.6, r.lineWidth * (1 - progress * 0.45));
        if (r.dashed) {
          ctx.setLineDash([5, 5]);
        } else {
          ctx.setLineDash([]);
        }

        ctx.strokeStyle = r.color;

        // 外层柔辉光
        ctx.globalAlpha = alpha * 0.18;
        ctx.lineWidth = width * 3.2;
        ctx.beginPath();
        ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
        ctx.stroke();

        // 内层极细核心线
        ctx.globalAlpha = alpha;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // 2. 粒子（同样双层描边/双层圆模拟微辉光）
      for (let i = 0; i < MAX_PARTICLES; i++) {
        const p = particles[i];
        if (!p.alive) continue;

        const progress = p.age / p.life;
        const fade = 1 - progress;
        const alpha = p.baseAlpha * fade * fade;
        if (alpha <= 0.005) continue;

        if (p.kind === PARTICLE_SPARK) {
          const speed = Math.hypot(p.vx, p.vy);
          const nx = speed > 0.01 ? p.vx / speed : 1;
          const ny = speed > 0.01 ? p.vy / speed : 0;
          const tailLen = Math.max(2.5, Math.min(13, speed * 0.055 + 2.2));
          const x2 = p.x - nx * tailLen;
          const y2 = p.y - ny * tailLen;

          ctx.strokeStyle = p.color;

          ctx.globalAlpha = alpha * 0.2;
          ctx.lineWidth = p.size * 2.4;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(x2, y2);
          ctx.stroke();

          ctx.globalAlpha = alpha;
          ctx.lineWidth = Math.max(0.8, p.size * 0.78);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(x2, y2);
          ctx.stroke();
        } else if (p.kind === PARTICLE_DIAMOND) {
          const s = p.size * (0.65 + fade * 0.5);
          ctx.strokeStyle = p.color;
          ctx.fillStyle = p.color;

          ctx.globalAlpha = alpha * 0.22;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - s * 1.8);
          ctx.lineTo(p.x + s * 1.8, p.y);
          ctx.lineTo(p.x, p.y + s * 1.8);
          ctx.lineTo(p.x - s * 1.8, p.y);
          ctx.closePath();
          ctx.fill();

          ctx.globalAlpha = alpha;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y - s);
          ctx.lineTo(p.x + s, p.y);
          ctx.lineTo(p.x, p.y + s);
          ctx.lineTo(p.x - s, p.y);
          ctx.closePath();
          ctx.stroke();
        } else {
          const r = p.size * (0.55 + fade * 0.55);
          ctx.fillStyle = p.color;

          ctx.globalAlpha = alpha * 0.2;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r * 2.4, 0, Math.PI * 2);
          ctx.fill();

          ctx.globalAlpha = alpha;
          ctx.beginPath();
          ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 3. 边缘色差（极轻静息边界 + 受击/强震动时瞬时双色错位）
      const chromaRatio = chromaTime > 0 ? chromaTime / CHROMA_DURATION_S : 0;
      const chromaIntensity = chromaPeak * chromaRatio * chromaRatio;
      const idleBreath = 0.035 + 0.015 * Math.sin(safeT * 0.0022);
      const edgeAlpha = Math.min(0.42, idleBreath + chromaIntensity * 0.34);
      const shift = 1.2 + chromaIntensity * 4.5;

      ctx.lineWidth = 1 + chromaIntensity * 1.1;
      ctx.globalAlpha = edgeAlpha;

      ctx.strokeStyle = theme.live;
      ctx.strokeRect(2.5 - shift * 0.5, 2.5, Math.max(0, w - 5), Math.max(0, h - 5));

      ctx.strokeStyle = chromaIntensity > 0.12 ? theme.danger : theme.echoSoft;
      ctx.strokeRect(2.5 + shift * 0.5, 2.5, Math.max(0, w - 5), Math.max(0, h - 5));

      // 4. 短促闪白（切关/重开，<=140ms，克制不刺眼；外扩防震动偏移露边）
      if (flashTime > 0 && flashPeak > 0) {
        const fRatio = flashTime / FLASH_DURATION_S;
        const fAlpha = flashPeak * fRatio * fRatio * FLASH_MAX_ALPHA;
        if (fAlpha > 0.003) {
          ctx.globalAlpha = fAlpha;
          ctx.fillStyle = '#e8f1ff';
          ctx.fillRect(-24, -24, w + 48, h + 48);
        }
      }

      ctx.restore();
    },

    shakeOffset(): { x: number; y: number } {
      return { x: shakeX, y: shakeY };
    },

    reset(): void {
      for (let i = 0; i < MAX_PARTICLES; i++) {
        particles[i].alive = false;
      }
      for (let i = 0; i < MAX_RINGS; i++) {
        rings[i].alive = false;
      }
      particleSeq = 0;
      ringSeq = 0;
      prng = makePrng(FX_PRNG_SEED);

      shakePeak = 0;
      shakeTime = 0;
      shakeX = 0;
      shakeY = 0;

      hitstopRemainingMs = 0;

      flashPeak = 0;
      flashTime = 0;

      chromaPeak = 0;
      chromaTime = 0;

      beamSparkCounter = 0;
      simTime = 0;
      lastBeamRingTime = -1;
    },
  };
}
