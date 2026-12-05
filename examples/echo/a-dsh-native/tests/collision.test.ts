/**
 * ECHO — collision / geometry tests.
 *
 * Pure helpers only; no simulation state, no rendering, no DOM.
 */

import { describe, expect, it } from 'vitest';
import { PLAYER_RADIUS, TICK_DT } from '../src/game/constants';
import {
  circleRectOverlap,
  moveAndCollide,
  pointInRect,
  rectsOverlap,
} from '../src/game/sim/collision';
import type { Rect, Vec2 } from '../src/game/types';

describe('rect overlap / point containment', () => {
  it('rectsOverlap treats edge-to-edge contact as non-overlap', () => {
    const base: Rect = { x: 10, y: 10, w: 20, h: 20 };
    expect(rectsOverlap(base, { x: 10, y: 10, w: 20, h: 20 })).toBe(true);
    expect(rectsOverlap(base, { x: 29, y: 10, w: 20, h: 20 })).toBe(true);
    expect(rectsOverlap(base, { x: 30, y: 10, w: 20, h: 20 })).toBe(false); // right edge touch
    expect(rectsOverlap(base, { x: 10, y: 30, w: 20, h: 20 })).toBe(false); // bottom edge touch
    expect(rectsOverlap(base, { x: 5, y: 5, w: 5, h: 5 })).toBe(false); // corner touch
    expect(rectsOverlap(base, { x: 5, y: 5, w: 20, h: 20 })).toBe(true);
    expect(rectsOverlap(base, { x: -20, y: 10, w: 20, h: 20 })).toBe(false); // left edge touch
  });

  it('pointInRect includes the right/bottom boundary and excludes just outside', () => {
    const r: Rect = { x: 10, y: 20, w: 30, h: 40 };
    expect(pointInRect({ x: 10, y: 20 }, r)).toBe(true);
    expect(pointInRect({ x: 25, y: 40 }, r)).toBe(true);
    expect(pointInRect({ x: 40, y: 60 }, r)).toBe(true);
    expect(pointInRect({ x: 40.001, y: 20 }, r)).toBe(false);
    expect(pointInRect({ x: 9.999, y: 30 }, r)).toBe(false);
    expect(pointInRect({ x: 20, y: 59.999 }, r)).toBe(true);
    expect(pointInRect({ x: 20, y: 60.001 }, r)).toBe(false);
  });
});

describe('circle vs rect overlap', () => {
  it('matches the closest-point distance with inclusive radius contact', () => {
    const r: Rect = { x: 10, y: 10, w: 10, h: 10 };
    expect(circleRectOverlap(15, 15, 0, r)).toBe(true); // centre inside
    expect(circleRectOverlap(0, 15, 10, r)).toBe(true); // exactly touching the left edge
    expect(circleRectOverlap(-0.001, 15, 10, r)).toBe(false);
    expect(circleRectOverlap(5, 5, 7, r)).toBe(false); // corner distance sqrt(50) > 7
    expect(circleRectOverlap(5, 5, Math.sqrt(50), r)).toBe(true); // exactly the corner distance
    expect(circleRectOverlap(5, 5, 6.99, r)).toBe(false);
  });
});

describe('moveAndCollide', () => {
  it('moves freely when there are no solids', () => {
    const pos: Vec2 = { x: 10, y: 20 };
    moveAndCollide(pos, { x: 120, y: -60 }, 5, [], 0.5);
    expect(pos).toEqual({ x: 70, y: -10 });
  });

  it('slides along a wall instead of sticking or tunnelling', () => {
    const wall: Rect = { x: 100, y: 0, w: 20, h: 200 };
    const pos: Vec2 = { x: 85, y: 50 };
    const vel = { x: 100, y: 50 };

    moveAndCollide(pos, vel, 10, [wall], 0.1);
    expect(pos).toEqual({ x: 90, y: 55 }); // clamped to wall - radius, y advanced
    const firstY = pos.y;

    moveAndCollide(pos, vel, 10, [wall], 0.1);
    expect(pos.x).toBe(90); // still pressed against the wall
    expect(pos.y).toBeGreaterThan(firstY); // but not stuck: keeps sliding
    expect(pos.y).toBe(60);
  });

  it('a closed door rect is solid, an open door is passable', () => {
    const door: Rect = { x: 100, y: 0, w: 20, h: 100 };
    const velocity = { x: 540, y: 0 }; // one dash tick worth of movement per call

    const blocked: Vec2 = { x: 60, y: 50 };
    for (let i = 0; i < 20; i += 1) moveAndCollide(blocked, velocity, PLAYER_RADIUS, [door], TICK_DT);
    expect(blocked.x).toBe(door.x - PLAYER_RADIUS);
    expect(blocked.x).toBeLessThan(door.x);

    const passable: Vec2 = { x: 60, y: 50 };
    for (let i = 0; i < 20; i += 1) moveAndCollide(passable, velocity, PLAYER_RADIUS, [], TICK_DT);
    expect(passable.x).toBeGreaterThan(door.x + door.w + PLAYER_RADIUS);
  });
});
