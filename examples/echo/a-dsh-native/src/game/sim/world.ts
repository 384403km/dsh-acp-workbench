/**
 * ECHO — deterministic simulation core.
 *
 * Fixed 60 Hz ticks, no randomness, no rendering, no DOM. The world is the only
 * source of truth for the game; tests drive it tick by tick.
 *
 * Loop model
 * ----------
 * - A level allows `phases` loops.
 * - While playing loop `k`, every previously finished loop replays as an echo:
 *   echo position at tick t is exactly the player position recorded at tick t.
 * - Echoes are intangible to the player but they press plates, hold doors and
 *   become sentinel targets. They cannot collect shards.
 * - A loop ends on timeout (the rewind) or on a desync (a sentinel catches the
 *   player). Both consume the loop. The captured trace becomes the new echo.
 * - If the last loop ends without reaching the exit, the run fails.
 */

import {
  DASH_BUFFER_TICKS,
  DASH_CHARGE_PER_PHASE,
  DASH_SPEED,
  DASH_TICKS,
  PLAYER_ACCEL,
  PLAYER_FRICTION,
  PLAYER_MAX_SPEED,
  PLAYER_RADIUS,
  SENTINEL_CATCH_PAD,
  SENTINEL_RETARGET_TICKS,
  SENTINEL_SWITCH_MARGIN,
  SHARD_PICKUP_RADIUS,
  TICK_DT,
  TICK_HZ,
} from '../constants';
import type { GameEvent, InputSnapshot, LevelDef, Rect, Vec2 } from '../types';
import { circleRectOverlap, distanceSq, moveAndCollide, pointInRect } from './collision';
import { echoPosAt } from './echo';

export interface PlayerState {
  pos: Vec2;
  prevPos: Vec2;
  vel: Vec2;
  facing: Vec2;
  dashTicks: number;
  dashCharge: number;
  dashDir: Vec2;
  dashBuffer: number;
  dashHeldPrev: boolean;
}

export interface SentinelState {
  pos: Vec2;
  prevPos: Vec2;
  vel: Vec2;
  radius: number;
  speed: number;
  /** -1 = player, >= 0 = echo index */
  target: number;
  retargetIn: number;
}

export interface ShardState {
  pos: Vec2;
  collected: boolean;
}

export interface PlateState {
  id: string;
  rect: Rect;
  pressed: boolean;
}

export interface DoorState {
  id: string;
  rect: Rect;
  plateIds: string[];
  mode: 'all' | 'any';
  open: boolean;
}

export type WorldKind = 'play' | 'clear' | 'failed';
export type FailReason = 'timeout' | 'desync';

export interface WorldState {
  level: LevelDef;
  ticksPerPhase: number;
  phase: number;
  tick: number;
  kind: WorldKind;
  failReason: FailReason | null;
  player: PlayerState;
  /** recorded position traces of finished loops */
  echoes: Vec2[][];
  /** trace of the loop currently being played */
  currentPath: Vec2[];
  sentinels: SentinelState[];
  shards: ShardState[];
  plates: PlateState[];
  doors: DoorState[];
  collected: number;
  events: GameEvent[];
  elapsedTicks: number;
  exitDeniedCooldown: number;
}

function normalized(v: Vec2): Vec2 {
  const len = Math.hypot(v.x, v.y);
  if (len < 0.0001) return { x: 1, y: 0 };
  return { x: v.x / len, y: v.y / len };
}

function makePlayer(level: LevelDef): PlayerState {
  const facing = normalized(level.spawnFacing);
  return {
    pos: { x: level.spawn.x, y: level.spawn.y },
    prevPos: { x: level.spawn.x, y: level.spawn.y },
    vel: { x: 0, y: 0 },
    facing,
    dashTicks: 0,
    dashCharge: DASH_CHARGE_PER_PHASE,
    dashDir: { x: facing.x, y: facing.y },
    dashBuffer: 0,
    dashHeldPrev: false,
  };
}

