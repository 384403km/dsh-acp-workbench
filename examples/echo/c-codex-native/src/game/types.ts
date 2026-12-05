export const WORLD_WIDTH = 960
export const WORLD_HEIGHT = 540
export const STEP_HZ = 60
export const LOOP_TICKS = 480

export interface Point { x: number; y: number }
export type Direction = 'up' | 'down' | 'left' | 'right'
export interface Rect extends Point { w: number; h: number }
export interface Receiver extends Point { id: string; radius: number }
export interface Level {
  name: string
  subtitle: string
  objective: string
  spawn: Point
  startAim: Direction
  walls: readonly Rect[]
  hazards: readonly Rect[]
  receivers: readonly Receiver[]
  gate: Rect
  exit: Rect
  chargeTicks: number
  echoLimit: number
  markers?: readonly { x: number; y: number; text: string }[]
}

export interface Frame extends Point { aim: Direction; pulse: boolean }
export interface Player extends Point { previous: Point; vx: number; vy: number; aim: Direction }
export interface Echo {
  frames: readonly Frame[]
  current: Frame
  previous: Frame
}
export interface Beam {
  from: Point
  to: Point
  voice: 'live' | 'echo'
  ttl: number
}
export type GameEventType = 'pulse' | 'hit' | 'seal' | 'seal-empty' | 'seal-full' | 'gate' | 'fail' | 'win' | 'wrap'
export interface GameEvent {
  type: GameEventType
  at?: Point
  voice?: 'live' | 'echo'
}
export interface GameInput {
  x: number
  y: number
  aim?: Direction
  pulse?: boolean
  seal?: boolean
}
export interface GameState {
  level: Level
  player: Player
  echoes: Echo[]
  take: Frame[]
  tick: number
  elapsedTicks: number
  cycle: number
  sealedCount: number
  pulseCount: number
  charges: number[]
  chargeOwners: (number | null)[]
  gateOpen: boolean
  phase: 'playing' | 'failed' | 'won'
  beams: Beam[]
  events: GameEvent[]
}
