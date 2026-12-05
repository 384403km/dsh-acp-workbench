import { describe, expect, it } from 'vitest'
import { createWorld, pulse, restartWorld, toggleEcho } from './engine'
import { levels, parseLevel } from './levels'
import type { Direction, Point, Puzzle, World } from './types'

// Contract-only suite: every map uses documented tiles exclusively
// (S X # a/b/c A/B/C ~ !), so no assumption about floor glyphs is made.

const pt = (x: number, y: number): Point => ({ x, y })

function makeLevel(rows: readonly string[]): Puzzle {
  const width = rows[0].length
  // Tests without a reachable goal still use the production map validator.
  const withExit = rows.some(row => row.includes('X'))
    ? rows
    : [...rows, '#'.repeat(width), 'X'.padEnd(width, '#')]
  return parseLevel('test-level', 'test-objective', 'test-hint', withExit)
}

const expectAt = (p: Point, x: number, y: number): void => {
  expect(p).toEqual(pt(x, y))
}

const idles = (world: World, n: number): void => {
  for (let i = 0; i < n; i += 1) pulse(world)
}

describe('parseLevel and levels export', () => {
  it('parses name/objective/hint, dimensions, S and X positions', () => {
    const puzzle = parseLevel('n1', 'o1', 'h1', ['#X#', '#S#'])
    expect(puzzle.name).toBe('n1')
    expect(puzzle.objective).toBe('o1')
    expect(puzzle.hint).toBe('h1')
    expect(puzzle.width).toBe(3)
    expect(puzzle.height).toBe(2)
    expectAt(puzzle.start, 1, 1)
    expectAt(puzzle.exit, 1, 0)
    expect(puzzle.rows).toEqual(['#X#', '#S#'])
  })

  it('parses a single-row map', () => {
    const puzzle = makeLevel(['S~X'])
    expect(puzzle.width).toBe(3)
    expect(puzzle.height).toBe(1)
    expectAt(puzzle.start, 0, 0)
    expectAt(puzzle.exit, 2, 0)
  })

  it('exports a non-empty levels array whose S/X markers match start/exit', () => {
    expect(Array.isArray(levels)).toBe(true)
    expect(levels.length).toBeGreaterThan(0)
    for (const level of levels) {
      expect(level.rows.length).toBeGreaterThan(0)
      expect(level.width).toBeGreaterThan(0)
      expect(level.height).toBe(level.rows.length)
      expect(typeof level.name).toBe('string')
      expect(level.rows[level.start.y][level.start.x]).toBe('S')
      expect(level.rows[level.exit.y][level.exit.x]).toBe('X')
    }
  })
})

describe('createWorld initial state', () => {
  it('starts idle at S with empty tape, no echo, zeroed timers and doors', () => {
    const puzzle = makeLevel(['SaA'])
    const world = createWorld(puzzle)
    expect(world.level).toBe(puzzle)
    expectAt(world.player, 0, 0)
    expect(world.previousPlayer).toEqual(world.player)
    expect(world.echo).toBeNull()
    expect(world.previousEcho).toBeNull()
    expect(world.phase).toBe('idle')
    expect(world.tape).toEqual([])
    expect(world.cursor).toBe(0)
    expect(world.openDoors.size).toBe(0)
    expect(world.activePlates.size).toBe(0)
    expect(world.time).toBe(0)
    expect(world.moves).toBe(0)
    expect(world.status).toBe('playing')
    expect(world.hazardsOn).toBe(false)
  })
})

