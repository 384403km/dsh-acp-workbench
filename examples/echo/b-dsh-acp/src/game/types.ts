/**
 * ECHO / 回声 —— 纯逻辑类型（无 DOM / 无 Canvas 依赖）
 * 渲染、音效、UI 只允许读这些结构，不允许改。
 */

export interface Vec2 {
  x: number;
  y: number;
}

export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** 每固定步一帧的输入记录。bits 用 INPUT 位组合。 */
export interface InputFrame {
  bits: number;
}

/** 一段被录下来的"过去"：按帧回放即可得到完全相同的轨迹。 */
export interface EchoTrack {
  id: number;
  /** 录制时使用的关卡序号（用于归因/调试） */
  levelIndex: number;
  frames: InputFrame[];
  /** 播放到第几帧（0..frames.length-1）；播完后停在末帧保持不动 */
  cursor: number;
  /** 显示用色相（度） */
  hue: number;
  /** 回放中的身体 */
  body: Body;
  /** 该段回声是否已播完（末帧静止，可压机关/诱敌） */
  settled: boolean;
}

export type HunterMode = 'patrol' | 'chase' | 'return';

export interface HunterBody extends Body {
  /** 关卡内定义的序号 */
  defIndex: number;
  /** 巡逻路点下标 */
  waypoint: number;
  mode: HunterMode;
  /** 0..1，看到目标时上升 */
  alert: number;
  /** 迷失目标后的宽限计时 */
  lostFor: number;
  dirX: number;
  dirY: number;
}

export interface PlateState {
  defIndex: number;
  pressed: boolean;
  /** 0..1 视觉脉动由渲染层用 hit 时间推，不参与规则 */
}

export interface GateState {
  defIndex: number;
  open: boolean;
}

export interface BeamState {
  defIndex: number;
  /** 是否被残响遮断（遮断时对真人无效） */
  shadowed: boolean;
  /** 是否命中真人（用于死亡判定与音效） */
  hitsLive: boolean;
}

export type Phase = 'title' | 'playing' | 'levelClear' | 'levelFail' | 'runClear';

export interface HudSnapshot {
  phase: Phase;
  levelIndex: number;
  levelCount: number;
  levelName: string;
  levelHint: string;
  platesHeld: number;
  platesTotal: number;
  echoCount: number;
  maxEchoes: number;
  loopRemaining: number;
  loopSeconds: number;
  loopsUsed: number;
  muted: boolean;
  /** 本局累计用时（秒，向上取整到 0.1） */
  runTime: number;
  /** 关卡结算：用时/回声数/评级 */
  clearRank: string;
  clearTitle: string;
  clearDetail: string;
  /** 全通结算 */
  totalLoops: number;
  totalTimeLabel: string;
  version: string;
}

/* ------------------------------------------------------------------ 关卡数据 */

export interface LevelDef {
  id: string;
  name: string;
  subtitle: string;
  /** 首关提示（一到两句，不用长篇文字） */
  hint: string;
  spawn: Vec2;
  exit: { x: number; y: number };
  plates: { x: number; y: number }[];
  beams: BeamDef[];
  walls: Rect[];
  /** 门：初始关闭；当所属 plates 全部被压住时打开 */
  gates: (Rect & { plateIndexes: number[] })[];
  hunters: HunterDef[];
  /** 本关允许生成的残响总数 */
  maxEchoes: number;
  /** 单次"回声周期"时长（秒） */
  loopSeconds: number;
}

export interface BeamDef {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface HunterDef {
  path: Vec2[];
  /** 可选覆盖：巡逻速度 */
  speed?: number;
}
