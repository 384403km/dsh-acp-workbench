/**
 * ECHO / 回声 —— 跨层契约
 * 主控冻结；渲染/音效/UI 三方各实现自己那一半，不得修改他人文件。
 */
import type { HudSnapshot } from './types';

export type { HudSnapshot } from './types';

export type SoundName =
  | 'move'
  | 'commit'
  | 'echoSpawn'
  | 'plateOn'
  | 'plateOff'
  | 'death'
  | 'win'
  | 'fail'
  | 'uiMove'
  | 'uiSelect'
  | 'alert'
  | 'levelStart';

/** 程序化音效（Web Audio API，零外部文件） */
export interface AudioApi {
  /** 首次用户手势里调用；幂等 */
  unlock(): void;
  isMuted(): boolean;
  setMuted(muted: boolean): void;
  /** 返回切换后的静音状态 */
  toggleMute(): boolean;
  play(name: SoundName, opts?: { intensity?: number; pan?: number }): void;
  /** 循环剩余比例 0..1，用于很克制的心跳/张力层（可为空实现） */
  setTension(remainingRatio: number): void;
  dispose(): void;
}

/** 视觉特效层（只在 rAF 帧里画，不进 React state） */
export interface EffectsApi {
  echoSpawnBurst(x: number, y: number, hue: number): void;
  commitBurst(x: number, y: number): void;
  platePulse(x: number, y: number, on: boolean): void;
  deathBurst(x: number, y: number): void;
  beamSpark(x: number, y: number): void;
  /** 屏幕震动强度（像素量级，调用方给 1..12） */
  shake(strength: number): void;
  /** 顿帧：主循环会暂停推进 sim 这么多毫秒（视觉上也要冻结） */
  hitstop(ms: number): void;
  /** 切关/重开时的淡入闪白 */
  flash(strength: number): void;
  /** 每帧调用（dt 秒），推进粒子/震动/顿帧计时 */
  update(dt: number): void;
  /** 本帧应跳过的 sim 推进毫秒数（顿帧剩余） */
  consumeHitstop(ms: number): number;
  /** 世界层之下、世界层之上两趟绘制 */
  drawBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number, tMs: number): void;
  drawOverlay(ctx: CanvasRenderingContext2D, w: number, h: number, tMs: number): void;
  /** 当前震动偏移，渲染器在设置变换时使用 */
  shakeOffset(): { x: number; y: number };
  reset(): void;
}

/** 渲染层（主题色 + 世界绘制 + 特效编排） */
export interface RendererApi {
  resize(cssWidth: number, height: number, dpr: number): void;
  /** 画一帧（已插值） */
  draw(dtMs: number, tMs: number): void;
  destroy(): void;
}

/** 外层壳拿到的引擎句柄 */
export interface Engine {
  readonly canvas: HTMLCanvasElement;
  /** 供 React useSyncExternalStore 使用：只读快照 */
  getHud(): HudSnapshot;
  subscribe(listener: () => void): () => void;
  start(): void;
  restartLevel(): void;
  nextLevel(): void;
  retryRun(): void;
  toggleMute(): boolean;
  setPaused(paused: boolean): void;
  isPaused(): boolean;
  /** 调试/验收用（只读） */
  debug(): {
    fps: number;
    updates: number;
    draws: number;
    levelIndex: number;
    phase: string;
    echoCount: number;
    player: { x: number; y: number };
    loopRemaining: number;
    platesHeld: number;
    gatesOpen: number;
    blocked: boolean;
    echoes: { x: number; y: number; settled: boolean }[];
    /** 当前屏幕震动偏移（验收用；命中后应短暂非零） */
    shake: { x: number; y: number };
  };
  destroy(): void;
}
