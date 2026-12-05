/**
 * ECHO — core-rule tests for the deterministic simulation.
 *
 * These tests only touch the pure simulation core: no renderer, no DOM, no
 * audio, no engine. Every scenario is driven tick by tick with plain
 * InputSnapshot values, exactly like the real game does.
 */

import { describe, expect, it } from 'vitest';
import {
  MAX_FRAME_DELTA,
  MAX_STEPS_PER_FRAME,
  PLAYER_RADIUS,
  SHARD_RADIUS,
  TICK_DT,
} from '../src/game/constants';
import { advance } from '../src/game/fixedStep';
import { LEVELS } from '../src/game/levels';
import { circleRectOverlap, pointInRect, rectsOverlap } from '../src/game/sim/collision';
import { echoPosAt } from '../src/game/sim/echo';
import { createWorld, stepWorld } from '../src/game/sim/world';
import type { WorldState } from '../src/game/sim/world';
import type { InputSnapshot, LevelDef, Vec2 } from '../src/game/types';

const IDLE: InputSnapshot = { x: 0, y: 0, dash: false };

/** Synthetic level used to isolate rules without relying on hand-designed data. */
function makeLevel(overrides: Partial<LevelDef> = {}): LevelDef {
  return {
    index: 0,
    name: 'TEST LEVEL',
    tagline: '测试',
    hint: '测试',
    spawn: { x: 100, y: 300 },
    spawnFacing: { x: 1, y: 0 },
    walls: [],
    shards: [],
    plates: [],
    doors: [],
    sentinels: [],
    exit: { x: 900, y: 560, w: 40, h: 40 },
    phases: 3,
    phaseSeconds: 1,
    ...overrides,
  };
}

function stepN(world: WorldState, count: number, input: InputSnapshot = IDLE): void {
  for (let i = 0; i < count; i += 1) stepWorld(world, input);
}

/** Steer toward `target` until `done()` or the tick cap; returns ticks spent. */
function driveUntil(world: WorldState, target: Vec2, done: () => boolean, maxTicks: number): number {
  let ticks = 0;
  while (world.kind === 'play' && ticks < maxTicks && !done()) {
    const dx = target.x - world.player.pos.x;
    const dy = target.y - world.player.pos.y;
    const len = Math.hypot(dx, dy) || 1;
    stepWorld(world, { x: dx / len, y: dy / len, dash: false });
    ticks += 1;
  }
  return ticks;
}

function idleUntilTick(world: WorldState, targetTick: number): void {
  const phase = world.phase;
  while (world.kind === 'play' && world.phase === phase && world.tick < targetTick) {
    stepWorld(world, IDLE);
  }
}

// ---------------------------------------------------------------------------
// 1. Echo replay is exact, tick for tick.
// ---------------------------------------------------------------------------

