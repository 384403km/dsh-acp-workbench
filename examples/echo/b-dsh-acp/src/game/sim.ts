/**
 * ECHO / 回声 —— 固定步长模拟（纯逻辑，可在 Node 里跑）
 * 所有判定只发生在这里；渲染与音效只读取结果。
 */
import {
  BEAM_THICKNESS,
  ECHO_RADIUS,
  EXIT_RADIUS,
  FIXED_DT,
  HUNTER_ALERT_TIME,
  HUNTER_CHASE_SPEED,
  HUNTER_GIVE_UP,
  HUNTER_PATROL_SPEED,
  HUNTER_RADIUS,
  HUNTER_VISION,
  INPUT,
  PLATE_RADIUS,
  PLAYER_ACCEL,
  PLAYER_FRICTION,
  PLAYER_MAX_SPEED,
  PLAYER_RADIUS,
  WORLD_H,
  WORLD_W,
} from './constants';
import type { Body, Rect, Vec2 } from './types';
import { resetLoop, sealEcho, type World } from './world';

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function dist2(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

/** 点到轴对齐线段的距离（光束判定用） */
export function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 <= 1e-9) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / len2, 0, 1);
  return Math.hypot(px - (x1 + dx * t), py - (y1 + dy * t));
}

function resolveCircleRect(body: Body, radius: number, rect: Rect): void {
  const nearestX = clamp(body.x, rect.x, rect.x + rect.w);
  const nearestY = clamp(body.y, rect.y, rect.y + rect.h);
  const dx = body.x - nearestX;
  const dy = body.y - nearestY;
  const d2 = dx * dx + dy * dy;
  if (d2 >= radius * radius) return;

  if (d2 > 1e-8) {
    const d = Math.sqrt(d2);
    const nx = dx / d;
    const ny = dy / d;
    const push = radius - d;
    body.x += nx * push;
    body.y += ny * push;
    const vn = body.vx * nx + body.vy * ny;
    if (vn < 0) {
      body.vx -= vn * nx;
      body.vy -= vn * ny;
    }
    return;
  }

  // 圆心陷在矩形内部：沿最近的一边推出去
  const left = body.x - rect.x;
  const right = rect.x + rect.w - body.x;
  const top = body.y - rect.y;
  const bottom = rect.y + rect.h - body.y;
  const min = Math.min(left, right, top, bottom);
  if (min === left) {
    body.x = rect.x - radius;
    if (body.vx > 0) body.vx = 0;
  } else if (min === right) {
    body.x = rect.x + rect.w + radius;
    if (body.vx < 0) body.vx = 0;
  } else if (min === top) {
    body.y = rect.y - radius;
    if (body.vy > 0) body.vy = 0;
  } else {
    body.y = rect.y + rect.h + radius;
    if (body.vy < 0) body.vy = 0;
  }
}

/** 墙体 + 未开启的门，对真人/回声都是实心 */
function collideSolids(world: World, body: Body, radius: number): void {
  for (const wall of world.level.walls) resolveCircleRect(body, radius, wall);
  for (let i = 0; i < world.level.gates.length; i += 1) {
    const gate = world.level.gates[i];
    if (!gate) continue;
    const state = world.gates[i];
    if (state && !state.open) resolveCircleRect(body, radius, gate);
  }
  body.x = clamp(body.x, radius, WORLD_W - radius);
  body.y = clamp(body.y, radius, WORLD_H - radius);
}

function integrateBody(world: World, body: Body, bits: number, radius: number): void {
  const ax = (bits & INPUT.RIGHT ? 1 : 0) - (bits & INPUT.LEFT ? 1 : 0);
  const ay = (bits & INPUT.DOWN ? 1 : 0) - (bits & INPUT.UP ? 1 : 0);
  if (ax !== 0 || ay !== 0) {
    const inv = 1 / Math.hypot(ax, ay);
    body.vx += ax * inv * PLAYER_ACCEL * FIXED_DT;
    body.vy += ay * inv * PLAYER_ACCEL * FIXED_DT;
    const speed = Math.hypot(body.vx, body.vy);
    if (speed > PLAYER_MAX_SPEED) {
      const k = PLAYER_MAX_SPEED / speed;
      body.vx *= k;
      body.vy *= k;
    }
  } else {
    const damp = Math.exp(-PLAYER_FRICTION * FIXED_DT);
    body.vx *= damp;
    body.vy *= damp;
    if (Math.abs(body.vx) < 0.001) body.vx = 0;
    if (Math.abs(body.vy) < 0.001) body.vy = 0;
  }
  body.x += body.vx * FIXED_DT;
  body.y += body.vy * FIXED_DT;
  collideSolids(world, body, radius);
}

