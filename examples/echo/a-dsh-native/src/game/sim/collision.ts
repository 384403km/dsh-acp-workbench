/**
 * Axis-separated circle-vs-rect collision helpers.
 * The simulation is deterministic and allocation-light: everything here is pure.
 */

import type { Rect, Vec2 } from '../types';

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function pointInRect(p: Vec2, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

export function circleRectOverlap(cx: number, cy: number, radius: number, r: Rect): boolean {
  const nx = Math.max(r.x, Math.min(cx, r.x + r.w));
  const ny = Math.max(r.y, Math.min(cy, r.y + r.h));
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy <= radius * radius;
}

export function distanceSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

/** body treated as an axis-aligned box of half-size `radius` */
function box(x: number, y: number, radius: number): Rect {
  return { x: x - radius, y: y - radius, w: radius * 2, h: radius * 2 };
}

function pushOutX(pos: Vec2, radius: number, solid: Rect): void {
  if (!rectsOverlap(box(pos.x, pos.y, radius), solid)) return;
  if (pos.x < solid.x + solid.w * 0.5) {
    pos.x = solid.x - radius;
  } else {
    pos.x = solid.x + solid.w + radius;
  }
}

function pushOutY(pos: Vec2, radius: number, solid: Rect): void {
  if (!rectsOverlap(box(pos.x, pos.y, radius), solid)) return;
  if (pos.y < solid.y + solid.h * 0.5) {
    pos.y = solid.y - radius;
  } else {
    pos.y = solid.y + solid.h + radius;
  }
}

/**
 * Move a body by velocity * dt, resolving against solids on each axis so it
 * slides along walls instead of sticking.
 */
export function moveAndCollide(
  pos: Vec2,
  vel: Vec2,
  radius: number,
  solids: readonly Rect[],
  dt: number,
): void {
  pos.x += vel.x * dt;
  for (let i = 0; i < solids.length; i += 1) {
    const solid = solids[i];
    if (solid) pushOutX(pos, radius, solid);
  }
  pos.y += vel.y * dt;
  for (let i = 0; i < solids.length; i += 1) {
    const solid = solids[i];
    if (solid) pushOutY(pos, radius, solid);
  }
}
