/**
 * ECHO — renderer particle pool.
 *
 * Fixed-size pool (no per-frame allocation, no GC churn), drawn additively.
 * Four kinds are enough for the whole game: pixel sparks, velocity streaks,
 * expanding sonar rings and slow ambient dust.
 */

import { TUNING } from './theme';

const K_SPARK = 0;
const K_STREAK = 1;
const K_RING = 2;
const K_DUST = 3;

const TAU = Math.PI * 2;

interface Particle {
  active: boolean;
  kind: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** seconds left */
  life: number;
  /** seconds at spawn */
  max: number;
  /** spark size / streak width / ring start radius */
  size: number;
  /** ring end radius */
  size2: number;
  /** ring stroke width */
  width: number;
  /** base alpha */
  alpha: number;
  /** exponential velocity damping, 1/s */
  drag: number;
  color: string;
}

export class ParticleSystem {
  private readonly pool: Particle[];
  private slot = 0;
  private rng = 0x9e3779b9;

  constructor(capacity: number = TUNING.particleCap) {
    const n = Math.max(1, Math.floor(capacity));
    this.pool = new Array<Particle>(n);
    for (let i = 0; i < n; i++) {
      this.pool[i] = {
        active: false,
        kind: K_SPARK,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        life: 0,
        max: 1,
        size: 1,
        size2: 1,
        width: 1,
        alpha: 1,
        drag: 0,
        color: '#FFFFFF',
      };
    }
  }

  /** deterministic jitter (keeps the look stable frame to frame) */
  private rand(): number {
    let s = this.rng;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.rng = s | 0;
    return ((s >>> 0) % 1000000) / 1000000;
  }

  private take(): Particle {
    const pool = this.pool;
    const n = pool.length;
    for (let k = 0; k < n; k++) {
      const idx = (this.slot + k) % n;
      const p = pool[idx];
      if (!p.active) {
        this.slot = (idx + 1) % n;
        return p;
      }
    }
    // pool exhausted: recycle the next slot (oldest-ish) instead of dropping fx
    const p = pool[this.slot];
    this.slot = (this.slot + 1) % n;
    return p;
  }

  private prepare(kind: number, x: number, y: number, color: string): Particle {
    const p = this.take();
    p.active = true;
    p.kind = kind;
    p.x = x;
    p.y = y;
    p.vx = 0;
    p.vy = 0;
    p.life = 1;
    p.max = 1;
    p.size = 1;
    p.size2 = 1;
    p.width = 1;
    p.alpha = 1;
    p.drag = 0;
    p.color = color;
    return p;
  }

  /** radial spark burst */
  burst(
    x: number,
    y: number,
    count: number,
    color: string,
    speedMin: number,
    speedMax: number,
    lifeMin: number,
    lifeMax: number,
    sizeMin: number,
    sizeMax: number,
    drag = 2.2,
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.prepare(K_SPARK, x, y, color);
      const ang = this.rand() * TAU;
      const speed = speedMin + (speedMax - speedMin) * this.rand();
      p.vx = Math.cos(ang) * speed;
      p.vy = Math.sin(ang) * speed;
      p.life = lifeMin + (lifeMax - lifeMin) * this.rand();
      p.max = p.life;
      p.size = sizeMin + (sizeMax - sizeMin) * this.rand();
      p.alpha = 0.85;
      p.drag = drag;
    }
  }

  /** expanding sonar ring (also used for rewind / desync / clear) */
  ring(
    x: number,
    y: number,
    fromR: number,
    toR: number,
    life: number,
    width: number,
    color: string,
    alpha: number,
  ): void {
    const p = this.prepare(K_RING, x, y, color);
    p.size = fromR;
    p.size2 = toR;
    p.life = life;
    p.max = life;
    p.width = width;
    p.alpha = alpha;
  }

  /** dash streaks: sparks thrown backwards along the dash direction */
  streak(
    x: number,
    y: number,
    dirX: number,
    dirY: number,
    count: number,
    color: string,
    speed: number,
    life: number,
  ): void {
    const base = Math.atan2(dirY, dirX);
    for (let i = 0; i < count; i++) {
      const p = this.prepare(K_STREAK, x, y, color);
      const ang = base + (this.rand() - 0.5) * 0.55;
      const sp = speed * (0.45 + 0.65 * this.rand());
      p.vx = Math.cos(ang) * sp;
      p.vy = Math.sin(ang) * sp;
      p.life = life * (0.6 + 0.6 * this.rand());
      p.max = p.life;
      p.size = 1 + this.rand() * 1.4;
      p.alpha = 0.8;
      p.drag = 3.4;
    }
  }

  /** slow floating dust motes (title ambience) */
  dust(x: number, y: number, count: number, color: string): void {
    for (let i = 0; i < count; i++) {
      const p = this.prepare(K_DUST, x, y, color);
      p.vx = (this.rand() - 0.5) * 9;
      p.vy = -4 - this.rand() * 12;
      p.life = 2.2 + this.rand() * 2.4;
      p.max = p.life;
      p.size = 0.9 + this.rand() * 1.3;
      p.alpha = 0.3;
      p.drag = 0.35;
    }
  }

  update(dt: number): void {
    if (dt <= 0) return;
    const pool = this.pool;
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      if (p.kind === K_RING) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.drag > 0) {
        const damp = Math.exp(-p.drag * dt);
        p.vx *= damp;
        p.vy *= damp;
      }
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    const pool = this.pool;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let i = 0; i < pool.length; i++) {
      const p = pool[i];
      if (!p.active) continue;
      const fade = p.life / p.max;
      const a = p.alpha * fade;
      if (a <= 0.004) continue;
      ctx.globalAlpha = a;
      if (p.kind === K_SPARK) {
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      } else if (p.kind === K_STREAK) {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x - p.vx * 0.06, p.y - p.vy * 0.06);
        ctx.stroke();
      } else if (p.kind === K_RING) {
        const grow = 1 - fade;
        const r = p.size + (p.size2 - p.size) * (1 - (1 - grow) * (1 - grow));
        if (r <= 0.5) continue;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.width * (0.35 + 0.65 * fade);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.stroke();
      } else {
        ctx.fillStyle = p.color;
        ctx.fillRect(p.x - p.size * 0.5, p.y - p.size * 0.5, p.size, p.size);
      }
    }
    ctx.restore();
  }

  clear(): void {
    for (let i = 0; i < this.pool.length; i++) this.pool[i].active = false;
  }

  dispose(): void {
    this.clear();
  }
}