describe('pulse: live movement, walls, timers', () => {
  it('steps the live player, tracks previousPlayer, moves and time', () => {
    const world = createWorld(makeLevel(['SaA']))
    const events = pulse(world, 'right')
    expect(Array.isArray(events)).toBe(true)
    expect(events).toContain('step')
    expectAt(world.player, 1, 0)
    expectAt(world.previousPlayer, 0, 0)
    expect(world.moves).toBe(1)
    expect(world.time).toBe(1)
    expect(world.phase).toBe('idle')

    pulse(world, 'right')
    expectAt(world.player, 2, 0)
    expect(world.moves).toBe(2)
    expect(world.time).toBe(2)
  })

  it('idle pulse (no direction) advances time but not position or moves', () => {
    const world = createWorld(makeLevel(['SaA']))
    pulse(world, 'right')
    const events = pulse(world)
    expectAt(world.player, 1, 0)
    expect(world.moves).toBe(1)
    expect(world.time).toBe(2)
    expect(events).not.toContain('step')
  })

  it('bumps on walls in all four directions without moving or counting moves', () => {
    const world = createWorld(makeLevel(['###', '#S#', '###']))
    const dirs: Direction[] = ['up', 'down', 'left', 'right']
    dirs.forEach((dir, i) => {
      const events = pulse(world, dir)
      expect(events).toContain('bump')
      expect(events).not.toContain('step')
      expectAt(world.player, 1, 1)
      expectAt(world.previousPlayer, 1, 1)
      expect(world.moves).toBe(0)
      expect(world.time).toBe(i + 1)
      expect(world.status).toBe('playing')
    })
  })
})

describe('toggleEcho: recording lifecycle', () => {
  it('E from idle starts a fresh recording at S with time=0 and tape=[S]', () => {
    const world = createWorld(makeLevel(['SaA']))
    pulse(world, 'right')
    expect(world.openDoors.has('A')).toBe(true)

    const events = toggleEcho(world)
    expect(Array.isArray(events)).toBe(true)
    expect(world.phase).toBe('recording')
    expectAt(world.player, 0, 0)
    expect(world.echo).toBeNull()
    expect(world.time).toBe(0)
    expect(world.tape).toEqual([pt(0, 0)])
    expect(world.cursor).toBe(0)
    expect(world.openDoors.size).toBe(0)
  })

  it('E from idle without prior movement also starts recording', () => {
    const world = createWorld(makeLevel(['SaA']))
    toggleEcho(world)
    expect(world.phase).toBe('recording')
    expect(world.tape).toEqual([pt(0, 0)])
    expect(world.time).toBe(0)
    expect(world.echo).toBeNull()
  })

  it('stationary tape ignores commit; later movement makes E commit exactly', () => {
    const world = createWorld(makeLevel(['SaA']))
    toggleEcho(world)
    idles(world, 3)
    expect(world.tape).toEqual([pt(0, 0), pt(0, 0), pt(0, 0), pt(0, 0)])

    toggleEcho(world)
    expect(world.phase).toBe('recording')
    expect(world.echo).toBeNull()
    expectAt(world.player, 0, 0)

    pulse(world, 'right')
    toggleEcho(world)
    expect(world.phase).toBe('replaying')
    expectAt(world.player, 0, 0)
    expectAt(world.echo!, 0, 0)
    expect(world.time).toBe(0)
    expect(world.cursor).toBe(0)
    expect(world.tape).toEqual([
      pt(0, 0), pt(0, 0), pt(0, 0), pt(0, 0), pt(1, 0),
    ])

    idles(world, 3)
    expectAt(world.echo!, 0, 0)
    expect(world.phase).toBe('replaying')
    expect(world.cursor).toBe(3)
    pulse(world)
    expectAt(world.echo!, 1, 0)
    expect(world.phase).toBe('holding')
    expect(world.cursor).toBe(4)
    expect(world.time).toBe(4)
  })

  it('E from replaying aborts the replay and starts fresh at S', () => {
    const world = createWorld(makeLevel(['SaA']))
    toggleEcho(world)
    pulse(world, 'right')
    pulse(world, 'left')
    toggleEcho(world)
    pulse(world)
    expect(world.phase).toBe('replaying')
    expectAt(world.echo!, 1, 0)

    toggleEcho(world)
    expect(world.phase).toBe('recording')
    expectAt(world.player, 0, 0)
    expect(world.echo).toBeNull()
    expect(world.time).toBe(0)
    expect(world.tape).toEqual([pt(0, 0)])
    expect(world.cursor).toBe(0)
    expect(world.openDoors.size).toBe(0)
  })

  it('E from holding starts fresh and clears doors held by the echo', () => {
    const world = createWorld(makeLevel(['SaA']))
    toggleEcho(world)
    pulse(world, 'right')
    toggleEcho(world)
    pulse(world)
    expect(world.phase).toBe('holding')
    expect(world.openDoors.has('A')).toBe(true)

    toggleEcho(world)
    expect(world.phase).toBe('recording')
    expectAt(world.player, 0, 0)
    expect(world.echo).toBeNull()
    expect(world.time).toBe(0)
    expect(world.tape).toEqual([pt(0, 0)])
    expect(world.openDoors.size).toBe(0)
  })
})

