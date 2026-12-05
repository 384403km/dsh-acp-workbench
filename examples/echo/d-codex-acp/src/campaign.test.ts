import { expect, it } from 'vitest'
import { createWorld, HAZARD_PERIOD, pulse, toggleEcho } from './engine'
import { levels } from './levels'
import type { Direction, Puzzle, World } from './types'

const direction: Partial<Record<string, Direction>> = { U: 'up', D: 'down', L: 'left', R: 'right' }
const allowedInputs = [undefined, ...Object.values(direction)]

function canExitAlone(level: Puzzle): boolean {
  const queue = [createWorld(level)]
  const visited = new Set<string>()
  for (let index = 0; index < queue.length; index++) {
    const world = queue[index]
    const key = `${world.player.x},${world.player.y},${world.time % HAZARD_PERIOD}`
    if (visited.has(key)) continue
    visited.add(key)
    for (const input of allowedInputs) {
      const candidate = { ...world }
      pulse(candidate, input)
      if (candidate.status === 'cleared') return true
      if (candidate.status === 'playing') queue.push(candidate)
    }
  }
  return false
}

function play(world: World, trace: string): void {
  for (const key of trace) pulse(world, direction[key])
}

const routes = [
  { index: 0, recorded: 'UURRUUUL', live: 'RRRRUURRRRUUU' },
  { index: 1, recorded: 'UUUR......RRDDDDDL', live: 'RRRRRRRR.........UUU' },
  { index: 2, recorded: 'UUURRRR......DDDDDD', live: 'RRRR..RRR.........RRR' },
  { index: 3, recorded: 'RRRR...............DDLL', live: 'DDDDDDR....RRRRRRRRRUUUUUULLL' },
]

it.each(routes)('campaign room $index needs a playable echo', ({ index, recorded, live }) => {
  const world = createWorld(levels[index])
  expect(canExitAlone(world.level)).toBe(false)
  toggleEcho(world)
  play(world, recorded)
  expect(world.status).toBe('playing')
  toggleEcho(world)
  expect(world.phase).toBe('replaying')
  play(world, live)
  expect(world.status).toBe('cleared')
})
