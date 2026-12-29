/**
 * ECHO — game engine.
 *
 * Owns: canvas game loop (fixed timestep), simulation stepping, hitstop/fx
 * timers, procedural audio calls, renderer wiring, screens and the HUD snapshot
 * stream consumed by the React shell.
 *
 * React never drives the game loop; the shell only receives throttled HUD
 * snapshots (>= 12 fps) and calls imperative methods.
 */

import { createRenderer } from '../render/renderer';
import { createAudio } from './audio';
import { HITSTOP, HUD_INTERVAL, TICK_HZ } from './constants';
import { advance } from './fixedStep';
import { createInput } from './input';
import { LEVELS, getLevel } from './levels';
import { echoPosAtFraction } from './sim/echo';
import { createWorld, stepWorld } from './sim/world';
import type { WorldState } from './sim/world';
import type {
  CreateGameOptions,
  EchoGame,
  FrameView,
  GameEvent,
  HudSnapshot,
  ScreenName,
} from './types';

const MUTE_STORAGE_KEY = 'echo-a:muted';

interface EchoDebugState {
  screen: ScreenName;
  levelIndex: number;
  levelName: string;
  phase: number;
  phases: number;
  tick: number;
  ticksPerPhase: number;
  phaseSecondsLeft: number;
  player: { x: number; y: number };
  echoes: { index: number; x: number; y: number; tick: number; pathLength: number; path: { x: number; y: number }[] }[];
  sentinels: { x: number; y: number; targetKind: 'player' | 'echo'; targetIndex: number }[];
  shardsCollected: number;
  shardsTotal: number;
  doorOpen: boolean;
  exitReady: boolean;
  muted: boolean;
  fps: number;
  frames: number;
  hitstopMs: number;
  simTicks: number;
  failReason: 'timeout' | 'desync' | null;
  drawMs: number;
  frameMs: number;
}

export interface EchoDebugApi {
  version: string;
  getState(): EchoDebugState;
  press(code: string): void;
  /** QA hook: hold / release a key without a real keyboard */
  key(code: string, down: boolean): void;
  /** QA hook: freeze / unfreeze simulation (rendering continues) */
  pauseSim(paused: boolean): void;
  /** QA hook: advance the simulation by N fixed ticks while paused */
  step(ticks: number): number;
  /** QA hook: leave the level intro screen immediately */
  skipIntro(): void;
  /** QA hook: force one render with the current world state */
  renderNow(): void;
  loadLevel(index: number): void;
}

declare global {
  interface Window {
    __ECHO_DEBUG__?: EchoDebugApi;
  }
}

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function loadMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function storeMuted(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    /* storage unavailable: preference is session-only */
  }
}