describe('commit and exact replay', () => {
  it('records bumps and idles verbatim and replays every recorded position', () => {
    // S(0,0) a(1,0) #(2,0): right=step, right=bump, left=step, idle.
    const world = createWorld(makeLevel(['Sa#']))
    toggleEcho(world)
    pulse(world, 'right')
    pulse(world, 'right')
    pulse(world, 'left')
    pulse(world)
    const recorded = [pt(0, 0), pt(1, 0), pt(1, 0), pt(0, 0), pt(0, 0)]
    expect(world.tape).toEqual(recorded)

    toggleEcho(world)
    expect(world.phase).toBe('replaying')
    expectAt(world.player, 0, 0)
    expectAt(world.echo!, 0, 0)
    expect(world.time).toBe(0)
    expect(world.cursor).toBe(0)
    expect(world.tape).toEqual(recorded)

    const expectedEchoes: Array<[Point, World['phase'], number]> = [
      [pt(1, 0), 'replaying', 1],
      [pt(1, 0), 'replaying', 2],
      [pt(0, 0), 'replaying', 3],
      [pt(0, 0), 'holding', 4],
    ]
    expectedEchoes.forEach(([pos, phase, cursor], i) => {
      const before = world.echo!
      pulse(world)
      expectAt(world.echo!, pos.x, pos.y)
      expect(world.previousEcho).toEqual(before)
      expect(world.phase).toBe(phase)
      expect(world.cursor).toBe(cursor)
      expect(world.time).toBe(i + 1)
    })

    // Final recorded pulse reached: echo stays put on further pulses.
    pulse(world)
    expectAt(world.echo!, 0, 0)
    expect(world.phase).toBe('holding')
    expect(world.time).toBe(5)
  })

  it('live player moves independently while the echo replays', () => {
    // S(0,0) #(1,0) / a(0,1) #(1,1)
    const world = createWorld(makeLevel(['S#', 'a#']))
    toggleEcho(world)
    pulse(world, 'down')
    toggleEcho(world)
    expect(world.tape).toEqual([pt(0, 0), pt(0, 1)])

    const events = pulse(world, 'right')
    expect(events).toContain('bump')
    expectAt(world.player, 0, 0)
    expectAt(world.echo!, 0, 1)
    expect(world.phase).toBe('holding')
    expect(world.openDoors.has('A')).toBe(true)
    expect(world.time).toBe(1)

    pulse(world, 'down')
    expectAt(world.player, 0, 1)
    expectAt(world.previousPlayer, 0, 0)
    expectAt(world.echo!, 0, 1)
    expect(world.time).toBe(2)
  })
})

describe('tape cap: TAPEMAX = 40 pulses', () => {
  it('auto-commits after 40 recorded pulses when there was movement', () => {
    const world = createWorld(makeLevel(['Sa']))
    toggleEcho(world)
    pulse(world, 'right')
    idles(world, 39)
    expect(world.phase).toBe('replaying')
    expectAt(world.player, 0, 0)
    expectAt(world.echo!, 0, 0)
    expect(world.time).toBe(0)
    expect(world.cursor).toBe(0)
    expect(world.tape.length).toBe(41)
    expect(world.tape[0]).toEqual(pt(0, 0))
    expect(world.tape[1]).toEqual(pt(1, 0))
    expect(world.tape[40]).toEqual(pt(1, 0))

    idles(world, 40)
    expectAt(world.echo!, 1, 0)
    expect(world.phase).toBe('holding')
    expect(world.cursor).toBe(40)
    expect(world.time).toBe(40)
    expectAt(world.player, 0, 0)
  })

  it('40 stationary pulses neither auto-commit nor allow E to commit', () => {
    const world = createWorld(makeLevel(['Sa']))
    toggleEcho(world)
    idles(world, 40)
    expect(world.phase).toBe('recording')
    expect(world.echo).toBeNull()
    expectAt(world.player, 0, 0)

    toggleEcho(world)
    expect(world.phase).toBe('recording')
    expect(world.echo).toBeNull()
    pulse(world, 'right')
    toggleEcho(world)
    expect(world.phase).toBe('replaying')
    pulse(world)
    expect(world.echo).toEqual(pt(1, 0))
  })
})

