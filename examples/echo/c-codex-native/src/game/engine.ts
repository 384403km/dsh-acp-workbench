import { LOOP_TICKS, STEP_HZ, WORLD_HEIGHT, WORLD_WIDTH } from './types'
import type { Direction, Frame, GameInput, GameState, Level, Player, Point, Receiver, Rect } from './types'

const PLAYER_RADIUS = 12
const MAX_SPEED = 228
const ACCELERATION = 1800
const DECELERATION = 2340
const BEAM_LIFETIME = 14
const LIVE_VOICE = -1

const directions: Record<Direction, Point> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
}

function initialFrame(level: Level): Frame {
  return { ...level.spawn, aim: level.startAim, pulse: false }
}

function initialPlayer(level: Level): Player {
  return { ...level.spawn, previous: { ...level.spawn }, aim: level.startAim, vx: 0, vy: 0 }
}

export function createGame(level: Level): GameState {
  return {
    level,
    player: initialPlayer(level),
    echoes: [],
    take: [],
    tick: 0,
    elapsedTicks: 0,
    cycle: 1,
    sealedCount: 0,
    pulseCount: 0,
    charges: level.receivers.map(() => 0),
    chargeOwners: level.receivers.map(() => null),
    gateOpen: false,
    phase: 'playing',
    beams: [],
    events: [],
  }
}

function rewind(state: GameState) {
  state.player = initialPlayer(state.level)
  state.take = []
  state.tick = 0
  state.cycle += 1
  state.beams = []
  if (!state.gateOpen) {
    state.charges.fill(0)
    state.chargeOwners.fill(null)
  }
  for (const echo of state.echoes) {
    echo.current = initialFrame(state.level)
    echo.previous = echo.current
  }
}

function sealTake(state: GameState): boolean {
  const at = { x: state.player.x, y: state.player.y }
  if (state.echoes.length >= state.level.echoLimit) {
    state.events.push({ type: 'seal-full', at })
    return false
  }
  if (!state.take.some(frame => frame.pulse)) {
    state.events.push({ type: 'seal-empty', at })
    return false
  }

  const ending = state.take[state.take.length - 1]
  const rest = { ...ending, pulse: false }
  const frames = Array.from({ length: LOOP_TICKS }, (_, tick) => ({ ...(state.take[tick] ?? rest) }))
  const origin = initialFrame(state.level)
  state.echoes.push({ frames, current: origin, previous: origin })
  state.sealedCount += 1
  state.gateOpen = false
  rewind(state)
  state.events.push({ type: 'seal', at })
  return true
}

function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(high, value))
}

function touchesRect(x: number, y: number, rect: Rect): boolean {
  const dx = x - clamp(x, rect.x, rect.x + rect.w)
  const dy = y - clamp(y, rect.y, rect.y + rect.h)
  return dx * dx + dy * dy < PLAYER_RADIUS * PLAYER_RADIUS
}

function blocked(state: GameState, x: number, y: number): boolean {
  return (!state.gateOpen && touchesRect(x, y, state.level.gate)) ||
    state.level.walls.some(wall => touchesRect(x, y, wall))
}

function moveAxis(state: GameState, axis: 'x' | 'y', velocity: 'vx' | 'vy', limit: number) {
  const player = state.player
  const old = player[axis]
  const desired = old + player[velocity] / STEP_HZ
  const target = clamp(desired, PLAYER_RADIUS, limit - PLAYER_RADIUS)
  if (desired !== target) player[velocity] = 0
  if (old === target) return

  const collidesAt = (value: number) => axis === 'x'
    ? blocked(state, value, player.y)
    : blocked(state, player.x, value)

  if (!collidesAt(target)) {
    player[axis] = target
    return
  }

  // Stop just before the surface so the other axis can still slide along it.
  let free = old
  let obstructed = target
  for (let i = 0; i < 8; i += 1) {
    const midpoint = (free + obstructed) / 2
    if (collidesAt(midpoint)) obstructed = midpoint
    else free = midpoint
  }
  player[axis] = free
  player[velocity] = 0
}

function movePlayer(state: GameState, input: GameInput) {
  const player = state.player
  const length = Math.hypot(input.x, input.y)
  const scale = MAX_SPEED / Math.max(1, length)
  const dx = input.x * scale - player.vx
  const dy = input.y * scale - player.vy
  const change = Math.hypot(dx, dy)
  const limit = (length > 0 ? ACCELERATION : DECELERATION) / STEP_HZ
  const fraction = change > limit ? limit / change : 1
  player.previous = { x: player.x, y: player.y }
  player.vx += dx * fraction
  player.vy += dy * fraction

  if (input.aim) player.aim = input.aim
  else if (length > 0) {
    const horizontal = Math.abs(input.x) > Math.abs(input.y) ||
      (Math.abs(input.x) === Math.abs(input.y) && directions[player.aim].x !== 0)
    if (horizontal) player.aim = input.x > 0 ? 'right' : 'left'
    else player.aim = input.y > 0 ? 'down' : 'up'
  }

  moveAxis(state, 'x', 'vx', WORLD_WIDTH)
  moveAxis(state, 'y', 'vy', WORLD_HEIGHT)
}

