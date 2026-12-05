import { describe, expect, it } from 'vitest'
import { createGame, stepGame } from './engine'
import { LOOP_TICKS } from './types'
import type { GameInput, GameState, Level } from './types'

const idle: GameInput = { x: 0, y: 0 }
const seal: GameInput = { ...idle, seal: true }
const left: GameInput = { ...idle, aim: 'left', pulse: true }
const right: GameInput = { ...idle, aim: 'right', pulse: true }
const down: GameInput = { ...idle, aim: 'down', pulse: true }
const moveRight: GameInput = { x: 1, y: 0 }

const level: Level = {
  name: 'Fixture',
  subtitle: '',
  objective: '',
  spawn: { x: 200, y: 100 },
  startAim: 'right',
  walls: [],
  hazards: [],
  receivers: [
    { id: 'left', x: 100, y: 100, radius: 10 },
    { id: 'right', x: 290, y: 100, radius: 10 },
  ],
  gate: { x: 400, y: 0, w: 8, h: 540 },
  exit: { x: 480, y: 64, w: 32, h: 72 },
  chargeTicks: 4,
  echoLimit: 1,
}

function advance(state: GameState, count: number, input = idle) {
  for (let i = 0; i < count; i += 1) stepGame(state, input)
}

describe('fixed-tick recording and playback', () => {
  it('copies movement, facing and pulse edges on their original ticks and pads with stillness', () => {
    const game = createGame(level)
    stepGame(game, { x: 1, y: -1 })
    stepGame(game, { x: 0, y: -1, pulse: true })
    stepGame(game, { x: -1, y: 0 })
    stepGame(game, idle)
    const recorded = game.take.map(frame => ({ ...frame }))

    stepGame(game, seal)
    expect(game.events).toEqual([{ type: 'seal', at: { x: recorded[3].x, y: recorded[3].y } }])
    expect(game).toMatchObject({ tick: 0, cycle: 2, sealedCount: 1, pulseCount: 1, echoes: [{ frames: expect.any(Array) }] })
    expect(game.player).toMatchObject({ ...level.spawn, aim: level.startAim, vx: 0, vy: 0 })
    expect(game.echoes[0].frames.slice(0, recorded.length)).toEqual(recorded)
    expect(game.echoes[0].frames.at(-1)).toEqual({ ...recorded[3], pulse: false })
    expect(game.echoes[0].frames).toHaveLength(LOOP_TICKS)

    for (const [tick, original] of recorded.entries()) {
      stepGame(game, { x: 1, y: 0 })
      expect(game.tick).toBe(tick + 1)
      expect(game.echoes[0].current).toEqual(original)
      expect(game.events.some(event => event.type === 'pulse' && event.voice === 'echo')).toBe(original.pulse)
      if (original.pulse) {
        const [beam] = game.beams
        expect(beam).toMatchObject({ from: { x: original.x, y: original.y }, voice: 'echo' })
        expect(beam.to).toEqual({ x: original.x, y: 0 })
      }
    }
    advance(game, LOOP_TICKS - recorded.length)
    expect(game.echoes[0].current).toEqual({ ...recorded[3], pulse: false })
    stepGame(game, idle)
    expect(game.echoes[0].current).toEqual(recorded[0])
    expect(game.events).toEqual([{ type: 'wrap', at: level.spawn }])
    expect(game.tick).toBe(1)
  })

  it('seals a pulse on the last boundary tick before the current recording wraps', () => {
    const game = createGame(level)
    advance(game, LOOP_TICKS - 1)
    stepGame(game, left)
    expect(game.tick).toBe(LOOP_TICKS)
    stepGame(game, seal)
    expect(game.echoes[0].frames[LOOP_TICKS - 1]).toMatchObject({ aim: 'left', pulse: true })
    advance(game, LOOP_TICKS - 1)
    expect(game.events).toHaveLength(0)
    stepGame(game, idle)
    expect(game.events.map(event => event.type)).toEqual(['pulse', 'hit'])
    expect(game.chargeOwners).toEqual([0, null])
  })

  it('rejects empty and over-capacity takes and continues processing normal movement', () => {
    const game = createGame(level)
    stepGame(game, { ...moveRight, seal: true })
    expect(game.events[0].type).toBe('seal-empty')
    expect(game.player.x).toBeGreaterThan(level.spawn.x)
    stepGame(game, left)
    stepGame(game, seal)
    const firstTake = game.echoes[0].frames
    stepGame(game, right)
    stepGame(game, { ...moveRight, seal: true })
    expect(game.events[0].type).toBe('seal-full')
    expect(game.echoes[0].frames).toBe(firstTake)
    expect(game.tick).toBe(2)
    expect(game.player.x).toBeGreaterThan(level.spawn.x)
  })
})