describe('gates and plates', () => {
  it('closed gate bumps; stepping on its plate opens it; leaving closes it (no ghost door)', () => {
    // S(0,0) A(1,0) / a(0,1) #(1,1)
    const world = createWorld(makeLevel(['SA', 'a#']))
    const events = pulse(world, 'right')
    expect(events).toContain('bump')
    expectAt(world.player, 0, 0)
    expect(world.moves).toBe(0)
    expect(world.openDoors.size).toBe(0)

    pulse(world, 'down')
    expectAt(world.player, 0, 1)
    expect(world.openDoors.has('A')).toBe(true)
    expect(world.activePlates.has('a')).toBe(true)

    pulse(world, 'up')
    expectAt(world.player, 0, 0)
    expect(world.openDoors.has('A')).toBe(false)
    expect(world.activePlates.has('a')).toBe(false)

    const again = pulse(world, 'right')
    expect(again).toContain('bump')
    expectAt(world.player, 0, 0)
  })

  it('commit clears doors opened while recording (no ghost door)', () => {
    const world = createWorld(makeLevel(['SaA']))
    toggleEcho(world)
    pulse(world, 'right')
    expect(world.openDoors.has('A')).toBe(true)
    toggleEcho(world)
    expect(world.phase).toBe('replaying')
    expect(world.openDoors.size).toBe(0)
    expect(world.activePlates.size).toBe(0)
  })

  it('echo alone on a plate holds the gate open; live player can pass', () => {
    // S(0,0) a(1,0) A(2,0) X(3,0)
    const world = createWorld(makeLevel(['SaAX']))
    toggleEcho(world)
    pulse(world, 'right')
    toggleEcho(world)

    pulse(world)
    expect(world.phase).toBe('holding')
    expectAt(world.echo!, 1, 0)
    expectAt(world.player, 0, 0)
    expect(world.openDoors.has('A')).toBe(true)
    expect(world.activePlates.has('a')).toBe(true)

    pulse(world, 'right')
    expectAt(world.player, 1, 0)
    pulse(world, 'right')
    expectAt(world.player, 2, 0)
    // Echo still holds the plate, so the gate stays open after the move.
    expect(world.openDoors.has('A')).toBe(true)

    const events = pulse(world, 'right')
    expectAt(world.player, 3, 0)
    expect(world.status).toBe('cleared')
    expect(events).toContain('clear')
  })

  it('paired plates: ALL matching plates must be occupied (player + echo)', () => {
    // a(0,0) A(1,0) / S(0,1) a(1,1) / #(0,2) X(1,2)
    const world = createWorld(makeLevel(['aA', 'Sa', '#X']))
    toggleEcho(world)
    pulse(world, 'up')
    toggleEcho(world)
    expect(world.tape).toEqual([pt(0, 1), pt(0, 0)])

    // Echo on one plate only -> gate stays closed.
    pulse(world)
    expect(world.phase).toBe('holding')
    expectAt(world.echo!, 0, 0)
    expect(world.openDoors.has('A')).toBe(false)

    // Live player occupies the second plate -> gate opens after the move.
    pulse(world, 'right')
    expectAt(world.player, 1, 1)
    expect(world.openDoors.has('A')).toBe(true)

    // Pre-move gate state lets the player enter A; post-move re-eval closes it.
    pulse(world, 'up')
    expectAt(world.player, 1, 0)
    expect(world.openDoors.has('A')).toBe(false)

    pulse(world, 'down')
    expectAt(world.player, 1, 1)
    expect(world.openDoors.has('A')).toBe(true)

    const events = pulse(world, 'down')
    expectAt(world.player, 1, 2)
    expect(world.status).toBe('cleared')
    expect(events).toContain('clear')
  })

  it('replay advances FIRST: echo leaving a plate closes the gate before the live move', () => {
    // a(0,0) A(1,0) / S(0,1) ~(1,1)  (hazard inactive at time <= 3)
    const world = createWorld(makeLevel(['aA', 'S~']))
    toggleEcho(world)
    pulse(world, 'up')
    pulse(world, 'down')
    toggleEcho(world)
    expect(world.tape).toEqual([pt(0, 1), pt(0, 0), pt(0, 1)])

    pulse(world, 'right')
    expectAt(world.player, 1, 1)
    expectAt(world.echo!, 0, 0)
    expect(world.phase).toBe('replaying')
    expect(world.openDoors.has('A')).toBe(true)
    expect(world.status).toBe('playing')

    // Echo steps off the plate on this pulse -> gate closed -> live bump.
    const events = pulse(world, 'up')
    expect(events).toContain('bump')
    expectAt(world.player, 1, 1)
    expectAt(world.echo!, 0, 1)
    expect(world.phase).toBe('holding')
    expect(world.openDoors.has('A')).toBe(false)

    const again = pulse(world, 'up')
    expect(again).toContain('bump')
    expectAt(world.player, 1, 1)
  })

  it('next-echo position opens the gate for the same pulse live move', () => {
    // a(0,0) A(1,0) / S(0,1) ~(1,1)
    const world = createWorld(makeLevel(['aA', 'S~']))
    toggleEcho(world)
    pulse(world, 'up')
    toggleEcho(world)
    expect(world.tape).toEqual([pt(0, 1), pt(0, 0)])

    // Echo arrives on the plate this pulse; gate must already be open for live.
    pulse(world, 'right')
    expectAt(world.echo!, 0, 0)
    expect(world.phase).toBe('holding')
    expectAt(world.player, 1, 1)
    expect(world.openDoors.has('A')).toBe(true)

    pulse(world, 'up')
    expectAt(world.player, 1, 0)
    expect(world.status).toBe('playing')
  })

  it('gate codes are independent: b opens B only, a opens A only', () => {
    // S(0,0) b(1,0) B(2,0) a(3,0) A(4,0) X(5,0)
    const world = createWorld(makeLevel(['SbBaAX']))
    pulse(world, 'right')
    expect(world.openDoors.has('B')).toBe(true)
    expect(world.openDoors.has('A')).toBe(false)
    expect(world.activePlates.has('b')).toBe(true)

    pulse(world, 'right')
    expectAt(world.player, 2, 0)
    expect(world.openDoors.has('B')).toBe(false)

    pulse(world, 'right')
    expectAt(world.player, 3, 0)
    expect(world.openDoors.has('A')).toBe(true)
    expect(world.openDoors.has('B')).toBe(false)

    pulse(world, 'right')
    expectAt(world.player, 4, 0)
    const events = pulse(world, 'right')
    expectAt(world.player, 5, 0)
    expect(world.status).toBe('cleared')
    expect(events).toContain('clear')
  })

  it('c plate opens C gate', () => {
    const world = createWorld(makeLevel(['ScCX']))
    pulse(world, 'right')
    expect(world.openDoors.has('C')).toBe(true)
    pulse(world, 'right')
    expectAt(world.player, 2, 0)
    const events = pulse(world, 'right')
    expect(world.status).toBe('cleared')
    expect(events).toContain('clear')
  })
})