function snapshotPrev(world: World): void {
  world.prev.player = { x: world.player.x, y: world.player.y };
  world.prev.echoes = world.echoes.map((echo) => ({ x: echo.body.x, y: echo.body.y }));
  world.prev.hunters = world.hunters.map((hunter) => ({ x: hunter.x, y: hunter.y }));
}

function hunterMove(hunter: { x: number; y: number; dirX: number; dirY: number }, tx: number, ty: number, speed: number): void {
  const dx = tx - hunter.x;
  const dy = ty - hunter.y;
  const d = Math.hypot(dx, dy);
  if (d <= 1e-4) return;
  hunter.dirX = dx / d;
  hunter.dirY = dy / d;
  hunter.x += hunter.dirX * speed * FIXED_DT;
  hunter.y += hunter.dirY * speed * FIXED_DT;
}

function updateHunters(world: World): boolean {
  const targets: Vec2[] = [{ x: world.player.x, y: world.player.y }];
  for (const echo of world.echoes) targets.push({ x: echo.body.x, y: echo.body.y });

  for (const hunter of world.hunters) {
    let best: Vec2 | null = null;
    let bestD2 = HUNTER_VISION * HUNTER_VISION;
    for (const target of targets) {
      const d2 = dist2(hunter.x, hunter.y, target.x, target.y);
      if (d2 < bestD2) {
        bestD2 = d2;
        best = target;
      }
    }

    if (best) {
      if (hunter.mode !== 'chase') {
        world.events.push({ name: 'alert', x: hunter.x, y: hunter.y, value: hunter.alert });
      }
      hunter.mode = 'chase';
      hunter.alert = Math.min(1, hunter.alert + FIXED_DT / HUNTER_ALERT_TIME);
      hunter.lostFor = 0;
      hunterMove(hunter, best.x, best.y, HUNTER_CHASE_SPEED);
    } else {
      hunter.alert = Math.max(0, hunter.alert - FIXED_DT / HUNTER_ALERT_TIME);
      if (hunter.mode === 'chase') {
        hunter.lostFor += FIXED_DT;
        if (hunter.lostFor > HUNTER_GIVE_UP) hunter.mode = 'return';
      }
      const path = world.level.hunters[hunter.defIndex]?.path;
      if (path && path.length > 0) {
        const target = path[hunter.waypoint % path.length];
        if (target) {
          if (dist2(hunter.x, hunter.y, target.x, target.y) < 64) {
            hunter.waypoint = (hunter.waypoint + 1) % path.length;
            hunter.mode = 'patrol';
          } else {
            hunterMove(hunter, target.x, target.y, HUNTER_PATROL_SPEED);
          }
        }
      }
    }

    // 猎手也会被墙推开，避免穿墙观感
    for (const wall of world.level.walls) resolveCircleRect(hunter, HUNTER_RADIUS, wall);
    hunter.x = clamp(hunter.x, HUNTER_RADIUS, WORLD_W - HUNTER_RADIUS);
    hunter.y = clamp(hunter.y, HUNTER_RADIUS, WORLD_H - HUNTER_RADIUS);

    if (!world.dead && dist2(hunter.x, hunter.y, world.player.x, world.player.y) < (PLAYER_RADIUS + HUNTER_RADIUS) ** 2) {
      world.dead = true;
      world.events.push({ name: 'death', x: world.player.x, y: world.player.y, value: 0.6 });
      sealEcho(world, 'death');
      resetLoop(world);
      return true;
    }
  }
  return false;
}