describe('pulse and receiver rules', () => {
  it('uses the first receiver and stops beams on walls and closed gates', () => {
    const farther = { id: 'farther', x: 350, y: 100, radius: 10 }
    const nearest = createGame({ ...level, receivers: [farther, ...level.receivers] })
    stepGame(nearest, right)
    expect(nearest.charges).toEqual([0, 0, 4])
    expect(nearest.beams[0].to).toEqual({ x: 280, y: 100 })

    const behindWall = createGame({ ...level, walls: [{ x: 245, y: 50, w: 1, h: 120 }] })
    stepGame(behindWall, right)
    expect(behindWall.charges).toEqual([0, 0])
    expect(behindWall.beams[0].to).toEqual({ x: 245, y: 100 })

    const behindGate = createGame({ ...level, receivers: [{ ...farther, x: 450 }] })
    stepGame(behindGate, right)
    expect(behindGate.charges).toEqual([0])
    expect(behindGate.beams[0].to).toEqual({ x: 400, y: 100 })
  })

  it('holds at most one receiver per voice and keeps its charge on a miss', () => {
    const game = createGame(level)
    stepGame(game, left)
    stepGame(game, down)
    expect(game.charges).toEqual([3, 0])
    stepGame(game, right)
    expect(game.charges).toEqual([0, 4])
    expect(game.chargeOwners).toEqual([null, -1])
    expect(game.gateOpen).toBe(false)
  })

  it('does not steal an existing charge and accepts another voice at the expiry tick', () => {
    const game = createGame(level)
    stepGame(game, left)
    stepGame(game, seal)
    stepGame(game, left)
    expect(game.chargeOwners).toEqual([0, null])
    expect(game.events.filter(event => event.type === 'hit').map(event => event.voice)).toEqual(['echo'])
    advance(game, level.chargeTicks - 1)
    expect(game.charges).toEqual([1, 0])
    stepGame(game, left)
    expect(game.chargeOwners).toEqual([-1, null])
    expect(game.charges).toEqual([4, 0])
  })

  it('opens only with overlap and keeps the latch through the next loop', () => {
    const game = createGame(level)
    stepGame(game, left)
    stepGame(game, seal)
    advance(game, level.chargeTicks)
    expect(game.charges).toEqual([1, 0])
    stepGame(game, right)
    expect(game.gateOpen).toBe(false)
    expect(game.chargeOwners).toEqual([null, -1])
    advance(game, LOOP_TICKS - game.tick)
    stepGame(game, right)
    expect(game.gateOpen).toBe(true)
    expect(game.chargeOwners).toEqual([0, -1])
    expect(game.events.map(event => event.type)).toEqual(['wrap', 'pulse', 'hit', 'pulse', 'hit', 'gate'])
    advance(game, LOOP_TICKS)
    expect(game.gateOpen).toBe(true)
    expect(game.charges).toEqual([4, 4])
  })

  it('needs all three independent voices on a three-receiver chord', () => {
    const game = createGame({
      ...level,
      echoLimit: 2,
      receivers: [...level.receivers, { id: 'down', x: 200, y: 200, radius: 10 }],
    })
    stepGame(game, left)
    stepGame(game, seal)
    stepGame(game, right)
    expect(game.gateOpen).toBe(false)
    stepGame(game, seal)
    stepGame(game, down)
    expect(game.chargeOwners).toEqual([0, 1, -1])
    expect(game.gateOpen).toBe(true)
  })
})

describe('room transitions and collision', () => {
  it('blocks against thin solid geometry at max speed and slides along a wall', () => {
    const game = createGame({ ...level, walls: [{ x: 260, y: 0, w: 1, h: 540 }] })
    advance(game, 85, { x: 1, y: 0.2 })
    expect(game.player.x).toBeGreaterThan(247.9)
    expect(game.player.x).toBeLessThanOrEqual(248)
    expect(game.player.y).toBeGreaterThan(150)
    expect(game.player.vx).toBe(0)
  })

  it('keeps the exit inactive behind its solid gate, then can win after a chord', () => {
    const game = createGame(level)
    advance(game, 95, moveRight)
    expect(game.player.x).toBeLessThanOrEqual(388)
    expect(game.phase).toBe('playing')

    const ready = createGame(level)
    stepGame(ready, left)
    stepGame(ready, seal)
    stepGame(ready, right)
    advance(ready, 95, moveRight)
    expect(ready.phase).toBe('won')
    expect(ready.player.x).toBeGreaterThanOrEqual(468)
    const tick = ready.tick
    stepGame(ready, seal)
    expect(ready.tick).toBe(tick)
    expect(ready.events).toHaveLength(0)
  })

  it('seals a new take from an open gate and clears the previous latch and charges', () => {
    const game = createGame({ ...level, echoLimit: 2 })
    stepGame(game, left)
    stepGame(game, seal)
    stepGame(game, right)
    expect(game.gateOpen).toBe(true)
    stepGame(game, seal)
    expect(game.gateOpen).toBe(false)
    expect(game.charges).toEqual([0, 0])
    expect(game.chargeOwners).toEqual([null, null])
    expect(game.beams).toHaveLength(0)
  })

  it('fails on hazard contact and starts the retry and next room from fully fresh state', () => {
    const dangerous = { ...level, hazards: [{ x: 230, y: 74, w: 1, h: 52 }] }
    const game = createGame(dangerous)
    stepGame(game, left)
    stepGame(game, seal)
    stepGame(game, right)
    for (let i = 0; i < 20 && game.phase === 'playing'; i += 1) stepGame(game, { ...moveRight, pulse: true })
    expect(game.phase).toBe('failed')
    expect(game.events[game.events.length - 1].type).toBe('fail')
    expect(game.take.at(-1)?.pulse).toBe(false)
    expect(game.gateOpen).toBe(true)
    const failedTick = game.tick
    stepGame(game, right)
    expect(game.tick).toBe(failedTick)

    const retry = createGame(dangerous)
    const next = { ...level, spawn: { x: 30, y: 210 }, receivers: [] }
    const nextGame = createGame(next)
    for (const fresh of [retry, nextGame]) {
      expect(fresh).toMatchObject({
        phase: 'playing', gateOpen: false, tick: 0, elapsedTicks: 0, cycle: 1,
        sealedCount: 0, pulseCount: 0, take: [], echoes: [], events: [], beams: [],
      })
      expect(fresh.player).toMatchObject({ ...fresh.level.spawn, previous: fresh.level.spawn, vx: 0, vy: 0 })
      expect(fresh.charges).toEqual(fresh.level.receivers.map(() => 0))
      expect(fresh.chargeOwners).toEqual(fresh.level.receivers.map(() => null))
    }
  })
})
