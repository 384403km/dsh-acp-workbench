import type { Direction, GameEvent, Point, Puzzle, World } from './types'

export const TAPE_MAX = 40
export const PULSE_MS = 150
export const HAZARD_PERIOD = 12
export const HAZARD_ACTIVE_AT = 8

const offsets: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
}

const plateLocations = new WeakMap<Puzzle, ReadonlyMap<string, readonly Point[]>>()

function tileAt(level: Puzzle, point: Point): string {
  return level.rows[point.y]?.[point.x] ?? '#'
}

function equals(a: Point, b: Point | null): boolean {
  return b !== null && a.x === b.x && a.y === b.y
}

function platesFor(level: Puzzle): ReadonlyMap<string, readonly Point[]> {
  const cached = plateLocations.get(level)
  if (cached) return cached
  const result = new Map<string, Point[]>()
  level.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const code = row[x]
      if (!'abc'.includes(code)) continue
      const positions = result.get(code) ?? []
      positions.push({ x, y })
      result.set(code, positions)
    }
  })
  plateLocations.set(level, result)
  return result
}

function updateDoors(world: World) {
  const active = new Set<string>()
  const open = new Set<string>()
  for (const [code, plates] of platesFor(world.level)) {
    const occupied = plates.filter(point => equals(point, world.player) || equals(point, world.echo)).length
    if (occupied > 0) active.add(code)
    if (occupied === plates.length) open.add(code.toUpperCase())
  }
  world.activePlates = active
  world.openDoors = open
}

export function createWorld(level: Puzzle): World {
  const world: World = {
    level,
    player: level.start,
    previousPlayer: level.start,
    echo: null,
    previousEcho: null,
    phase: 'idle',
    tape: [],
    cursor: 0,
    openDoors: new Set(),
    activePlates: new Set(),
    time: 0,
    moves: 0,
    status: 'playing',
    hazardsOn: false,
  }
  updateDoors(world)
  return world
}

export function restartWorld(world: World, level: Puzzle = world.level): void {
  Object.assign(world, createWorld(level))
}

function rewind(world: World, echo: Point | null): void {
  world.player = world.level.start
  world.previousPlayer = world.player
  world.echo = echo
  world.previousEcho = echo
  world.cursor = 0
  world.time = 0
  world.hazardsOn = false
  updateDoors(world)
}

function commitTape(world: World): GameEvent[] {
  world.phase = 'replaying'
  rewind(world, world.tape[0])
  return ['rewind']
}

function tapeHasMovement(world: World): boolean {
  return world.tape.some(point => !equals(point, world.level.start))
}

export function toggleEcho(world: World): GameEvent[] {
  if (world.status !== 'playing') return []
  if (world.phase === 'recording') return tapeHasMovement(world) ? commitTape(world) : []
  world.phase = 'recording'
  world.tape = [world.level.start]
  rewind(world, null)
  return ['record']
}

export function pulse(world: World, direction?: Direction): GameEvent[] {
  if (world.status !== 'playing') return []

  world.time++
  world.hazardsOn = world.time % HAZARD_PERIOD >= HAZARD_ACTIVE_AT
  world.previousPlayer = world.player
  world.previousEcho = world.echo

  const events: GameEvent[] = []
  const previouslyOpen = world.openDoors
  if (world.phase === 'replaying') {
    world.cursor++
    world.echo = world.tape[world.cursor]
    if (world.cursor === world.tape.length - 1) world.phase = 'holding'
    updateDoors(world)
  }
  const openBeforeMove = world.openDoors

  if (direction) {
    const offset = offsets[direction]
    const next = { x: world.player.x + offset.x, y: world.player.y + offset.y }
    const tile = tileAt(world.level, next)
    if (tile === '#' || ('ABC'.includes(tile) && !openBeforeMove.has(tile))) {
      events.push('bump')
    } else {
      world.player = next
      world.moves++
      events.push('step')
      updateDoors(world)
    }
  }

  const openedThisPulse = [...openBeforeMove, ...world.openDoors].some(gate => !previouslyOpen.has(gate))
  if (openedThisPulse) events.push('plate')

  // Tape entries are resolved positions, including an unchanged position on a wall hit or a wait.
  if (world.phase === 'recording') world.tape.push(world.player)
  const tile = tileAt(world.level, world.player)
  if (tile === '!' || (tile === '~' && world.hazardsOn)) {
    world.status = 'lost'
    events.push('fail')
  } else if (tile === 'X') {
    world.status = 'cleared'
    events.push('clear')
  } else if (world.phase === 'recording' && world.tape.length > TAPE_MAX) {
    if (tapeHasMovement(world)) events.push('full', ...commitTape(world))
    else world.tape = [world.level.start]
  }
  return events
}