describe('hazards', () => {
  it('hazardsOn follows time % 12 in [8, 11] after each pulse', () => {
    const world = createWorld(makeLevel(['Sa']))
    expect(world.hazardsOn).toBe(false)
    idles(world, 7)
    expect(world.time).toBe(7)
    expect(world.hazardsOn).toBe(false)
    pulse(world)
    expect(world.time).toBe(8)
    expect(world.hazardsOn).toBe(true)
    idles(world, 3)
    expect(world.time).toBe(11)
    expect(world.hazardsOn).toBe(true)
    pulse(world)
    expect(world.time).toBe(12)
    expect(world.hazardsOn).toBe(false)
  })

  it('standing on ~ when it activates kills the live player', () => {
    const world = createWorld(makeLevel(['S~X']))
    pulse(world, 'right')
    expectAt(world.player, 1, 0)
    expect(world.status).toBe('playing')
    idles(world, 6)
    expect(world.time).toBe(7)
    expect(world.status).toBe('playing')
    const events = pulse(world)
    expect(world.time).toBe(8)
    expect(world.hazardsOn).toBe(true)
    expect(world.status).toBe('lost')
    expect(events).toContain('fail')
  })

  it('stepping onto ~ on the pulse it activates kills immediately', () => {
    const world = createWorld(makeLevel(['S~X']))
    idles(world, 7)
    expect(world.status).toBe('playing')
    const events = pulse(world, 'right')
    expect(world.time).toBe(8)
    expect(world.status).toBe('lost')
    expect(events).toContain('fail')
  })

  it('crossing ~ while inactive is safe and reaches X for the clear', () => {
    const world = createWorld(makeLevel(['S~X']))
    pulse(world, 'right')
    expect(world.status).toBe('playing')
    expect(world.hazardsOn).toBe(false)
    const events = pulse(world, 'right')
    expectAt(world.player, 2, 0)
    expect(world.status).toBe('cleared')
    expect(events).toContain('clear')
  })

  it('! kills the live player immediately regardless of the hazard timer', () => {
    const world = createWorld(makeLevel(['S!X']))
    const events = pulse(world, 'right')
    expect(world.time).toBe(1)
    expect(world.hazardsOn).toBe(false)
    expect(world.status).toBe('lost')
    expect(events).toContain('fail')
  })
})

