export type Point = Readonly<{ x: number; y: number }>
export type Direction = 'up' | 'down' | 'left' | 'right'
export type Phase = 'idle' | 'recording' | 'replaying' | 'holding'
export type Stage = 'playing' | 'lost' | 'cleared'
export type Screen = 'title' | Stage | 'won'

export interface Puzzle {
  name: string
  objective: string
  hint: string
  rows: readonly string[]
  width: number
  height: number
  start: Point
  exit: Point
}

export interface World {
  level: Puzzle
  player: Point
  previousPlayer: Point
  echo: Point | null
  previousEcho: Point | null
  phase: Phase
  tape: Point[]
  cursor: number
  openDoors: ReadonlySet<string>
  activePlates: ReadonlySet<string>
  time: number
  moves: number
  status: Stage
  hazardsOn: boolean
}

export type GameEvent = 'step' | 'bump' | 'record' | 'rewind' | 'plate' | 'clear' | 'fail' | 'restart' | 'start' | 'full'

export interface Hud {
  status: Screen
  levelIndex: number
  levelCount: number
  name: string
  objective: string
  hint: string
  phase: Phase
  tape: number
  tapeMax: number
  progress: number
  muted: boolean
  moves: number
  totalMoves: number
  attempts: number
}