function updatePlates(world: World): void {
  const bodies: { x: number; y: number; radius: number }[] = [
    { x: world.player.x, y: world.player.y, radius: PLAYER_RADIUS },
    ...world.echoes.map((echo) => ({ x: echo.body.x, y: echo.body.y, radius: ECHO_RADIUS })),
  ];
  for (let i = 0; i < world.level.plates.length; i += 1) {
    const def = world.level.plates[i];
    const state = world.plates[i];
    if (!def || !state) continue;
    const threshold = PLATE_RADIUS + PLAYER_RADIUS * 0.6;
    let pressed = false;
    for (const body of bodies) {
      const reach = threshold + (body.radius - PLAYER_RADIUS) * 0.6;
      if (dist2(def.x, def.y, body.x, body.y) < reach * reach) {
        pressed = true;
        break;
      }
    }
    if (pressed !== state.pressed) {
      world.events.push({
        name: pressed ? 'plateOn' : 'plateOff',
        x: def.x,
        y: def.y,
        value: 1,
      });
    }
    state.pressed = pressed;
  }
}

function updateGates(world: World): void {
  for (let i = 0; i < world.level.gates.length; i += 1) {
    const gate = world.level.gates[i];
    const state = world.gates[i];
    if (!gate || !state) continue;
    const open = gate.plateIndexes.every((index) => world.plates[index]?.pressed === true);
    state.open = open;
  }
}

function updateBeams(world: World): boolean {
  for (let i = 0; i < world.level.beams.length; i += 1) {
    const beam = world.level.beams[i];
    const state = world.beams[i];
    if (!beam || !state) continue;
    let shadowed = false;
    for (const echo of world.echoes) {
      const d = distanceToSegment(echo.body.x, echo.body.y, beam.x1, beam.y1, beam.x2, beam.y2);
      if (d < ECHO_RADIUS + BEAM_THICKNESS / 2) {
        shadowed = true;
        break;
      }
    }
    state.shadowed = shadowed;
    const liveHit =
      !shadowed &&
      distanceToSegment(world.player.x, world.player.y, beam.x1, beam.y1, beam.x2, beam.y2) <
        PLAYER_RADIUS + BEAM_THICKNESS / 2;
    state.hitsLive = liveHit;
    if (liveHit && !world.dead) {
      world.events.push({ name: 'beamHit', x: world.player.x, y: world.player.y, value: 1 });
      world.dead = true;
      world.events.push({ name: 'death', x: world.player.x, y: world.player.y, value: 0.9 });
      sealEcho(world, 'death');
      resetLoop(world);
      return true;
    }
  }
  return false;
}

function checkExit(world: World): void {
  const allPlates = world.plates.every((plate) => plate.pressed);
  world.exitOpen = allPlates && world.plates.length > 0;
  const exit = world.level.exit;
  if (world.exitOpen && dist2(world.player.x, world.player.y, exit.x, exit.y) < EXIT_RADIUS ** 2) {
    world.won = true;
  }
}

/**
 * 推进一个固定步。
 * @param bits 本步输入位（INPUT 组合）；包含 COMMIT 时立即封存本轮。
 */
export function stepWorld(world: World, bits: number): void {
  if (world.dead || world.won || world.failed) return;

  if ((bits & INPUT.COMMIT) !== 0) {
    sealEcho(world, 'commit');
    resetLoop(world);
    return;
  }

  snapshotPrev(world);

  integrateBody(world, world.player, bits, PLAYER_RADIUS);
  world.recording.push({ bits: bits & ~INPUT.COMMIT });

  for (const echo of world.echoes) {
    if (echo.cursor < echo.frames.length) {
      const frame = echo.frames[echo.cursor];
      if (frame) integrateBody(world, echo.body, frame.bits, ECHO_RADIUS);
      echo.cursor += 1;
      if (echo.cursor >= echo.frames.length) {
        echo.settled = true;
        world.events.push({ name: 'echoSettled', x: echo.body.x, y: echo.body.y, value: echo.hue / 360 });
      }
    }
  }

  if (updateHunters(world)) return;
  updatePlates(world);
  updateGates(world);
  if (updateBeams(world)) return;
  checkExit(world);
  if (world.won) {
    world.events.push({ name: 'win', x: world.player.x, y: world.player.y, value: 1 });
    return;
  }

  world.loopFrame += 1;
  world.time += FIXED_DT;
  if (world.loopFrame >= world.loopFrames) {
    sealEcho(world, 'timeout');
    resetLoop(world);
  }
}