describe('restartWorld', () => {
  it('resets tape/echo/timers/doors/moves/outcome in place', () => {
    const puzzle = makeLevel(['SaA'])
    const world = createWorld(puzzle)
    pulse(world, 'right')
    toggleEcho(world)
    pulse(world, 'right')
    pulse(world, 'left')
    toggleEcho(world)
    pulse(world)
    expect(world.phase).not.toBe('idle')

    const ref = world
    restartWorld(ref)
    expect(ref).toBe(world)
    expect(ref.level).toBe(puzzle)
    expectAt(ref.player, 0, 0)
    expect(ref.echo).toBeNull()
    expect(ref.previousEcho).toBeNull()
    expect(ref.phase).toBe('idle')
    expect(ref.tape).toEqual([])
    expect(ref.cursor).toBe(0)
    expect(ref.openDoors.size).toBe(0)
    expect(ref.activePlates.size).toBe(0)
    expect(ref.time).toBe(0)
    expect(ref.moves).toBe(0)
    expect(ref.status).toBe('playing')
    expect(ref.hazardsOn).toBe(false)
  })

  it('recovers from lost and the level is playable again', () => {
    const world = createWorld(makeLevel(['S!X']))
    pulse(world, 'right')
    expect(world.status).toBe('lost')
    restartWorld(world)
    expect(world.status).toBe('playing')
    expectAt(world.player, 0, 0)
    expect(world.time).toBe(0)
    expect(world.moves).toBe(0)
    pulse(world, 'right')
    expect(world.status).toBe('lost')
  })

  it('recovers from cleared and the level can be cleared again', () => {
    const world = createWorld(makeLevel(['S~X']))
    pulse(world, 'right')
    pulse(world, 'right')
    expect(world.status).toBe('cleared')
    restartWorld(world)
    expect(world.status).toBe('playing')
    expect(world.phase).toBe('idle')
    expect(world.tape).toEqual([])
    pulse(world, 'right')
    const events = pulse(world, 'right')
    expect(world.status).toBe('cleared')
    expect(events).toContain('clear')
  })

  it('accepts an optional new level for a seamless reset', () => {
    const first = makeLevel(['SaA'])
    const second = makeLevel(['S~X'])
    const world = createWorld(first)
    pulse(world, 'right')
    expect(world.openDoors.has('A')).toBe(true)

    restartWorld(world, second)
    expect(world.level).toBe(second)
    expectAt(world.player, 0, 0)
    expect(world.phase).toBe('idle')
    expect(world.echo).toBeNull()
    expect(world.tape).toEqual([])
    expect(world.time).toBe(0)
    expect(world.moves).toBe(0)
    expect(world.status).toBe('playing')
    expect(world.openDoors.size).toBe(0)

    pulse(world, 'right')
    expectAt(world.player, 1, 0)
    expect(world.status).toBe('playing')
    const events = pulse(world, 'right')
    expect(world.status).toBe('cleared')
    expect(events).toContain('clear')
  })
})
