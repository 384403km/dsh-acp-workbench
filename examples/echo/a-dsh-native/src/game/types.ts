/**
 * ECHO — shared contract layer.
 *
 * The simulated world (src/game/sim), the engine (src/game/engine.ts), the
 * canvas renderer (src/render) and the React shell (src/App.tsx) only talk to
 * each other through the types in this file. The renderer and the shell must
 * never import simulation internals.
 *
 * Theme of the game: every loop your own past run is replayed as an "echo".
 * Echoes are intangible to the player, but they press plates, hold gates open
 * and lure sentinels. Each loop consumes one echo. Make the loop count.
 */

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

// ---------------------------------------------------------------------------
// Level definition (pure data; simulation must not mutate it)
// ---------------------------------------------------------------------------

export interface PlateDef {
  id: string;
  rect: Rect;
}

export interface DoorDef {
  id: string;
  rect: Rect;
  /** ids of plates that hold this door open */
  plateIds: string[];
  /** 'all': every listed plate must be pressed. 'any': one is enough. */
  mode: 'all' | 'any';
}

export interface SentinelDef {
  id: string;
  start: Vec2;
  /** top speed in px/s */
  speed: number;
  /** collision radius, px */
  radius: number;
}

export interface LevelDef {
  index: number;
  /** English codename shown big on the HUD */
  name: string;
  /** short Chinese subtitle */
  tagline: string;
  /** one short Chinese hint, shown for the first seconds of the level */
  hint: string;
  spawn: Vec2;
  spawnFacing: Vec2;
  walls: Rect[];
  shards: Vec2[];
  plates: PlateDef[];
  doors: DoorDef[];
  sentinels: SentinelDef[];
  exit: Rect;
  /** total loops allowed on this level (each loop consumes one) */
  phases: number;
  /** each loop lasts this long, then rewinds */
  phaseSeconds: number;
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------

export interface InputSnapshot {
  /** -1..1, not normalised (simulation normalises) */
  x: number;
  y: number;
  /** dash key held down */
  dash: boolean;
}

// ---------------------------------------------------------------------------
// Simulation events (sim -> engine -> audio/renderer/HUD)
// ---------------------------------------------------------------------------

export type GameEvent =
  | { type: 'phaseStart'; phase: number }
  | { type: 'phaseEnd'; phase: number; cause: 'timeout' | 'desync' }
  | { type: 'echoSpawn'; phase: number; count: number }
  | { type: 'shard'; index: number; x: number; y: number; remaining: number }
  | { type: 'plate'; id: string; pressed: boolean }
  | { type: 'door'; id: string; open: boolean }
  | { type: 'dash'; x: number; y: number; dirX: number; dirY: number }
  | { type: 'desync'; x: number; y: number }
  | { type: 'exitDenied'; x: number; y: number }
  | { type: 'levelClear'; levelIndex: number; loopsUsed: number }
  | { type: 'runFailed'; reason: 'timeout' | 'desync' };

// ---------------------------------------------------------------------------
// React shell <-> engine
// ---------------------------------------------------------------------------

export type ScreenName = 'title' | 'intro' | 'play' | 'clear' | 'failed' | 'gameclear';

export interface HudSnapshot {
  screen: ScreenName;
  levelIndex: number;
  levelCount: number;
  levelName: string;
  levelTagline: string;
  levelHint: string;
  /** 0-based index of the loop currently being played */
  phase: number;
  phases: number;
  phaseSecondsLeft: number;
  shardsCollected: number;
  shardsTotal: number;
  exitReady: boolean;
  doorOpen: boolean;
  /** loops already consumed on this level */
  loopsUsed: number;
  muted: boolean;
  fps: number;
  /** seconds since the run started */
  runSeconds: number;
  /** desyncs on the current level */
  deaths: number;
  failReason: 'timeout' | 'desync' | null;
  /** loops consumed across the whole run (cleared levels + current) */
  runLoops: number;
  /** cleared levels / total */
  cleared: number;
}

export interface EchoGame {
  /** title -> level 1 intro */
  start(): void;
  /** clear -> next level (or gameclear) */
  next(): void;
  /** instant restart of the current level (R) */
  restart(): void;
  toTitle(): void;
  toggleMute(): boolean;
  setMuted(muted: boolean): void;
  subscribe(listener: (hud: HudSnapshot) => void): () => void;
  getHud(): HudSnapshot;
  destroy(): void;
}

export interface CreateGameOptions {
  canvas: HTMLCanvasElement;
  /** start muted (used by tests); persisted preference wins */
  muted?: boolean;
}

// ---------------------------------------------------------------------------
// Procedural audio (zero external files)
// ---------------------------------------------------------------------------

export type SoundName =
  | 'ui'
  | 'start'
  | 'phase'
  | 'echo'
  | 'dash'
  | 'shard'
  | 'plate'
  | 'door'
  | 'denied'
  | 'desync'
  | 'clear'
  | 'win'
  | 'threat';

export interface AudioEngine {
  /** must be called from a user gesture (autoplay policy) */
  unlock(): void;
  play(name: SoundName, intensity?: number): void;
  setMuted(muted: boolean): void;
  isMuted(): boolean;
  dispose(): void;
}

// ---------------------------------------------------------------------------
// Renderer contract (engine builds the view once per frame; renderer is pure)
// ---------------------------------------------------------------------------

export interface BodyView {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  facingX: number;
  facingY: number;
  dashTicks: number;
  radius: number;
}

export interface EchoView {
  index: number;
  /** interpolated position for this frame */
  x: number;
  y: number;
  /** integer tick of the replayed path, for trail slicing */
  tick: number;
  /** path recorded for this echo (positions per tick) */
  path: Vec2[];
}

export interface SentinelView {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  radius: number;
  targetKind: 'player' | 'echo';
  targetIndex: number;
  targetX: number;
  targetY: number;
}

export interface ShardView {
  x: number;
  y: number;
  collected: boolean;
}

export interface PlateView {
  id: string;
  rect: Rect;
  pressed: boolean;
}

export interface DoorView {
  id: string;
  rect: Rect;
  open: boolean;
}

export interface FxView {
  /** 0..1 screen shake amount */
  shake: number;
  /** 0..1 white flash */
  flash: number;
  /** 0..1 expanding ripple at a loop boundary */
  phasePulse: number;
  /** 0..1 desync pulse */
  desyncPulse: number;
  /** 0..1 level-clear pulse */
  clearPulse: number;
  /** 0..1, 1 while the loop is frozen for hitstop */
  hitstop: number;
}

export interface FrameView {
  screen: ScreenName;
  time: number;
  /** real seconds since previous frame, clamped */
  dt: number;
  levelIndex: number;
  levelName: string;
  phase: number;
  phases: number;
  /** 0..1 progress through the current loop */
  phaseProgress: number;
  phaseSecondsLeft: number;
  tick: number;
  player: BodyView;
  echoes: EchoView[];
  sentinels: SentinelView[];
  shards: ShardView[];
  plates: PlateView[];
  doors: DoorView[];
  walls: Rect[];
  exit: Rect;
  exitReady: boolean;
  /** 0..1 decaying pulse when the player touches a locked exit */
  exitDeniedPulse: number;
  fx: FxView;
}

export interface Renderer {
  draw(view: FrameView, dtSeconds: number): void;
  onEvents(events: readonly GameEvent[]): void;
  dispose(): void;
}

export type RendererFactory = (canvas: HTMLCanvasElement) => Renderer;
