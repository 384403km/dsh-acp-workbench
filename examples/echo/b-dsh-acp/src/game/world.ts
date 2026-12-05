/**
 * ECHO / 回声 —— 世界状态与生命周期（纯逻辑，无 DOM）
 */
import {
  BEAM_THICKNESS,
  ECHO_RADIUS,
  EXIT_RADIUS,
  FIXED_DT,
  HUNTER_RADIUS,
  PLATE_RADIUS,
  PLAYER_RADIUS,
  WORLD_H,
  WORLD_W,
} from './constants';
import type {
  BeamState,
  Body,
  EchoTrack,
  GateState,
  HunterBody,
  InputFrame,
  LevelDef,
  PlateState,
  Vec2,
} from './types';

export type SimEventName =
  | 'commit'
  | 'echoSpawn'
  | 'plateOn'
  | 'plateOff'
  | 'death'
  | 'alert'
  | 'beamHit'
  | 'echoSettled'
  | 'win'
  | 'timeout';

export interface SimEvent {
  name: SimEventName;
  x: number;
  y: number;
  /** 0..1，强度/色相辅助 */
  value: number;
}

export interface PrevPose {
  player: Vec2;
  echoes: Vec2[];
  hunters: Vec2[];
}

export interface World {
  level: LevelDef;
  levelIndex: number;
  player: Body;
  echoes: EchoTrack[];
  hunters: HunterBody[];
  plates: PlateState[];
  gates: GateState[];
  beams: BeamState[];
  /** 本轮已走帧数 */
  loopFrame: number;
  /** 本轮总帧数 */
  loopFrames: number;
  loopsUsed: number;
  echoesSpawnedTotal: number;
  recording: InputFrame[];
  dead: boolean;
  won: boolean;
  failed: boolean;
  exitOpen: boolean;
  time: number;
  events: SimEvent[];
  prev: PrevPose;
  /** 供渲染层做"回声周期"进度的秒数 */
  loopSeconds: number;
}

const ECHO_HUE_START = 318;
const ECHO_HUE_STEP = 32;

export function createWorld(level: LevelDef, levelIndex: number): World {
  const loopFrames = Math.max(1, Math.round(level.loopSeconds / FIXED_DT));
  const world: World = {
    level,
    levelIndex,
    player: { x: level.spawn.x, y: level.spawn.y, vx: 0, vy: 0 },
    echoes: [],
    hunters: level.hunters.map((def, index) => spawnHunter(def.path, index)),
    plates: level.plates.map((_, index) => ({ defIndex: index, pressed: false })),
    gates: level.gates.map((_, index) => ({ defIndex: index, open: false })),
    beams: level.beams.map((_, index) => ({ defIndex: index, shadowed: false, hitsLive: false })),
    loopFrame: 0,
    loopFrames,
    loopsUsed: 0,
    echoesSpawnedTotal: 0,
    recording: [],
    dead: false,
    won: false,
    failed: false,
    exitOpen: false,
    time: 0,
    events: [],
    prev: { player: { x: level.spawn.x, y: level.spawn.y }, echoes: [], hunters: [] },
    loopSeconds: level.loopSeconds,
  };
  world.prev.hunters = world.hunters.map((h) => ({ x: h.x, y: h.y }));
  return world;
}

function spawnHunter(path: Vec2[], defIndex: number): HunterBody {
  const start = path[0] ?? { x: WORLD_W / 2, y: WORLD_H / 2 };
  return {
    x: start.x,
    y: start.y,
    vx: 0,
    vy: 0,
    defIndex,
    waypoint: path.length > 1 ? 1 : 0,
    mode: 'patrol',
    alert: 0,
    lostFor: 0,
    dirX: 0,
    dirY: 0,
  };
}

/** 单轮回到起点（回声、猎手、机关、计时全部归位；保留已生成回声） */
export function resetLoop(world: World): void {
  world.player = { x: world.level.spawn.x, y: world.level.spawn.y, vx: 0, vy: 0 };
  world.dead = false;
  world.won = false;
  world.exitOpen = false;
  world.loopFrame = 0;
  world.recording = [];
  for (const echo of world.echoes) {
    echo.cursor = 0;
    echo.settled = false;
    echo.body = { x: world.level.spawn.x, y: world.level.spawn.y, vx: 0, vy: 0 };
  }
  world.prev = {
    player: { x: world.player.x, y: world.player.y },
    echoes: world.echoes.map(() => ({ x: world.level.spawn.x, y: world.level.spawn.y })),
    hunters: world.level.hunters.map((def) => {
      const start = def.path[0] ?? { x: WORLD_W / 2, y: WORLD_H / 2 };
      return { x: start.x, y: start.y };
    }),
  };
  world.hunters = world.level.hunters.map((def, index) => spawnHunter(def.path, index));
  world.plates = world.level.plates.map((_, index) => ({ defIndex: index, pressed: false }));
  world.gates = world.level.gates.map((_, index) => ({ defIndex: index, open: false }));
  world.beams = world.level.beams.map((_, index) => ({
    defIndex: index,
    shadowed: false,
    hitsLive: false,
  }));
}

/** 整关重开（回声也清空） */
export function resetLevel(world: World): void {
  world.echoes = [];
  world.loopsUsed = 0;
  world.echoesSpawnedTotal = 0;
  world.failed = false;
  world.time = 0;
  resetLoop(world);
}

/** 本轮结束：把记录封成回声（若还有额度），随后回起点 */
export function sealEcho(world: World, reason: SimEventName): EchoTrack | null {
  let track: EchoTrack | null = null;
  if (world.echoes.length < world.level.maxEchoes) {
    track = {
      id: world.echoesSpawnedTotal,
      levelIndex: world.levelIndex,
      frames: world.recording.map((frame) => ({ bits: frame.bits })),
      cursor: 0,
      // 回声色相从洋红往紫/蓝走，避开真人的青色，保证第一眼能分清"现在"与"过去"
      hue: (ECHO_HUE_START - world.echoesSpawnedTotal * ECHO_HUE_STEP + 720) % 360,
      body: { x: world.level.spawn.x, y: world.level.spawn.y, vx: 0, vy: 0 },
      settled: false,
    };
    world.echoes.push(track);
    world.echoesSpawnedTotal += 1;
  } else {
    world.failed = true;
  }
  world.loopsUsed += 1;
  if (track) {
    world.events.push({
      name: 'echoSpawn',
      x: track.body.x,
      y: track.body.y,
      value: track.hue / 360,
    });
  }
  world.events.push({
    name: reason,
    x: world.player.x,
    y: world.player.y,
    value: track ? track.hue / 360 : 1,
  });
  return track;
}

export function bodiesOf(world: World): Body[] {
  return [world.player, ...world.echoes.map((echo) => echo.body)];
}

export const RADII = {
  player: PLAYER_RADIUS,
  echo: ECHO_RADIUS,
  hunter: HUNTER_RADIUS,
  plate: PLATE_RADIUS,
  exit: EXIT_RADIUS,
  beam: BEAM_THICKNESS,
} as const;
