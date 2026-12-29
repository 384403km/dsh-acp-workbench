/**
 * ECHO / 回声 —— 引擎（rAF 主循环 + 固定步长 + 输入 + 事件编排）
 * React 只通过 Engine 接口读取节流后的 HUD 快照。
 */
import { createAudio } from './audio/audio';
import { createEffects } from './render/effects';
import { THEME } from './render/theme';
import { createRenderer } from './render/renderer';
import {
  FIXED_DT,
  HUD_THROTTLE_MS,
  INPUT,
  MAX_FRAME_MS,
  WORLD_H,
  WORLD_W,
} from './game/constants';
import type { Engine } from './game/api';
import type { HudSnapshot, LevelDef, Phase } from './game/types';
import { LEVELS } from './game/levels';
import { createWorld, resetLevel, type World } from './game/world';
import { stepWorld } from './game/sim';

const STEP_MS = FIXED_DT * 1000;

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function formatSeconds(seconds: number): string {
  return `${seconds.toFixed(1)}s`;
}

function rankFor(loopsUsed: number, maxEchoes: number, seconds: number): string {
  if (loopsUsed <= Math.max(1, maxEchoes - 1) && seconds <= 26) return 'S';
  if (loopsUsed <= maxEchoes) return 'A';
  return 'B';
}

