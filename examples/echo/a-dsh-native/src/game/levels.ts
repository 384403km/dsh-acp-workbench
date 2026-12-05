/**
 * ECHO — hand-designed level data.
 *
 * All levels live in a 960x600 logical arena (20px outer walls).
 * Loop budget and loop length are part of the design: each loop is a real cost.
 */

import { ARENA_H, ARENA_W } from './constants';
import type { LevelDef, Rect } from './types';

const WALL = 20;

function outerWalls(): Rect[] {
  return [
    { x: 0, y: 0, w: ARENA_W, h: WALL },
    { x: 0, y: ARENA_H - WALL, w: ARENA_W, h: WALL },
    { x: 0, y: 0, w: WALL, h: ARENA_H },
    { x: ARENA_W - WALL, y: 0, w: WALL, h: ARENA_H },
  ];
}

export const LEVELS: LevelDef[] = [
  // -------------------------------------------------------------------------
  // 1. FIRST ECHO — learn the loop: the previous run holds the gate plate.
  // -------------------------------------------------------------------------
  {
    index: 0,
    name: 'FIRST ECHO',
    tagline: '初次回声',
    hint: '你的过去会重演。让它替你踩住机关。',
    spawn: { x: 140, y: 480 },
    spawnFacing: { x: 1, y: 0 },
    walls: [
      ...outerWalls(),
      { x: 760, y: WALL, w: 20, h: 280 },
      { x: 760, y: 380, w: 20, h: 200 },
    ],
    shards: [{ x: 560, y: 470 }],
    plates: [{ id: 'A', rect: { x: 300, y: 140, w: 56, h: 56 } }],
    doors: [{ id: 'gate', rect: { x: 760, y: 300, w: 20, h: 80 }, plateIds: ['A'], mode: 'all' }],
    sentinels: [],
    exit: { x: 850, y: 280, w: 90, h: 80 },
    phases: 2,
    phaseSeconds: 6,
  },

  // -------------------------------------------------------------------------
  // 2. DECOY — sentinels chase the closest body. A desync is also a lure.
  // -------------------------------------------------------------------------
  {
    index: 1,
    name: 'DECOY',
    tagline: '诱饵',
    hint: '被抓住的瞬间也会被录下来——回声是最好的诱饵。',
    spawn: { x: 140, y: 300 },
    spawnFacing: { x: 1, y: 0 },
    walls: [...outerWalls(), { x: 420, y: 250, w: 36, h: 100 }],
    shards: [
      { x: 620, y: 110 },
      { x: 620, y: 490 },
    ],
    plates: [],
    doors: [],
    sentinels: [{ id: 'S1', start: { x: 520, y: 300 }, speed: 112, radius: 15 }],
    exit: { x: 830, y: 260, w: 90, h: 80 },
    phases: 3,
    phaseSeconds: 6,
  },

  // -------------------------------------------------------------------------
  // 3. CHORUS — both plates held at once; the gate only answers to a chorus.
  // -------------------------------------------------------------------------
  {
    index: 2,
    name: 'CHORUS',
    tagline: '合唱',
    hint: '两个回声同时压住两处机关，门才会开。',
    spawn: { x: 140, y: 300 },
    spawnFacing: { x: 1, y: 0 },
    walls: [
      ...outerWalls(),
      { x: 740, y: WALL, w: 20, h: 250 },
      { x: 740, y: 330, w: 20, h: 250 },
    ],
    shards: [
      { x: 500, y: 140 },
      { x: 500, y: 460 },
    ],
    plates: [
      { id: 'A', rect: { x: 220, y: 110, w: 56, h: 56 } },
      { id: 'B', rect: { x: 220, y: 430, w: 56, h: 56 } },
    ],
    doors: [{ id: 'gate', rect: { x: 740, y: 270, w: 20, h: 60 }, plateIds: ['A', 'B'], mode: 'all' }],
    sentinels: [],
    exit: { x: 830, y: 260, w: 90, h: 80 },
    phases: 3,
    phaseSeconds: 6,
  },

  // -------------------------------------------------------------------------
  // 4. LAST LIGHT — two plates, two sentinels, one last loop.
  // -------------------------------------------------------------------------
  {
    index: 3,
    name: 'LAST LIGHT',
    tagline: '最后的光',
    hint: '四个循环。一次机会。把过去全部用上。',
    spawn: { x: 140, y: 300 },
    spawnFacing: { x: 1, y: 0 },
    walls: [
      ...outerWalls(),
      { x: 770, y: WALL, w: 20, h: 250 },
      { x: 770, y: 330, w: 20, h: 250 },
    ],
    shards: [
      { x: 300, y: 180 },
      { x: 300, y: 420 },
    ],
    plates: [
      { id: 'A', rect: { x: 200, y: 110, w: 56, h: 56 } },
      { id: 'B', rect: { x: 200, y: 430, w: 56, h: 56 } },
    ],
    doors: [{ id: 'gate', rect: { x: 770, y: 270, w: 20, h: 60 }, plateIds: ['A', 'B'], mode: 'all' }],
    sentinels: [
      { id: 'S1', start: { x: 560, y: 180 }, speed: 100, radius: 15 },
      { id: 'S2', start: { x: 560, y: 420 }, speed: 100, radius: 15 },
    ],
    exit: { x: 860, y: 260, w: 80, h: 80 },
    phases: 4,
    phaseSeconds: 6.5,
  },
];

export function getLevel(index: number): LevelDef {
  const level = LEVELS[index];
  if (!level) throw new Error(`unknown level ${index}`);
  return level;
}