function rectDistance(origin: Point, direction: Point, rect: Rect): number {
  if (direction.x !== 0) {
    if (origin.y < rect.y || origin.y > rect.y + rect.h) return Infinity
    if (direction.x > 0 && origin.x <= rect.x + rect.w) return Math.max(0, rect.x - origin.x)
    if (direction.x < 0 && origin.x >= rect.x) return Math.max(0, origin.x - rect.x - rect.w)
  } else {
    if (origin.x < rect.x || origin.x > rect.x + rect.w) return Infinity
    if (direction.y > 0 && origin.y <= rect.y + rect.h) return Math.max(0, rect.y - origin.y)
    if (direction.y < 0 && origin.y >= rect.y) return Math.max(0, origin.y - rect.y - rect.h)
  }
  return Infinity
}

function receiverDistance(origin: Point, direction: Point, receiver: Receiver): number {
  const dx = receiver.x - origin.x
  const dy = receiver.y - origin.y
  const projection = dx * direction.x + dy * direction.y
  const perpendicular = dx * direction.y - dy * direction.x
  const chordSquared = receiver.radius * receiver.radius - perpendicular * perpendicular
  if (chordSquared < 0) return Infinity
  const halfChord = Math.sqrt(chordSquared)
  return projection + halfChord >= 0 ? Math.max(0, projection - halfChord) : Infinity
}

function chargeReceiver(state: GameState, receiverIndex: number, voiceId: number) {
  const owner = state.chargeOwners[receiverIndex]
  // Two voices can intersect the same receiver. Keep its original voice until it loses charge.
  if (owner !== null && owner !== voiceId) return

  const previous = state.chargeOwners.indexOf(voiceId)
  if (previous >= 0 && previous !== receiverIndex) {
    state.charges[previous] = 0
    state.chargeOwners[previous] = null
  }
  state.charges[receiverIndex] = state.level.chargeTicks
  state.chargeOwners[receiverIndex] = voiceId
  const receiver = state.level.receivers[receiverIndex]
  state.events.push({
    type: 'hit',
    at: { x: receiver.x, y: receiver.y },
    voice: voiceId === LIVE_VOICE ? 'live' : 'echo',
  })
}

function emitPulse(state: GameState, frame: Frame, voiceId: number) {
  const from = { x: frame.x, y: frame.y }
  const direction = directions[frame.aim]
  const voice = voiceId === LIVE_VOICE ? 'live' : 'echo'
  let distance = direction.x > 0 ? WORLD_WIDTH - frame.x : frame.x
  if (direction.y !== 0) distance = direction.y > 0 ? WORLD_HEIGHT - frame.y : frame.y
  for (const wall of state.level.walls) distance = Math.min(distance, rectDistance(from, direction, wall))
  if (!state.gateOpen) distance = Math.min(distance, rectDistance(from, direction, state.level.gate))

  let target = -1
  for (const [index, receiver] of state.level.receivers.entries()) {
    const intersection = receiverDistance(from, direction, receiver)
    if (intersection < distance) {
      distance = intersection
      target = index
    }
  }

  state.beams.push({
    from,
    to: { x: from.x + direction.x * distance, y: from.y + direction.y * distance },
    voice,
    ttl: BEAM_LIFETIME,
  })
  state.events.push({ type: 'pulse', at: from, voice })
  if (target >= 0) chargeReceiver(state, target, voiceId)
}

function expireCharges(state: GameState) {
  if (state.gateOpen) return
  for (const [index, charge] of state.charges.entries()) {
    if (charge > 0) state.charges[index] = charge - 1
    if (state.charges[index] === 0) state.chargeOwners[index] = null
  }
}

export function stepGame(state: GameState, input: GameInput): void {
  state.events = []
  if (state.phase !== 'playing') return
  state.elapsedTicks += 1

  if (input.seal && sealTake(state)) return
  if (state.tick === LOOP_TICKS) {
    rewind(state)
    state.events.push({ type: 'wrap', at: { ...state.level.spawn } })
  }

  for (const beam of state.beams) beam.ttl -= 1
  state.beams = state.beams.filter(beam => beam.ttl > 0)
  expireCharges(state)
  movePlayer(state, input)

  for (const [index, echo] of state.echoes.entries()) {
    echo.previous = echo.current
    echo.current = echo.frames[state.tick]
    if (echo.current.pulse) emitPulse(state, echo.current, index)
  }

  const { x, y, aim } = state.player
  const hazardous = state.level.hazards.some(hazard => touchesRect(x, y, hazard))
  const frame = { x, y, aim, pulse: Boolean(input.pulse) && !hazardous }
  state.take.push(frame)
  state.tick += 1

  if (hazardous) {
    state.phase = 'failed'
    state.events.push({ type: 'fail', at: { x, y } })
    return
  }

  if (frame.pulse) {
    state.pulseCount += 1
    emitPulse(state, frame, LIVE_VOICE)
  }

  if (!state.gateOpen && state.charges.length > 0 && state.charges.every(charge => charge > 0)) {
    state.gateOpen = true
    const { x: gx, y: gy, w, h } = state.level.gate
    state.events.push({ type: 'gate', at: { x: gx + w / 2, y: gy + h / 2 } })
  }

  if (state.gateOpen && touchesRect(x, y, state.level.exit)) {
    state.phase = 'won'
    state.events.push({ type: 'win', at: { x, y } })
  }
}