export function createEngine(canvas: HTMLCanvasElement): Engine {
  const audio = createAudio();
  const effects = createEffects(THEME);
  let world: World | null = null;
  let renderer: ReturnType<typeof createRenderer> | null = null;

  const listeners = new Set<() => void>();
  let phase: Phase = 'title';
  let levelIndex = 0;
  let paused = false;
  let muted = audio.isMuted();
  let commitLatch = false;
  let raf = 0;
  let lastTs = nowMs();
  let accumulator = 0;
  let destroyed = false;
  let runStartAt = nowMs();
  let levelStartAt = nowMs();
  let runLoops = 0;
  let clearRank = '';
  let clearTitle = '';
  let clearDetail = '';
  let hudDirty = true;
  let lastHudAt = 0;
  let hudKey = '';

  let frameCount = 0;
  let fps = 60;
  let fpsWindowStart = nowMs();

  const keys = new Set<string>();

  /**
   * 对外发布的不可变快照：只在 maybeNotify 判定"值真的变了"时整体替换。
   * React 的 useSyncExternalStore 要求 getSnapshot 在无变化时返回同一引用，
   * 所以这里绝不把内部状态对象直接交出去。
   */
  let publishedHud: HudSnapshot = {
    phase,
    levelIndex,
    levelCount: LEVELS.length,
    levelName: '',
    levelHint: '',
    platesHeld: 0,
    platesTotal: 0,
    echoCount: 0,
    maxEchoes: 0,
    loopRemaining: 0,
    loopSeconds: 0,
    loopsUsed: 0,
    muted,
    runTime: 0,
    clearRank: '',
    clearTitle: '',
    clearDetail: '',
    totalLoops: 0,
    totalTimeLabel: '0.0s',
    version: '1.0.0',
  };

  function level(): LevelDef {
    return LEVELS[levelIndex] ?? LEVELS[0]!;
  }

  function notify(): void {
    hudDirty = true;
  }

  function buildHud(): HudSnapshot {
    const def = level();
    const w = world;
    const runTime = (nowMs() - runStartAt) / 1000;
    return {
      phase,
      levelIndex,
      levelCount: LEVELS.length,
      levelName: def.name,
      levelHint: def.hint,
      platesHeld: w ? w.plates.filter((plate) => plate.pressed).length : 0,
      platesTotal: def.plates.length,
      echoCount: w ? w.echoes.length : 0,
      maxEchoes: def.maxEchoes,
      loopRemaining: w ? Math.max(0, (w.loopFrames - w.loopFrame) * FIXED_DT) : def.loopSeconds,
      loopSeconds: def.loopSeconds,
      loopsUsed: w ? w.loopsUsed : 0,
      muted,
      runTime: Math.round(runTime * 10) / 10,
      clearRank,
      clearTitle,
      clearDetail,
      totalLoops: runLoops,
      totalTimeLabel: formatSeconds(runTime),
      version: '1.0.0',
    };
  }

  function maybeNotify(): void {
    const snapshot = buildHud();
    const key = [
      snapshot.phase,
      snapshot.levelIndex,
      snapshot.platesHeld,
      snapshot.platesTotal,
      snapshot.echoCount,
      snapshot.maxEchoes,
      Math.ceil(snapshot.loopRemaining * 10),
      snapshot.loopsUsed,
      snapshot.muted,
      snapshot.clearRank,
      Math.floor(snapshot.runTime),
    ].join('|');
    if (key !== hudKey) {
      hudKey = key;
      publishedHud = snapshot;
      for (const listener of listeners) listener();
    }
    hudDirty = false;
  }

  function startLevel(index: number, resetRun: boolean): void {
    levelIndex = index;
    const def = level();
    world = createWorld(def, index);
    resetLevel(world);
    phase = 'playing';
    // A restart can arrive before the next fixed tick consumes Space.
    commitLatch = false;
    accumulator = 0;
    levelStartAt = nowMs();
    if (resetRun) {
      runStartAt = nowMs();
      runLoops = 0;
      clearRank = '';
      clearTitle = '';
      clearDetail = '';
    }
    effects.reset();
    effects.flash(0.22);
    audio.play('levelStart');
    notify();
  }

  function handleEvent(event: World['events'][number]): void {
    switch (event.name) {
      case 'plateOn':
        audio.play('plateOn');
        effects.platePulse(event.x, event.y, true);
        break;
      case 'plateOff':
        audio.play('plateOff');
        effects.platePulse(event.x, event.y, false);
        break;
      case 'commit':
      case 'timeout':
        audio.play('commit');
        effects.commitBurst(event.x, event.y);
        effects.flash(0.16);
        break;
      case 'echoSpawn':
        audio.play('echoSpawn');
        effects.echoSpawnBurst(event.x, event.y, event.value * 360);
        break;
      case 'death':
        audio.play('death');
        effects.deathBurst(event.x, event.y);
        effects.shake(9);
        effects.hitstop(90);
        break;
      case 'beamHit':
        effects.beamSpark(event.x, event.y);
        effects.shake(4);
        break;
      case 'alert':
        audio.play('alert', { intensity: 0.45 });
        break;
      case 'win':
        audio.play('win');
        effects.flash(0.3);
        break;
      case 'echoSettled':
        effects.platePulse(event.x, event.y, false);
        break;
      default:
        break;
    }
  }

  function drainEvents(): void {
    if (!world) return;
    const events = world.events;
    if (events.length === 0) return;
    world.events = [];
    for (const event of events) handleEvent(event);
  }

  function evaluatePhase(): void {
    if (!world) return;
    if (world.won && phase === 'playing') {
      const seconds = (nowMs() - levelStartAt) / 1000;
      clearRank = rankFor(world.loopsUsed, world.level.maxEchoes, seconds);
      clearTitle = `${level().name} · ${clearRank}`;
      clearDetail = `用时 ${formatSeconds(seconds)} · 回声 ${world.echoes.length}/${world.level.maxEchoes}`;
      runLoops += world.loopsUsed;
      if (levelIndex >= LEVELS.length - 1) {
        phase = 'runClear';
        clearTitle = '回声尽头';
        clearDetail = `总用时 ${formatSeconds((nowMs() - runStartAt) / 1000)} · 总轮数 ${runLoops}`;
      } else {
        phase = 'levelClear';
      }
      notify();
      return;
    }
    if (world.failed && phase === 'playing') {
      phase = 'levelFail';
      notify();
    }
  }

  function inputBits(): number {
    let bits = 0;
    if (keys.has('arrowright') || keys.has('d')) bits |= INPUT.RIGHT;
    if (keys.has('arrowleft') || keys.has('a')) bits |= INPUT.LEFT;
    if (keys.has('arrowdown') || keys.has('s')) bits |= INPUT.DOWN;
    if (keys.has('arrowup') || keys.has('w')) bits |= INPUT.UP;
    return bits;
  }

  function stepOnce(): void {
    if (!world || phase !== 'playing') return;
    const bits = inputBits() | (commitLatch ? INPUT.COMMIT : 0);
    commitLatch = false;
    stepWorld(world, bits);
    drainEvents();
    evaluatePhase();
  }

  function frame(ts: number): void {
    if (destroyed) return;
    raf = requestAnimationFrame(frame);
    const dtMs = Math.min(MAX_FRAME_MS, Math.max(0, ts - lastTs));
    lastTs = ts;

    effects.update(Math.min(dtMs, 64) / 1000);

    if (!paused && phase === 'playing') {
      const skip = effects.consumeHitstop(dtMs);
      accumulator += Math.max(0, dtMs - skip);
      let guard = 0;
      while (accumulator >= STEP_MS && guard < 12) {
        stepOnce();
        accumulator -= STEP_MS;
        guard += 1;
      }
      if (guard >= 12) accumulator = 0;
    } else {
      accumulator = 0;
    }

    if (renderer) {
      renderer.setAlpha(phase === 'playing' ? accumulator / STEP_MS : 1);
      renderer.draw(dtMs, ts);
    }

    if (world && phase === 'playing') {
      const remaining = Math.max(0, Math.min(1, (world.loopFrames - world.loopFrame) / world.loopFrames));
      audio.setTension(1 - remaining);
    }

    frameCount += 1;
    if (ts - fpsWindowStart >= 500) {
      fps = (frameCount * 1000) / (ts - fpsWindowStart);
      frameCount = 0;
      fpsWindowStart = ts;
    }

    if ((hudDirty || ts - lastHudAt > HUD_THROTTLE_MS) && phase !== 'playing') {
      lastHudAt = ts;
      maybeNotify();
    } else if (ts - lastHudAt > HUD_THROTTLE_MS) {
      lastHudAt = ts;
      maybeNotify();
    }
  }

  function resize(): void {
    if (!renderer) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    renderer.resize(rect.width, rect.height, dpr);
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    audio.unlock();
    const key = event.key.toLowerCase();
    if (key === 'm') {
      muted = audio.toggleMute();
      notify();
      event.preventDefault();
      return;
    }
    if (key === 'r') {
      if (phase === 'runClear') {
        startLevel(0, true);
      } else if (phase === 'title') {
        // 标题页按 R = 直接开局，本局计时必须从 0 开始（否则 HUD 会带上页面停留时长）
        startLevel(0, true);
      } else {
        startLevel(levelIndex, false);
      }
      event.preventDefault();
      return;
    }
    if (key === ' ' || key === 'enter') {
      event.preventDefault();
      if (phase === 'title') startLevel(0, true);
      else if (phase === 'levelClear') startLevel(levelIndex + 1, false);
      else if (phase === 'levelFail') startLevel(levelIndex, false);
      else if (phase === 'runClear') startLevel(0, true);
      else if (phase === 'playing') commitLatch = true;
      return;
    }
    if (key.startsWith('arrow') || 'wasd'.includes(key)) {
      keys.add(key);
      if (event.key.startsWith('Arrow')) event.preventDefault();
    }
  }

  function onKeyUp(event: KeyboardEvent): void {
    keys.delete(event.key.toLowerCase());
  }

  function onBlur(): void {
    commitLatch = false;
    keys.clear();
  }

  renderer = createRenderer(canvas, () => world, effects, THEME);
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => resize()) : null;
  observer?.observe(canvas);
  raf = requestAnimationFrame(frame);
  levelIndex = 0;
  world = null;
  publishedHud = buildHud();
  notify();

  const engine: Engine = {
    canvas,
    getHud: () => publishedHud,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    start() {
      startLevel(0, true);
    },
    restartLevel() {
      startLevel(levelIndex, false);
    },
    nextLevel() {
      if (levelIndex < LEVELS.length - 1) startLevel(levelIndex + 1, false);
    },
    retryRun() {
      startLevel(0, true);
    },
    toggleMute() {
      muted = audio.toggleMute();
      notify();
      return muted;
    },
    setPaused(value) {
      paused = value;
    },
    isPaused() {
      return paused;
    },
    debug() {
      return {
        fps,
        updates: world ? world.loopFrame : 0,
        draws: frameCount,
        levelIndex,
        phase,
        echoCount: world ? world.echoes.length : 0,
        player: world
          ? { x: Math.round(world.player.x), y: Math.round(world.player.y) }
          : { x: 0, y: 0 },
        loopRemaining: world ? Math.max(0, (world.loopFrames - world.loopFrame) * FIXED_DT) : 0,
        platesHeld: world ? world.plates.filter((plate) => plate.pressed).length : 0,
        gatesOpen: world ? world.gates.filter((gate) => gate.open).length : 0,
        blocked: world ? !world.won && !world.failed && world.loopsUsed > 0 && world.echoes.length === 0 : false,
        echoes: world
          ? world.echoes.map((echo) => ({
              x: Math.round(echo.body.x),
              y: Math.round(echo.body.y),
              settled: echo.settled,
            }))
          : [],
        shake: effects.shakeOffset(),
      };
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      observer?.disconnect();
      renderer?.destroy();
      audio.dispose();
      listeners.clear();
    },
  };

  if (typeof window !== 'undefined') {
    const debugWindow = window as unknown as {
      __ECHO_DEBUG__?: {
        engine: Engine;
        worldSize: { w: number; h: number };
        /** 验收用：直接跳到第 index 关（0 基），会重置本局计时 */
        loadLevel?: (index: number) => void;
      };
    };
    debugWindow.__ECHO_DEBUG__ = {
      engine,
      worldSize: { w: WORLD_W, h: WORLD_H },
      loadLevel: (index: number) => {
        if (!Number.isFinite(index)) return;
        const clamped = Math.max(0, Math.min(LEVELS.length - 1, Math.trunc(index)));
        startLevel(clamped, true);
      },
    };
  }

  return engine;
}