describe('echo replay', () => {
  it('replays every recorded player position exactly, one tick at a time, with no lag', () => {
    const level = makeLevel({
      spawn: { x: 100, y: 300 },
      phases: 3,
      phaseSeconds: 1.5, // 90 ticks per loop
      exit: { x: 900, y: 560, w: 40, h: 40 },
    });
    const world = createWorld(level);
    expect(world.ticksPerPhase).toBe(90);

    const inputAt = (tick: number): InputSnapshot => {
      if (tick < 30) return { x: 1, y: 0, dash: false };
      if (tick < 60) return { x: 0, y: -1, dash: false };
      return { x: -1, y: 0, dash: false };
    };

    const rounds: Vec2[][] = [];
    for (let phase = 0; phase < level.phases; phase += 1) {
      const round: Vec2[] = [];
      rounds.push(round);

      for (let t = 0; t < world.ticksPerPhase; t += 1) {
        // State invariant before each tick of this loop.
        expect(world.phase).toBe(phase);
        expect(world.tick).toBe(t);
        expect(world.echoes).toHaveLength(phase);

        // Every previous loop, at the same tick, is exactly its recording.
        for (let e = 0; e < phase; e += 1) {
          expect(echoPosAt(world.echoes[e]!, t), `echo ${e} tick ${t} loop ${phase}`).toEqual(
            rounds[e]![t],
          );
        }

        const before = world.phase;
        stepWorld(world, inputAt(t));
        const ended = world.phase !== before || world.kind !== 'play';
        // On the tick that rewinds/fails the player is reset (or frozen), so the
        // position actually recorded for tick t is read back from the new echo.
        const recorded: Vec2 | undefined = ended
          ? world.echoes[before]?.[t]
          : world.player.pos;
        expect(recorded).toBeDefined();
        round.push({ x: recorded!.x, y: recorded!.y });
      }

      if (phase < level.phases - 1) {
        expect(world.phase).toBe(phase + 1);
        expect(world.tick).toBe(0);
        expect(world.kind).toBe('play');
      }
    }

    // The run ends on the last loop's timeout, with all three traces archived.
    expect(world.kind).toBe('failed');
    expect(world.failReason).toBe('timeout');
    expect(world.echoes).toHaveLength(level.phases);
    for (const path of world.echoes) expect(path).toHaveLength(90);

    const first = rounds[0]!;
    expect(new Set(first.map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`)).size).toBeGreaterThan(60);
    // Direct spot checks: recording index == replay index, not one tick behind.
    expect(echoPosAt(world.echoes[0]!, 5)).toEqual(first[5]);
    expect(echoPosAt(world.echoes[0]!, 5)).not.toEqual(first[4]);
    expect(echoPosAt(world.echoes[0]!, 500)).toEqual(first[89]); // held past the trace end
  });

  it('samples echoPosAt by array index and holds the last position past the end', () => {
    const path: Vec2[] = [
      { x: 0, y: 0 },
      { x: 10, y: 20 },
      { x: 30, y: 40 },
    ];
    expect(echoPosAt(path, 0)).toEqual(path[0]);
    expect(echoPosAt(path, 1)).toEqual(path[1]);
    expect(echoPosAt(path, 2)).toEqual(path[2]);
    expect(echoPosAt(path, 3)).toEqual(path[2]);
    expect(echoPosAt(path, 10_000)).toEqual(path[2]);
    expect(echoPosAt([], 7)).toEqual({ x: 0, y: 0 });
  });
});

// ---------------------------------------------------------------------------
// 2. Loop state machine: rewind, desync, timeout failure.
// ---------------------------------------------------------------------------

describe('loop state machine', () => {
  it('rewinds on ticksPerPhase: phase+1, tick 0, player at spawn, echo added, plates/doors recomputed', () => {
    const level = makeLevel({
      spawn: { x: 100, y: 300 },
      // The first dash tick records x=109, inside this plate; the player itself
      // stands at x=100 (outside the plate) after the rewind.
      plates: [{ id: 'A', rect: { x: 108, y: 280, w: 40, h: 40 } }],
      doors: [{ id: 'gate', rect: { x: 200, y: 280, w: 20, h: 40 }, plateIds: ['A'], mode: 'all' }],
      phases: 3,
      phaseSeconds: 0.5, // 30 ticks
    });
    const world = createWorld(level);
    expect(world.ticksPerPhase).toBe(30);
    expect(world.plates[0]!.pressed).toBe(false);
    expect(world.doors[0]!.open).toBe(false);

    // Loop 0: dash right once, then keep running right into the (closed) door.
    let lastEvents = stepWorld(world, { x: 1, y: 0, dash: true });
    for (let i = 1; i < world.ticksPerPhase; i += 1) {
      lastEvents = stepWorld(world, { x: 1, y: 0, dash: false });
    }

    expect(lastEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: 'phaseEnd', cause: 'timeout' }),
        expect.objectContaining({ type: 'phaseStart', phase: 1 }),
        expect.objectContaining({ type: 'echoSpawn', phase: 1, count: 1 }),
      ]),
    );

    expect(world.phase).toBe(1);
    expect(world.tick).toBe(0);
    expect(world.kind).toBe('play');
    expect(world.player.pos).toEqual(level.spawn);
    expect(world.echoes).toHaveLength(1);
    expect(world.currentPath).toHaveLength(0);
    expect(world.echoes[0]).toHaveLength(world.ticksPerPhase);

    // Door/plate state is derived from the echo's tick-0 body position, not stale.
    expect(pointInRect(echoPosAt(world.echoes[0], 0), level.plates[0]!.rect)).toBe(true);
    expect(world.plates[0]!.pressed).toBe(true);
    expect(world.doors[0]!.open).toBe(true);

    // The echo walks off the plate; the player stays on the spawn (off plate),
    // so the door closes purely because the echo left.
    stepN(world, 10);
    expect(world.tick).toBe(10);
    expect(pointInRect(world.player.pos, level.plates[0]!.rect)).toBe(false);
    expect(pointInRect(echoPosAt(world.echoes[0], world.tick), level.plates[0]!.rect)).toBe(false);
    expect(world.plates[0]!.pressed).toBe(false);
    expect(world.doors[0]!.open).toBe(false);
  });

  it('ends the loop immediately on desync and the truncated trace becomes an echo', () => {
    const level = makeLevel({
      spawn: { x: 100, y: 300 },
      phases: 2,
      phaseSeconds: 1, // 60 ticks
      sentinels: [{ id: 'S', start: { x: 900, y: 100 }, speed: 100, radius: 15 }],
    });
    const world = createWorld(level);

    // Ten normal ticks are recorded before the capture.
    for (let i = 0; i < 10; i += 1) stepWorld(world, { x: 1, y: 0, dash: false });
    expect(world.currentPath).toHaveLength(10);

    // Force the capture: put the sentinel exactly on the player.
    const sentinel = world.sentinels[0]!;
    sentinel.pos = { ...world.player.pos };
    sentinel.prevPos = { ...world.player.pos };
    const events = stepWorld(world, IDLE);

    expect(events.some((event) => event.type === 'desync')).toBe(true);
    expect(world.kind).toBe('play');
    expect(world.failReason).toBeNull();
    expect(world.phase).toBe(1);
    expect(world.tick).toBe(0);
    expect(world.player.pos).toEqual(level.spawn);
    expect(world.echoes).toHaveLength(1);
    // Truncated: only the ticks played, not the full loop length.
    expect(world.echoes[0]).toHaveLength(10);
    expect(world.echoes[0]!.length).toBeLessThan(world.ticksPerPhase);
    expect(world.currentPath).toHaveLength(0);
  });

  it('desync on the final loop fails the run', () => {
    const level = makeLevel({
      spawn: { x: 100, y: 300 },
      phases: 2,
      phaseSeconds: 1,
      sentinels: [{ id: 'S', start: { x: 900, y: 100 }, speed: 100, radius: 15 }],
    });
    const world = createWorld(level);
    stepN(world, world.ticksPerPhase); // loop 0 times out, loop 1 begins
    expect(world.phase).toBe(1);

    const sentinel = world.sentinels[0]!;
    sentinel.pos = { ...world.player.pos };
    sentinel.prevPos = { ...world.player.pos };
    const events = stepWorld(world, IDLE);

    expect(events.some((event) => event.type === 'desync')).toBe(true);
    expect(world.kind).toBe('failed');
    expect(world.failReason).toBe('desync');
    expect(world.phase).toBe(1);
    expect(world.echoes).toHaveLength(2);
    // Captured before any tick of the last loop was recorded.
    expect(world.echoes[1]).toHaveLength(1);
    expect(world.echoes[1]![0]).toEqual(level.spawn);
  });

  it('timing out on the final loop fails with reason timeout', () => {
    const level = makeLevel({ phases: 2, phaseSeconds: 1 });
    const world = createWorld(level);
    stepN(world, world.ticksPerPhase * level.phases);

    expect(world.kind).toBe('failed');
    expect(world.failReason).toBe('timeout');
    expect(world.phase).toBe(1);
    expect(world.tick).toBe(world.ticksPerPhase);
    expect(world.echoes).toHaveLength(2);
    expect(world.echoes.map((path) => path.length)).toEqual([
      world.ticksPerPhase,
      world.ticksPerPhase,
    ]);
  });
});

// ---------------------------------------------------------------------------
// 3. What echoes are allowed to do.
// ---------------------------------------------------------------------------

describe('echo gameplay role', () => {
  it('an echo holds a plate open for a mode:"all" gate and the player walks through it', () => {
    const plate = { id: 'A', rect: { x: 300, y: 280, w: 40, h: 40 } };
    const door = { id: 'gate', rect: { x: 380, y: 280, w: 20, h: 40 }, plateIds: ['A'], mode: 'all' as const };
    const level = makeLevel({
      spawn: { x: 250, y: 300 },
      plates: [plate],
      doors: [door],
      phases: 3,
      phaseSeconds: 2, // 120 ticks
    });
    const world = createWorld(level);
    expect(world.ticksPerPhase).toBe(120);

    // Loop 0: walk onto the plate (the player alone opens the door), stay long
    // enough to record a hold, then walk back off the plate.
    driveUntil(world, { x: 330, y: 300 }, () => pointInRect(world.player.pos, plate.rect), 60);
    expect(pointInRect(world.player.pos, plate.rect)).toBe(true);
    stepWorld(world, IDLE); // refresh plate state for the player's new position
    expect(world.echoes).toHaveLength(0); // no echo yet: this is the player's press
    expect(world.plates[0]!.pressed).toBe(true);
    expect(world.doors[0]!.open).toBe(true);

    idleUntilTick(world, 80);
    driveUntil(world, { x: 250, y: 300 }, () => world.player.pos.x <= 255, 60);
    idleUntilTick(world, world.ticksPerPhase);
    expect(world.phase).toBe(1);
    expect(world.player.pos).toEqual(level.spawn);
    expect(world.echoes).toHaveLength(1);

    // Loop 1, tick 0: nobody is on the plate, so the gate is closed.
    expect(world.plates[0]!.pressed).toBe(false);
    expect(world.doors[0]!.open).toBe(false);

    // The recorded echo later reaches the plate while the player idles at spawn.
    idleUntilTick(world, 20);
    expect(pointInRect(world.player.pos, plate.rect)).toBe(false);
    expect(pointInRect(echoPosAt(world.echoes[0], world.tick), plate.rect)).toBe(true);
    expect(world.plates[0]!.pressed).toBe(true);
    expect(world.doors[0]!.open).toBe(true);

    // Walk through the gate; once the player is past it, the echo is still
    // holding the plate, so the gate must have been open on the way through.
    driveUntil(world, { x: 430, y: 300 }, () => world.player.pos.x > door.rect.x + door.rect.w + PLAYER_RADIUS, 90);
    expect(world.player.pos.x).toBeGreaterThan(door.rect.x + door.rect.w + PLAYER_RADIUS);

    // The echo eventually walks off the recorded plate; the player is far past
    // the gate, so the gate closes behind them.
    idleUntilTick(world, 110);
    expect(world.plates[0]!.pressed).toBe(false);
    expect(world.doors[0]!.open).toBe(false);

    // Rewind to loop 2: both echoes start near the spawn, off the plate.
    idleUntilTick(world, 120);
    expect(world.phase).toBe(2);
    expect(world.player.pos).toEqual(level.spawn);
    expect(world.echoes).toHaveLength(2);
    expect(world.plates[0]!.pressed).toBe(false);
    expect(world.doors[0]!.open).toBe(false);
  });

  it('echoes never collect shards', () => {
    const level = makeLevel({
      spawn: { x: 100, y: 300 },
      shards: [{ x: 500, y: 300 }],
      phases: 2,
      phaseSeconds: 1,
    });
    const world = createWorld(level);

    // Simulate a previous loop whose trace sits exactly on the shard.
    world.phase = 1;
    world.tick = 0;
    world.echoes = [[{ x: 500, y: 300 }]];
    stepN(world, 10);

    expect(echoPosAt(world.echoes[0], world.tick)).toEqual({ x: 500, y: 300 });
    expect(world.shards[0]!.collected).toBe(false);
    expect(world.collected).toBe(0);

    // Control: the player body at the same spot does collect it.
    world.player.pos = { x: 500, y: 300 };
    stepWorld(world, IDLE);
    expect(world.shards[0]!.collected).toBe(true);
    expect(world.collected).toBe(1);
  });

  it('a sentinel targets a closer echo instead of the distant player and never catches them', () => {
    const level = makeLevel({
      spawn: { x: 100, y: 300 },
      phases: 2,
      phaseSeconds: 1, // shorter than the chase below? kept in phase 0
      sentinels: [{ id: 'S', start: { x: 400, y: 300 }, speed: 100, radius: 15 }],
    });
    const world = createWorld(level);
    world.echoes = [[{ x: 520, y: 300 }]]; // echo 20 px closer to the sentinel than the player
    world.sentinels[0]!.retargetIn = 1; // retarget on the next tick

    const startDist = Math.hypot(400 - 520, 0);
    stepWorld(world, IDLE);
    expect(world.sentinels[0]!.target).toBe(0); // 0 = echo index 0

    for (let i = 0; i < 50; i += 1) stepWorld(world, IDLE);

    const sentinel = world.sentinels[0]!;
    expect(world.kind).toBe('play');
    expect(world.failReason).toBeNull();
    expect(world.player.pos).toEqual(level.spawn);
    expect(sentinel.target).toBe(0);
    expect(sentinel.pos.x).toBeGreaterThan(400); // moved toward the echo
    const distToEcho = Math.hypot(
      sentinel.pos.x - echoPosAt(world.echoes[0], world.tick).x,
      sentinel.pos.y - echoPosAt(world.echoes[0], world.tick).y,
    );
    expect(distToEcho).toBeLessThan(startDist);
  });
});

// ---------------------------------------------------------------------------
// 4. Restart / level switch is a brand-new world.
// ---------------------------------------------------------------------------

describe('world reset semantics', () => {
  it('createWorld resets every mutable piece of state and does not touch the old world', () => {
    const plate = { id: 'A', rect: { x: 300, y: 280, w: 40, h: 40 } };
    const level = makeLevel({
      spawn: { x: 100, y: 300 },
      shards: [{ x: 110, y: 300 }],
      plates: [plate],
      doors: [{ id: 'gate', rect: { x: 400, y: 280, w: 20, h: 40 }, plateIds: ['A'], mode: 'all' }],
      sentinels: [{ id: 'S', start: { x: 600, y: 300 }, speed: 100, radius: 15 }],
      phases: 3,
      phaseSeconds: 2,
    });

    const old = createWorld(level);
    stepWorld(old, IDLE); // picks up the shard next to the spawn
    expect(old.shards[0]!.collected).toBe(true);
    expect(old.collected).toBe(1);

    driveUntil(old, { x: 330, y: 300 }, () => pointInRect(old.player.pos, plate.rect), 120);
    stepWorld(old, IDLE);

    expect(old.phase).toBe(0);
    expect(old.tick).toBeGreaterThan(0);
    expect(old.currentPath.length).toBeGreaterThan(0);
    expect(old.echoes).toHaveLength(0);
    expect(old.plates[0]!.pressed).toBe(true);
    expect(old.doors[0]!.open).toBe(true);
    expect(old.player.pos).not.toEqual(level.spawn);

    const oldPlayer = { ...old.player.pos };
    const oldTick = old.tick;
    const oldPathLength = old.currentPath.length;
    const oldSentinel = { ...old.sentinels[0]!.pos };

    const fresh = createWorld(level);

    expect(fresh.phase).toBe(0);
    expect(fresh.tick).toBe(0);
    expect(fresh.echoes).toHaveLength(0);
    expect(fresh.currentPath).toHaveLength(0);
    expect(fresh.collected).toBe(0);
    expect(fresh.shards.every((shard) => !shard.collected)).toBe(true);
    expect(fresh.plates.every((entry) => !entry.pressed)).toBe(true);
    expect(fresh.doors.every((entry) => !entry.open)).toBe(true);
    expect(fresh.player.pos).toEqual(level.spawn);
    expect(fresh.kind).toBe('play');
    expect(fresh.failReason).toBeNull();
    expect(fresh.events).toHaveLength(0);
    expect(fresh.elapsedTicks).toBe(0);
    expect(fresh.sentinels[0]!.pos).toEqual(level.sentinels[0]!.start);
    expect(fresh.sentinels[0]!.target).toBe(-1);

    // Fresh objects, not shared with the old world.
    expect(fresh.plates[0]).not.toBe(old.plates[0]);
    expect(fresh.doors[0]).not.toBe(old.doors[0]);
    expect(fresh.shards[0]).not.toBe(old.shards[0]);

    // The old world is completely unaffected by creating the new one.
    expect(old.collected).toBe(1);
    expect(old.shards[0]!.collected).toBe(true);
    expect(old.plates[0]!.pressed).toBe(true);
    expect(old.doors[0]!.open).toBe(true);
    expect(old.player.pos).toEqual(oldPlayer);
    expect(old.tick).toBe(oldTick);
    expect(old.currentPath).toHaveLength(oldPathLength);
    expect(old.echoes).toHaveLength(0);
    expect(old.sentinels[0]!.pos).toEqual(oldSentinel);
  });
});

// ---------------------------------------------------------------------------
// 5. Fixed timestep / delta clamp.
// ---------------------------------------------------------------------------

describe('fixed timestep', () => {
  it('runs exactly one fixed step for a normal 60 Hz frame', () => {
    const batch = advance(0, 1 / 60);
    expect(batch.steps).toBe(1);
    expect(batch.accumulator).toBeLessThan(TICK_DT);
    expect(batch.accumulator).toBeGreaterThanOrEqual(0);
    expect(batch.alpha).toBeGreaterThanOrEqual(0);
    expect(batch.alpha).toBeLessThan(1);
  });

  it('clamps a tab-return spike and never exceeds the per-frame step cap', () => {
    const spike = advance(0, 5);
    const clamped = advance(0, MAX_FRAME_DELTA);

    expect(spike).toEqual(clamped); // 5 s is reduced to the hard delta clamp
    expect(spike.steps).toBe(MAX_STEPS_PER_FRAME);
    expect(spike.steps).toBeLessThanOrEqual(MAX_STEPS_PER_FRAME);
    expect(spike.accumulator).toBeLessThan(TICK_DT); // backlog dropped, no teleport
    expect(spike.alpha).toBeGreaterThanOrEqual(0);
    expect(spike.alpha).toBeLessThan(1);
  });

  it('does not step until a whole tick has accumulated, and alpha stays in [0,1)', () => {
    const half = advance(0, TICK_DT * 0.5);
    expect(half.steps).toBe(0);
    expect(half.accumulator).toBeCloseTo(TICK_DT * 0.5, 12);
    expect(half.alpha).toBeCloseTo(0.5, 12);

    const full = advance(half.accumulator, TICK_DT * 0.5);
    expect(full.steps).toBe(1);
    expect(full.accumulator).toBeLessThan(TICK_DT);

    expect(advance(0, -3)).toEqual({ accumulator: 0, steps: 0, alpha: 0 });
    expect(advance(0, 0)).toEqual({ accumulator: 0, steps: 0, alpha: 0 });
  });

  it('stays bounded across many slow frames', () => {
    let accumulator = 0;
    for (let frame = 0; frame < 60; frame += 1) {
      const batch = advance(accumulator, 0.1);
      expect(batch.steps).toBeLessThanOrEqual(MAX_STEPS_PER_FRAME);
      expect(batch.accumulator).toBeLessThan(TICK_DT);
      expect(batch.alpha).toBeGreaterThanOrEqual(0);
      expect(batch.alpha).toBeLessThan(1);
      accumulator = batch.accumulator;
    }
  });
});

// ---------------------------------------------------------------------------
// 7. Level data sanity.
// ---------------------------------------------------------------------------

describe('level data sanity', () => {
  it('all authored levels have clean geometry and valid loop budgets', () => {
    expect(LEVELS).toHaveLength(4);

    for (const level of LEVELS) {
      for (const wall of level.walls) {
        expect(pointInRect(level.spawn, wall), `${level.name}: spawn inside a wall`).toBe(false);
        expect(
          circleRectOverlap(level.spawn.x, level.spawn.y, PLAYER_RADIUS, wall),
          `${level.name}: spawn clipped by a wall`,
        ).toBe(false);
      }

      for (const shard of level.shards) {
        for (const wall of level.walls) {
          expect(pointInRect(shard, wall), `${level.name}: shard inside a wall`).toBe(false);
          expect(
            circleRectOverlap(shard.x, shard.y, SHARD_RADIUS, wall),
            `${level.name}: shard clipped by a wall`,
          ).toBe(false);
        }
      }

      for (const wall of level.walls) {
        expect(rectsOverlap(level.exit, wall), `${level.name}: exit overlaps a wall`).toBe(false);
      }

      for (const door of level.doors) {
        for (const plateId of door.plateIds) {
          expect(
            level.plates.some((plate) => plate.id === plateId),
            `${level.name}: door ${door.id} references missing plate ${plateId}`,
          ).toBe(true);
        }
      }

      expect(level.phases, `${level.name}: needs at least 2 loops`).toBeGreaterThanOrEqual(2);
      expect(level.shards.length, `${level.name}: needs at least one shard`).toBeGreaterThanOrEqual(1);
    }
  });
});