export function createGame(options: CreateGameOptions): EchoGame {
  const audio = createAudio();
  const renderer = createRenderer(options.canvas);

  let levelIndex = 0;
  let world: WorldState = createWorld(getLevel(0));
  let screen: ScreenName = 'title';
  const input = createInput(() => screen === 'play');
  let introLeft = 0;

  let accumulator = 0;
  let lastFrame = performance.now();
  let raf = 0;
  let disposed = false;
  let time = 0;
  let frames = 0;

  let fps = 60;
  let drawMs = 0;
  let frameMs = 16.7;
  let hudTimer = 0;
  let hudDirty = true;
  const listeners = new Set<(hud: HudSnapshot) => void>();

  let hitstopMs = 0;
  let shake = 0;
  let flash = 0;
  let phasePulse = 0;
  let desyncPulse = 0;
  let clearPulse = 0;
  let exitDeniedPulse = 0;
  let threatTimer = 0;
  let simPaused = false;

  let muted = options.muted ?? loadMuted();
  audio.setMuted(muted);

  let runSeconds = 0;
  let levelDeaths = 0;
  let totalLoops = 0;
  let cleared = 0;

  function pulse(target: 'shake' | 'flash' | 'phase' | 'desync' | 'clear' | 'denied', value: number): void {
    if (target === 'shake') shake = Math.max(shake, value);
    else if (target === 'flash') flash = Math.max(flash, value);
    else if (target === 'phase') phasePulse = Math.max(phasePulse, value);
    else if (target === 'desync') desyncPulse = Math.max(desyncPulse, value);
    else if (target === 'clear') clearPulse = Math.max(clearPulse, value);
    else exitDeniedPulse = Math.max(exitDeniedPulse, value);
  }

  function stopHitstop(durationMs: number): void {
    hitstopMs = Math.max(hitstopMs, durationMs);
  }

  function handleEvents(events: readonly GameEvent[]): void {
    renderer.onEvents(events);
    for (let i = 0; i < events.length; i += 1) {
      const event = events[i];
      if (!event) continue;
      switch (event.type) {
        case 'shard': {
          stopHitstop(HITSTOP.shard);
          pulse('shake', 0.32);
          pulse('flash', 0.12);
          audio.play('shard', clamp01(1 - event.remaining / 3));
          break;
        }
        case 'plate': {
          audio.play('plate');
          break;
        }
        case 'door': {
          if (event.open) {
            stopHitstop(HITSTOP.door);
            pulse('flash', 0.06);
            audio.play('door');
          }
          break;
        }
        case 'dash': {
          audio.play('dash');
          break;
        }
        case 'desync': {
          stopHitstop(HITSTOP.desync);
          pulse('shake', 1);
          pulse('desync', 1);
          audio.play('desync');
          levelDeaths += 1;
          hudDirty = true;
          break;
        }
        case 'exitDenied': {
          pulse('denied', 1);
          audio.play('denied');
          break;
        }
        case 'phaseEnd': {
          stopHitstop(HITSTOP.phase);
          pulse('phase', 1);
          audio.play('phase');
          break;
        }
        case 'phaseStart': {
          audio.play('echo');
          hudDirty = true;
          break;
        }
        case 'echoSpawn': {
          break;
        }
        case 'levelClear': {
          stopHitstop(HITSTOP.clear);
          pulse('clear', 1);
          pulse('flash', 0.2);
          audio.play('clear');
          cleared += 1;
          screen = 'clear';
          hudDirty = true;
          break;
        }
        case 'runFailed': {
          stopHitstop(HITSTOP.desync);
          audio.play('desync');
          screen = 'failed';
          hudDirty = true;
          break;
        }
        default: {
          break;
        }
      }
    }
  }

  function simulateStep(): void {
    const events = stepWorld(world, input.snapshot());
    if (events.length > 0) handleEvents(events);
  }

  function resetRunStats(): void {
    runSeconds = 0;
    levelDeaths = 0;
    totalLoops = 0;
    cleared = 0;
  }

  function start(): void {
    levelIndex = 0;
    world = createWorld(getLevel(levelIndex));
    screen = 'intro';
    introLeft = 1.15;
    resetRunStats();
    accumulator = 0;
    hudDirty = true;
    audio.unlock();
    audio.play('start');
    emitHud();
  }

  function next(): void {
    if (screen !== 'clear') return;
    totalLoops += world.phase + 1;
    levelIndex += 1;
    levelDeaths = 0;
    if (levelIndex >= LEVELS.length) {
      screen = 'gameclear';
      hudDirty = true;
      audio.play('win');
      emitHud();
      return;
    }
    world = createWorld(getLevel(levelIndex));
    screen = 'intro';
    introLeft = 1.0;
    accumulator = 0;
    hudDirty = true;
    audio.play('ui');
    emitHud();
  }

  function restart(): void {
    if (screen === 'title' || screen === 'gameclear') {
      start();
      return;
    }
    input.clear();
    world = createWorld(getLevel(levelIndex));
    screen = 'play';
    introLeft = 0;
    accumulator = 0;
    hitstopMs = 0;
    levelDeaths = 0;
    hudDirty = true;
    audio.play('ui');
    emitHud();
  }

  function toTitle(): void {
    screen = 'title';
    levelIndex = 0;
    world = createWorld(getLevel(0));
    resetRunStats();
    hudDirty = true;
    emitHud();
  }

  function setMuted(nextMuted: boolean): void {
    muted = nextMuted;
    audio.setMuted(muted);
    storeMuted(muted);
    hudDirty = true;
    emitHud();
  }

  function toggleMute(): boolean {
    setMuted(!muted);
    return muted;
  }

  function buildHud(): HudSnapshot {
    const level = world.level;
    let currentLoops: number;
    if (screen === 'clear') currentLoops = world.echoes.length + 1;
    else if (screen === 'failed') currentLoops = world.echoes.length;
    else if (screen === 'gameclear' || screen === 'title') currentLoops = 0;
    else currentLoops = world.echoes.length;
    return {
      screen,
      levelIndex,
      levelCount: LEVELS.length,
      levelName: level.name,
      levelTagline: level.tagline,
      levelHint: level.hint,
      phase: world.phase,
      phases: level.phases,
      phaseSecondsLeft: Math.max(0, (world.ticksPerPhase - world.tick) / TICK_HZ),
      shardsCollected: world.collected,
      shardsTotal: world.shards.length,
      exitReady: world.collected === world.shards.length,
      doorOpen: world.doors.some((door) => door.open),
      loopsUsed: currentLoops,
      muted,
      fps: Math.round(fps),
      runSeconds,
      deaths: levelDeaths,
      failReason: world.failReason,
      runLoops: totalLoops + currentLoops,
      cleared,
    };
  }

  function emitHud(): void {
    hudTimer = HUD_INTERVAL;
    hudDirty = false;
    const hud = buildHud();
    listeners.forEach((listener) => listener(hud));
  }

  function buildView(alpha: number): FrameView {
    const level = world.level;
    const player = world.player;
    const echoes = world.echoes.map((path, index) => {
      const pos = echoPosAtFraction(path, world.tick + alpha);
      return {
        index,
        x: pos.x,
        y: pos.y,
        tick: world.tick,
        path,
      };
    });
    const sentinels = world.sentinels.map((sentinel) => {
      const targetPos =
        sentinel.target < 0
          ? player.pos
          : (world.echoes[sentinel.target]?.[Math.min(world.tick, (world.echoes[sentinel.target]?.length ?? 1) - 1)] ??
            player.pos);
      return {
        x: sentinel.prevPos.x + (sentinel.pos.x - sentinel.prevPos.x) * alpha,
        y: sentinel.prevPos.y + (sentinel.pos.y - sentinel.prevPos.y) * alpha,
        prevX: sentinel.prevPos.x,
        prevY: sentinel.prevPos.y,
        vx: sentinel.vel.x,
        vy: sentinel.vel.y,
        radius: sentinel.radius,
        targetKind: (sentinel.target < 0 ? 'player' : 'echo') as 'player' | 'echo',
        targetIndex: sentinel.target,
        targetX: targetPos.x,
        targetY: targetPos.y,
      };
    });
    return {
      screen,
      time,
      dt: 1 / TICK_HZ,
      levelIndex,
      levelName: level.name,
      phase: world.phase,
      phases: level.phases,
      phaseProgress: world.ticksPerPhase > 0 ? world.tick / world.ticksPerPhase : 0,
      phaseSecondsLeft: Math.max(0, (world.ticksPerPhase - world.tick) / TICK_HZ),
      tick: world.tick,
      player: {
        x: player.prevPos.x + (player.pos.x - player.prevPos.x) * alpha,
        y: player.prevPos.y + (player.pos.y - player.prevPos.y) * alpha,
        prevX: player.prevPos.x,
        prevY: player.prevPos.y,
        vx: player.vel.x,
        vy: player.vel.y,
        facingX: player.facing.x,
        facingY: player.facing.y,
        dashTicks: player.dashTicks,
        radius: 11,
      },
      echoes,
      sentinels,
      shards: world.shards.map((shard) => ({ x: shard.pos.x, y: shard.pos.y, collected: shard.collected })),
      plates: world.plates.map((plate) => ({ id: plate.id, rect: plate.rect, pressed: plate.pressed })),
      doors: world.doors.map((door) => ({ id: door.id, rect: door.rect, open: door.open })),
      walls: level.walls,
      exit: level.exit,
      exitReady: world.collected === world.shards.length,
      exitDeniedPulse,
      fx: {
        shake,
        flash,
        phasePulse,
        desyncPulse,
        clearPulse,
        hitstop: hitstopMs > 0 ? 1 : 0,
      },
    };
  }

  function threatCheck(): void {
    if (world.sentinels.length === 0) return;
    let minDist = Infinity;
    for (let i = 0; i < world.sentinels.length; i += 1) {
      const sentinel = world.sentinels[i];
      if (!sentinel) continue;
      const dx = sentinel.pos.x - world.player.pos.x;
      const dy = sentinel.pos.y - world.player.pos.y;
      const dist = Math.hypot(dx, dy);
      if (dist < minDist) minDist = dist;
    }
    if (minDist < 150 && threatTimer <= 0) {
      threatTimer = 0.55;
      audio.play('threat', clamp01(1 - minDist / 150));
    }
  }

  function frame(now: number): void {
    if (disposed) return;
    raf = requestAnimationFrame(frame);
    const frameStart = performance.now();
    const dtRaw = (now - lastFrame) / 1000;
    lastFrame = now;
    const dt = Math.min(Math.max(dtRaw, 0), 0.1);
    time += dt;
    frames += 1;
    if (dt > 0.0001) fps = fps * 0.92 + (1 / dt) * 0.08;

    if (screen === 'intro') {
      introLeft -= dt;
      if (introLeft <= 0) {
        introLeft = 0;
        screen = 'play';
        accumulator = 0;
        hudDirty = true;
      }
    }

    if (screen !== 'title' && screen !== 'gameclear') runSeconds += dt;

    if (screen === 'play') {
      if (simPaused) {
        accumulator = 0;
      } else if (hitstopMs > 0) {
        hitstopMs = Math.max(0, hitstopMs - dt * 1000);
        accumulator = 0;
      } else {
        const batch = advance(accumulator, dt);
        accumulator = batch.accumulator;
        for (let step = 0; step < batch.steps; step += 1) {
          simulateStep();
          if (screen !== 'play' || world.kind !== 'play') break;
        }
      }
      threatCheck();
      threatTimer -= dt;
    }

    const decay = (value: number, rate: number): number => value * Math.exp(-rate * dt);
    shake = decay(shake, 7);
    flash = decay(flash, 9);
    phasePulse = decay(phasePulse, 2.1);
    desyncPulse = decay(desyncPulse, 3.2);
    clearPulse = decay(clearPulse, 1.3);
    exitDeniedPulse = decay(exitDeniedPulse, 2.4);

    hudTimer -= dt;
    if (hudTimer <= 0 || hudDirty) emitHud();

    const drawStart = performance.now();
    renderer.draw(buildView(accumulator / (1 / TICK_HZ)), dt);
    drawMs = drawMs * 0.9 + (performance.now() - drawStart) * 0.1;
    frameMs = frameMs * 0.9 + (performance.now() - frameStart) * 0.1;
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    audio.unlock();
    if (event.code === 'KeyM') {
      event.preventDefault();
      toggleMute();
      return;
    }
    if (event.code === 'KeyR') {
      event.preventDefault();
      restart();
      return;
    }
    if (event.code === 'Enter' || event.code === 'Space') {
      if (screen === 'title') {
        event.preventDefault();
        start();
        return;
      }
      if (screen === 'clear') {
        event.preventDefault();
        next();
        return;
      }
      if (screen === 'failed') {
        event.preventDefault();
        restart();
        return;
      }
      if (screen === 'gameclear') {
        event.preventDefault();
        start();
      }
    }
  }

  function onPointerDown(): void {
    audio.unlock();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('pointerdown', onPointerDown);

  const debugApi: EchoDebugApi = {
    version: '1.0.0',
    getState(): EchoDebugState {
      return {
        screen,
        levelIndex,
        levelName: world.level.name,
        phase: world.phase,
        phases: world.level.phases,
        tick: world.tick,
        ticksPerPhase: world.ticksPerPhase,
        phaseSecondsLeft: Math.max(0, (world.ticksPerPhase - world.tick) / TICK_HZ),
        player: { x: world.player.pos.x, y: world.player.pos.y },
        echoes: world.echoes.map((path, index) => {
          const pos = echoPosAtFraction(path, world.tick);
          return {
            index,
            x: pos.x,
            y: pos.y,
            tick: world.tick,
            pathLength: path.length,
            path: path.map((point) => ({ x: point.x, y: point.y })),
          };
        }),
        sentinels: world.sentinels.map((sentinel) => ({
          x: sentinel.pos.x,
          y: sentinel.pos.y,
          targetKind: sentinel.target < 0 ? 'player' : 'echo',
          targetIndex: sentinel.target,
        })),
        shardsCollected: world.collected,
        shardsTotal: world.shards.length,
        doorOpen: world.doors.some((door) => door.open),
        exitReady: world.collected === world.shards.length,
        muted,
        fps: Math.round(fps),
        frames,
        hitstopMs,
        simTicks: world.elapsedTicks,
        failReason: world.failReason,
        drawMs: Math.round(drawMs * 10) / 10,
        frameMs: Math.round(frameMs * 10) / 10,
      };
    },
    press(code: string): void {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
    },
    key(code: string, down: boolean): void {
      window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, bubbles: true }));
    },
    pauseSim(paused: boolean): void {
      simPaused = paused;
      accumulator = 0;
    },
    step(ticks: number): number {
      let stepped = 0;
      for (; stepped < ticks; stepped += 1) {
        if (screen !== 'play' || world.kind !== 'play') break;
        simulateStep();
      }
      hudDirty = true;
      emitHud();
      return stepped;
    },
    skipIntro(): void {
      if (screen !== 'intro') return;
      screen = 'play';
      introLeft = 0;
      accumulator = 0;
      hudDirty = true;
      emitHud();
    },
    renderNow(): void {
      renderer.draw(buildView(0), 1 / TICK_HZ);
    },
    loadLevel(index: number): void {
      if (index < 0 || index >= LEVELS.length) return;
      input.clear();
      levelIndex = index;
      world = createWorld(getLevel(index));
      screen = 'intro';
      introLeft = 0.35;
      accumulator = 0;
      hudDirty = true;
      emitHud();
    },
  };
  window.__ECHO_DEBUG__ = debugApi;

  raf = requestAnimationFrame(frame);
  emitHud();

  return {
    start,
    next,
    restart,
    toTitle,
    toggleMute,
    setMuted,
    subscribe(listener: (hud: HudSnapshot) => void): () => void {
      listeners.add(listener);
      listener(buildHud());
      return () => listeners.delete(listener);
    },
    getHud(): HudSnapshot {
      return buildHud();
    },
    destroy(): void {
      if (disposed) return;
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
      input.destroy();
      renderer.dispose();
      audio.dispose();
      listeners.clear();
      if (window.__ECHO_DEBUG__ === debugApi) delete window.__ECHO_DEBUG__;
    },
  };
}