export function createWorld(level: LevelDef): WorldState {
  const ticksPerPhase = Math.max(1, Math.round(level.phaseSeconds * TICK_HZ));
  const world: WorldState = {
    level,
    ticksPerPhase,
    phase: 0,
    tick: 0,
    kind: 'play',
    failReason: null,
    player: makePlayer(level),
    echoes: [],
    currentPath: [],
    sentinels: level.sentinels.map((def) => ({
      pos: { x: def.start.x, y: def.start.y },
      prevPos: { x: def.start.x, y: def.start.y },
      vel: { x: 0, y: 0 },
      radius: def.radius,
      speed: def.speed,
      target: -1,
      retargetIn: SENTINEL_RETARGET_TICKS,
    })),
    shards: level.shards.map((pos) => ({ pos: { x: pos.x, y: pos.y }, collected: false })),
    plates: level.plates.map((def) => ({ id: def.id, rect: { ...def.rect }, pressed: false })),
    doors: level.doors.map((def) => ({
      id: def.id,
      rect: { ...def.rect },
      plateIds: [...def.plateIds],
      mode: def.mode,
      open: false,
    })),
    collected: 0,
    events: [],
    elapsedTicks: 0,
    exitDeniedCooldown: 0,
  };
  refreshBodies(world);
  return world;
}

/** positions of every body that can press plates this tick */
function bodies(world: WorldState): Vec2[] {
  const list: Vec2[] = [world.player.pos];
  for (let i = 0; i < world.echoes.length; i += 1) {
    const path = world.echoes[i];
    if (path) list.push(echoPosAt(path, world.tick));
  }
  return list;
}

/** recompute plate presses and door states; emit change events */
function refreshBodies(world: WorldState): void {
  const positions = bodies(world);

  for (let i = 0; i < world.plates.length; i += 1) {
    const plate = world.plates[i];
    if (!plate) continue;
    let pressed = false;
    for (let b = 0; b < positions.length; b += 1) {
      const body = positions[b];
      if (body && pointInRect(body, plate.rect)) {
        pressed = true;
        break;
      }
    }
    if (pressed !== plate.pressed) {
      plate.pressed = pressed;
      world.events.push({ type: 'plate', id: plate.id, pressed });
    }
  }

  for (let i = 0; i < world.doors.length; i += 1) {
    const door = world.doors[i];
    if (!door) continue;
    let open = door.mode === 'all';
    if (door.mode === 'all') {
      for (let p = 0; p < door.plateIds.length; p += 1) {
        const plate = world.plates.find((candidate) => candidate.id === door.plateIds[p]);
        if (!plate || !plate.pressed) {
          open = false;
          break;
        }
      }
    } else {
      open = false;
      for (let p = 0; p < door.plateIds.length; p += 1) {
        const plate = world.plates.find((candidate) => candidate.id === door.plateIds[p]);
        if (plate && plate.pressed) {
          open = true;
          break;
        }
      }
    }
    if (open !== door.open) {
      door.open = open;
      world.events.push({ type: 'door', id: door.id, open });
    }
  }
}

function collectSolids(world: WorldState): Rect[] {
  const solids: Rect[] = world.level.walls.slice();
  for (let i = 0; i < world.doors.length; i += 1) {
    const door = world.doors[i];
    if (door && !door.open) solids.push(door.rect);
  }
  return solids;
}

function stepPlayer(world: WorldState, input: InputSnapshot, solids: readonly Rect[]): void {
  const player = world.player;
  player.prevPos.x = player.pos.x;
  player.prevPos.y = player.pos.y;

  if (input.dash && !player.dashHeldPrev) {
    player.dashBuffer = DASH_BUFFER_TICKS;
  }
  player.dashHeldPrev = input.dash;
  if (player.dashBuffer > 0) player.dashBuffer -= 1;

  const inputLen = Math.hypot(input.x, input.y);
  const nx = inputLen > 0.01 ? input.x / inputLen : 0;
  const ny = inputLen > 0.01 ? input.y / inputLen : 0;

  if (player.dashBuffer > 0 && player.dashTicks === 0 && player.dashCharge > 0) {
    player.dashCharge -= 1;
    player.dashTicks = DASH_TICKS;
    player.dashBuffer = 0;
    if (inputLen > 0.01) {
      player.dashDir.x = nx;
      player.dashDir.y = ny;
    } else {
      player.dashDir.x = player.facing.x;
      player.dashDir.y = player.facing.y;
    }
    world.events.push({
      type: 'dash',
      x: player.pos.x,
      y: player.pos.y,
      dirX: player.dashDir.x,
      dirY: player.dashDir.y,
    });
  }

  if (player.dashTicks > 0) {
    player.dashTicks -= 1;
    player.vel.x = player.dashDir.x * DASH_SPEED;
    player.vel.y = player.dashDir.y * DASH_SPEED;
    player.facing.x = player.dashDir.x;
    player.facing.y = player.dashDir.y;
  } else if (inputLen > 0.01) {
    const k = 1 - Math.exp(-PLAYER_ACCEL * TICK_DT);
    const magnitude = Math.min(1, inputLen);
    player.vel.x += (nx * PLAYER_MAX_SPEED * magnitude - player.vel.x) * k;
    player.vel.y += (ny * PLAYER_MAX_SPEED * magnitude - player.vel.y) * k;
    player.facing.x = nx;
    player.facing.y = ny;
  } else {
    const damp = Math.exp(-PLAYER_FRICTION * TICK_DT);
    player.vel.x *= damp;
    player.vel.y *= damp;
  }

  if (player.dashTicks === 0) {
    const speed = Math.hypot(player.vel.x, player.vel.y);
    if (speed > PLAYER_MAX_SPEED) {
      player.vel.x = (player.vel.x / speed) * PLAYER_MAX_SPEED;
      player.vel.y = (player.vel.y / speed) * PLAYER_MAX_SPEED;
    }
  }

  moveAndCollide(player.pos, player.vel, PLAYER_RADIUS, solids, TICK_DT);
}

