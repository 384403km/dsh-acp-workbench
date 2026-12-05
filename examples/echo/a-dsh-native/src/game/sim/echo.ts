/**
 * Echo replay helpers.
 *
 * An echo is nothing but the exact per-tick position trace of a previous loop.
 * Replay is sampled by tick: echo position at tick t == recorded position at t.
 * If the previous loop ended early (a desync), the echo holds the last recorded
 * position for the rest of the loop — "the moment you were caught keeps
 * happening".
 */

import type { Vec2 } from '../types';

export function echoPosAt(path: readonly Vec2[], tick: number): Vec2 {
  if (path.length === 0) return { x: 0, y: 0 };
  const index = tick < path.length ? tick : path.length - 1;
  const p = path[index];
  if (p) return p;
  return path[path.length - 1] ?? { x: 0, y: 0 };
}

/** Interpolated sample used only for rendering / debug convenience. */
export function echoPosAtFraction(path: readonly Vec2[], tickFrac: number): Vec2 {
  if (path.length === 0) return { x: 0, y: 0 };
  const clamped = tickFrac < 0 ? 0 : tickFrac;
  const a = Math.floor(clamped);
  const frac = clamped - a;
  const p0 = echoPosAt(path, a);
  const p1 = echoPosAt(path, a + 1);
  return { x: p0.x + (p1.x - p0.x) * frac, y: p0.y + (p1.y - p0.y) * frac };
}
