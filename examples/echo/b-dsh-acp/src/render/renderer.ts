/**
 * ECHO / 回声 —— Canvas 渲染层（主控）
 * 只读 World，不写规则；所有坐标在 960×600 逻辑空间里，整体缩放由 resize 处理。
 */
import {
  BEAM_THICKNESS,
  ECHO_RADIUS,
  EXIT_RADIUS,
  HUNTER_RADIUS,
  PLATE_RADIUS,
  PLAYER_RADIUS,
  WORLD_H,
  WORLD_W,
} from '../game/constants';
import type { LevelDef, Vec2 } from '../game/types';
import type { World } from '../game/world';
import { echoColor, THEME } from './theme';
import type { ThemeColors } from './theme';
import type { EffectsApi } from '../game/api';

interface Trail {
  points: Vec2[];
}

export interface Renderer {
  resize(cssWidth: number, cssHeight: number, dpr: number): void;
  setAlpha(alpha: number): void;
  draw(dtMs: number, tMs: number): void;
  destroy(): void;
}

const MAX_TRAIL = 16;
const GRID = 40;

export function createRenderer(
  canvas: HTMLCanvasElement,
  getWorld: () => World | null,
  effects: EffectsApi,
  theme: ThemeColors = THEME,
): Renderer {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D context unavailable');
  const ctx: CanvasRenderingContext2D = context;

  let scale = 1;
  let offsetX = 0;
  let offsetY = 0;
  let cssW = WORLD_W;
  let cssH = WORLD_H;
  let alpha = 0;
  let destroyed = false;

  const playerTrail: Trail = { points: [] };
  const echoTrails = new Map<number, Trail>();
  const hunterTrails = new Map<number, Trail>();

  function pushTrail(map: Map<number, Trail> | Trail, key: number | null, p: Vec2): void {
    const trail: Trail | undefined =
      key === null ? (map as Trail) : ((map as Map<number, Trail>).get(key) ?? undefined);
    if (!trail) {
      if (key === null) return;
      const created: Trail = { points: [] };
      (map as Map<number, Trail>).set(key, created);
      created.points.push({ x: p.x, y: p.y });
      return;
    }
    trail.points.push({ x: p.x, y: p.y });
    if (trail.points.length > MAX_TRAIL) trail.points.shift();
  }

  function lerp(a: number, b: number, t: number): number {
    return a + (b - a) * t;
  }

  function poseOf(cur: Vec2, prev: Vec2 | undefined): Vec2 {
    if (!prev) return cur;
    return { x: lerp(prev.x, cur.x, alpha), y: lerp(prev.y, cur.y, alpha) };
  }

  function drawGrid(): void {
    ctx.strokeStyle = theme.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = GRID; x < WORLD_W; x += GRID) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, WORLD_H);
    }
    for (let y = GRID; y < WORLD_H; y += GRID) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(WORLD_W, y + 0.5);
    }
    ctx.stroke();
  }

  function drawRect(r: { x: number; y: number; w: number; h: number }, fill: string, edge: string): void {
    ctx.fillStyle = fill;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeStyle = edge;
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
  }

  function drawPlates(level: LevelDef, world: World): void {
    level.plates.forEach((plate, index) => {
      const pressed = world.plates[index]?.pressed === true;
      const r = PLATE_RADIUS;
      ctx.save();
      ctx.strokeStyle = pressed ? theme.plateOn : theme.plate;
      ctx.lineWidth = pressed ? 2.2 : 1.2;
      ctx.beginPath();
      ctx.arc(plate.x, plate.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = pressed ? 0.95 : 0.25;
      ctx.beginPath();
      ctx.arc(plate.x, plate.y, pressed ? r * 0.55 : r * 0.7, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.restore();
    });
  }

  function drawGates(level: LevelDef, world: World): void {
    level.gates.forEach((gate, index) => {
      const open = world.gates[index]?.open === true;
      if (open) {
        ctx.save();
        ctx.strokeStyle = theme.gateOpen;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 6]);
        ctx.strokeRect(gate.x + 0.5, gate.y + 0.5, gate.w - 1, gate.h - 1);
        ctx.restore();
        return;
      }
      drawRect(gate, theme.gate, theme.gateOpen);
      ctx.save();
      ctx.strokeStyle = theme.gateOpen;
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let y = gate.y + 6; y < gate.y + gate.h; y += 10) {
        ctx.moveTo(gate.x + 2, y);
        ctx.lineTo(gate.x + gate.w - 2, y);
      }
      ctx.stroke();
      ctx.restore();
    });
  }

  function drawBeams(level: LevelDef, world: World, tMs: number): void {
    level.beams.forEach((beam, index) => {
      const state = world.beams[index];
      const shadowed = state?.shadowed === true;
      const hot = tMs / 1000;
      const pulse = 0.55 + 0.45 * Math.sin(hot * 9 + index);
      ctx.save();
      ctx.lineCap = 'round';
      if (shadowed) {
        ctx.strokeStyle = theme.beam;
        ctx.globalAlpha = 0.16;
        ctx.lineWidth = BEAM_THICKNESS * 0.5;
      } else {
        ctx.strokeStyle = theme.beam;
        ctx.globalAlpha = 0.28 + 0.16 * pulse;
        ctx.lineWidth = BEAM_THICKNESS;
      }
      ctx.beginPath();
      ctx.moveTo(beam.x1, beam.y1);
      ctx.lineTo(beam.x2, beam.y2);
      ctx.stroke();
      if (!shadowed) {
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = theme.beamHot;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(beam.x1, beam.y1);
        ctx.lineTo(beam.x2, beam.y2);
        ctx.stroke();
      }
      ctx.restore();
    });
  }

  function drawExit(level: LevelDef, world: World, tMs: number): void {
    const exit = level.exit;
    const open = world.exitOpen;
    const t = tMs / 1000;
    ctx.save();
    ctx.translate(exit.x, exit.y);
    ctx.strokeStyle = open ? theme.exitGlow : theme.exit;
    ctx.globalAlpha = open ? 0.95 : 0.35;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, EXIT_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
    if (open) {
      ctx.globalAlpha = 0.55;
      for (let i = 0; i < 3; i += 1) {
        const a = t * 1.6 + (i * Math.PI * 2) / 3;
        ctx.beginPath();
        ctx.arc(0, 0, EXIT_RADIUS - 6 - i * 3, a, a + Math.PI * 0.9);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawHunter(hunter: World['hunters'][number], prev: Vec2 | undefined, tMs: number): void {
    const p = poseOf(hunter, prev);
    const def = hunter.dirX !== 0 || hunter.dirY !== 0 ? { x: hunter.dirX, y: hunter.dirY } : { x: 1, y: 0 };
    const angle = Math.atan2(def.y, def.x);
    const danger = hunter.alert > 0.05;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle);
    ctx.strokeStyle = danger ? theme.hunterAlert : theme.hunter;
    ctx.lineWidth = danger ? 2 : 1.4;
    ctx.beginPath();
    ctx.moveTo(HUNTER_RADIUS, 0);
    ctx.lineTo(-HUNTER_RADIUS * 0.75, HUNTER_RADIUS * 0.8);
    ctx.lineTo(-HUNTER_RADIUS * 0.45, 0);
    ctx.lineTo(-HUNTER_RADIUS * 0.75, -HUNTER_RADIUS * 0.8);
    ctx.closePath();
    ctx.stroke();
    ctx.globalAlpha = 0.5 + hunter.alert * 0.5;
    ctx.beginPath();
    ctx.arc(0, 0, HUNTER_RADIUS + 4 + hunter.alert * 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    if (danger) {
      const t = tMs / 1000;
      ctx.save();
      ctx.globalAlpha = 0.12 + 0.08 * Math.sin(t * 12);
      ctx.strokeStyle = theme.hunterAlert;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 186, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawEcho(echo: World['echoes'][number], prev: Vec2 | undefined, tMs: number): void {
    const p = poseOf(echo.body, prev);
    const trailing = echoTrails.get(echo.id) ?? { points: [] };
    echoTrails.set(echo.id, trailing);
    pushTrail(echoTrails, echo.id, p);
    const color = echoColor(echo.hue, 1);
    ctx.save();
    ctx.lineWidth = 1.2;
    for (let i = 1; i < trailing.points.length; i += 1) {
      const a = trailing.points[i - 1];
      const b = trailing.points[i];
      if (!a || !b) continue;
      ctx.globalAlpha = (i / trailing.points.length) * (echo.settled ? 0.12 : 0.3);
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.globalAlpha = echo.settled ? 0.62 : 0.85;
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, ECHO_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = echo.settled ? 0.18 : 0.32;
    ctx.beginPath();
    ctx.arc(p.x, p.y, ECHO_RADIUS + 3, 0, Math.PI * 2);
    ctx.stroke();
    if (echo.settled) {
      const t = tMs / 1000;
      ctx.globalAlpha = 0.14 + 0.06 * Math.sin(t * 2 + echo.id);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, ECHO_RADIUS - 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawPlayer(world: World, tMs: number): void {
    const p = poseOf(world.player, world.prev.player);
    pushTrail(playerTrail, null, p);
    ctx.save();
    for (let i = 1; i < playerTrail.points.length; i += 1) {
      const a = playerTrail.points[i - 1];
      const b = playerTrail.points[i];
      if (!a || !b) continue;
      ctx.globalAlpha = (i / playerTrail.points.length) * 0.22;
      ctx.strokeStyle = theme.live;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    const speed = Math.hypot(world.player.vx, world.player.vy) / 258;
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = theme.liveGlow;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(p.x, p.y, PLAYER_RADIUS + 3 + speed * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = theme.liveCore;
    ctx.beginPath();
    ctx.arc(p.x, p.y, PLAYER_RADIUS - 2.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = theme.live;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(p.x, p.y, PLAYER_RADIUS, 0, Math.PI * 2);
    ctx.stroke();
    const t = tMs / 1000 + speed;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(p.x, p.y, PLAYER_RADIUS + 10 + Math.sin(t * 6) * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function draw(): void {
    const world = getWorld();
    // 先整块清屏（含 world 之外的 letterbox 区域），避免上一帧残留
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // 震动偏移必须在这里并入变换：早期版本在外层 draw() 里 setTransform 后
    // 又被这里覆盖，导致 effects.shake 记账正确但画面纹丝不动。
    const shake = effects.shakeOffset();
    ctx.setTransform(scale, 0, 0, scale, offsetX + shake.x * scale, offsetY + shake.y * scale);
    ctx.fillStyle = theme.bg0;
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // 标题阶段世界尚未创建：不画任何占位文字，标题由 React 覆盖层负责
    if (!world) return;

    effects.drawBackdrop(ctx, WORLD_W, WORLD_H, performance.now());
    drawGrid();
    for (const wall of world.level.walls) drawRect(wall, theme.wall, theme.wallEdge);
    drawGates(world.level, world);
    drawPlates(world.level, world);
    drawBeams(world.level, world, performance.now());
    drawExit(world.level, world, performance.now());
    world.hunters.forEach((hunter, index) => {
      const prev = world.prev.hunters[index];
      pushTrail(hunterTrails, hunter.defIndex, { x: hunter.x, y: hunter.y });
      drawHunter(hunter, prev, performance.now());
    });
    world.echoes.forEach((echo, index) => drawEcho(echo, world.prev.echoes[index], performance.now()));
    drawPlayer(world, performance.now());
    effects.drawOverlay(ctx, WORLD_W, WORLD_H, performance.now());
  }

  return {
    resize(nextCssWidth: number, nextCssHeight: number, dpr: number): void {
      cssW = nextCssWidth;
      cssH = nextCssHeight;
      const ratio = Math.min(nextCssWidth / WORLD_W, nextCssHeight / WORLD_H);
      scale = ratio * dpr;
      offsetX = (nextCssWidth * dpr - WORLD_W * scale) / 2;
      offsetY = (nextCssHeight * dpr - WORLD_H * scale) / 2;
      canvas.width = Math.max(1, Math.round(nextCssWidth * dpr));
      canvas.height = Math.max(1, Math.round(nextCssHeight * dpr));
      void cssW;
      void cssH;
    },
    setAlpha(next: number): void {
      alpha = Math.min(1, Math.max(0, next));
    },
    draw(): void {
      if (destroyed) return;
      draw();
    },
    destroy(): void {
      destroyed = true;
      echoTrails.clear();
      hunterTrails.clear();
      playerTrail.points.length = 0;
    },
  };
}