function collectShards(world: WorldState): void {
  const pickupSq = SHARD_PICKUP_RADIUS * SHARD_PICKUP_RADIUS;
  for (let i = 0; i < world.shards.length; i += 1) {
    const shard = world.shards[i];
    if (!shard || shard.collected) continue;
    if (distanceSq(world.player.pos.x, world.player.pos.y, shard.pos.x, shard.pos.y) <= pickupSq) {
      shard.collected = true;
      world.collected += 1;
      world.events.push({
        type: 'shard',
        index: i,
        x: shard.pos.x,
        y: shard.pos.y,
        remaining: world.shards.length - world.collected,
      });
    }
  }
}

function checkExit(world: WorldState): void {
  const ready = world.collected === world.shards.length;
  const touching = circleRectOverlap(
    world.player.pos.x,
    world.player.pos.y,
    PLAYER_RADIUS,
    world.level.exit,
  );
  if (!touching) return;
  if (ready) {
    world.kind = 'clear';
    world.events.push({
      type: 'levelClear',
      levelIndex: world.level.index,
      loopsUsed: world.phase + 1,
    });
    return;
  }
  if (world.exitDeniedCooldown === 0) {
    world.exitDeniedCooldown = 60;
    world.events.push({ type: 'exitDenied', x: world.player.pos.x, y: world.player.pos.y });
  }
}

function sentinelTargetPos(world: WorldState, sentinel: SentinelState): Vec2 {
  if (sentinel.target < 0) return world.player.pos;
  const path = world.echoes[sentinel.target];
  if (!path) return world.player.pos;
  return echoPosAt(path, world.tick);
}

function pickSentinelTarget(world: WorldState, sentinel: SentinelState): void {
  let bestIndex = sentinel.target;
  let bestDist = Math.sqrt(
    distanceSq(
      sentinel.pos.x,
      sentinel.pos.y,
      sentinelTargetPos(world, sentinel).x,
      sentinelTargetPos(world, sentinel).y,
    ),
  );

  const playerDist = Math.sqrt(
    distanceSq(sentinel.pos.x, sentinel.pos.y, world.player.pos.x, world.player.pos.y),
  );
  if (playerDist + SENTINEL_SWITCH_MARGIN < bestDist) {
    bestIndex = -1;
    bestDist = playerDist;
  }

  for (let i = 0; i < world.echoes.length; i += 1) {
    const path = world.echoes[i];
    if (!path) continue;
    const pos = echoPosAt(path, world.tick);
    const dist = Math.sqrt(distanceSq(sentinel.pos.x, sentinel.pos.y, pos.x, pos.y));
    if (dist + SENTINEL_SWITCH_MARGIN < bestDist) {
      bestIndex = i;
      bestDist = dist;
    }
  }
  sentinel.target = bestIndex;
}

function stepSentinels(world: WorldState, solids: readonly Rect[]): boolean {
  const player = world.player;
  for (let i = 0; i < world.sentinels.length; i += 1) {
    const sentinel = world.sentinels[i];
    if (!sentinel) continue;
    sentinel.prevPos.x = sentinel.pos.x;
    sentinel.prevPos.y = sentinel.pos.y;

    sentinel.retargetIn -= 1;
    if (sentinel.retargetIn <= 0) {
      sentinel.retargetIn = SENTINEL_RETARGET_TICKS;
      pickSentinelTarget(world, sentinel);
    }

    const target = sentinelTargetPos(world, sentinel);
    const dx = target.x - sentinel.pos.x;
    const dy = target.y - sentinel.pos.y;
    const dist = Math.hypot(dx, dy);
    let desiredX = 0;
    let desiredY = 0;
    if (dist > 0.001) {
      const scale = dist > 26 ? sentinel.speed : sentinel.speed * 0.2;
      desiredX = (dx / dist) * scale;
      desiredY = (dy / dist) * scale;
    }
    const k = 1 - Math.exp(-7 * TICK_DT);
    sentinel.vel.x += (desiredX - sentinel.vel.x) * k;
    sentinel.vel.y += (desiredY - sentinel.vel.y) * k;

    moveAndCollide(sentinel.pos, sentinel.vel, sentinel.radius, solids, TICK_DT);

    const catchRadius = sentinel.radius + PLAYER_RADIUS + SENTINEL_CATCH_PAD;
    if (distanceSq(sentinel.pos.x, sentinel.pos.y, player.pos.x, player.pos.y) <= catchRadius * catchRadius) {
      world.events.push({ type: 'desync', x: player.pos.x, y: player.pos.y });
      endCurrentPhase(world, 'desync');
      return true;
    }
  }
  return false;
}

function resetPlayer(world: WorldState): void {
  const player = world.player;
  const level = world.level;
  player.pos.x = level.spawn.x;
  player.pos.y = level.spawn.y;
  player.prevPos.x = level.spawn.x;
  player.prevPos.y = level.spawn.y;
  player.vel.x = 0;
  player.vel.y = 0;
  const facing = normalized(level.spawnFacing);
  player.facing.x = facing.x;
  player.facing.y = facing.y;
  player.dashTicks = 0;
  player.dashCharge = DASH_CHARGE_PER_PHASE;
  player.dashDir.x = facing.x;
  player.dashDir.y = facing.y;
  player.dashBuffer = 0;
}

function resetSentinels(world: WorldState): void {
  for (let i = 0; i < world.sentinels.length; i += 1) {
    const sentinel = world.sentinels[i];
    if (!sentinel) continue;
    const def = world.level.sentinels[i];
    if (!def) continue;
    sentinel.pos.x = def.start.x;
    sentinel.pos.y = def.start.y;
    sentinel.prevPos.x = def.start.x;
    sentinel.prevPos.y = def.start.y;
    sentinel.vel.x = 0;
    sentinel.vel.y = 0;
    sentinel.target = -1;
    sentinel.retargetIn = SENTINEL_RETARGET_TICKS;
  }
}

/** Consume the current loop: record its trace, then rewind or fail. */
export function endCurrentPhase(world: WorldState, cause: 'timeout' | 'desync'): void {
  if (world.kind !== 'play') return;
  if (world.currentPath.length === 0) {
    world.currentPath.push({ x: world.player.pos.x, y: world.player.pos.y });
  }
  world.echoes.push(world.currentPath);
  world.events.push({ type: 'phaseEnd', phase: world.phase, cause });

  const last = world.phase + 1 >= world.level.phases;
  if (last) {
    world.kind = 'failed';
    world.failReason = cause;
    world.events.push({ type: 'runFailed', reason: cause });
    return;
  }

  world.phase += 1;
  world.tick = 0;
  world.currentPath = [];
  resetPlayer(world);
  resetSentinels(world);
  refreshBodies(world);
  world.events.push({ type: 'phaseStart', phase: world.phase });
  world.events.push({ type: 'echoSpawn', phase: world.phase, count: world.echoes.length });
}

/** keeps TS from over-narrowing world.kind across helper calls */
function worldCleared(world: WorldState): boolean {
  return world.kind === 'clear';
}

/** Advance the world by exactly one fixed tick. */
export function stepWorld(world: WorldState, input: InputSnapshot): readonly GameEvent[] {
  if (world.kind !== 'play') return world.events;
  world.events.length = 0;
  if (world.exitDeniedCooldown > 0) world.exitDeniedCooldown -= 1;

  refreshBodies(world);
  const solids = collectSolids(world);
  stepPlayer(world, input, solids);
  collectShards(world);
  checkExit(world);
  if (worldCleared(world)) return world.events;
  if (stepSentinels(world, solids)) return world.events;

  world.currentPath[world.tick] = { x: world.player.pos.x, y: world.player.pos.y };
  world.elapsedTicks += 1;
  world.tick += 1;
  if (world.tick >= world.ticksPerPhase) endCurrentPhase(world, 'timeout');
  return world.events;
}
