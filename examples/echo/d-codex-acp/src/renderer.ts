import { HAZARD_ACTIVE_AT, HAZARD_PERIOD } from './engine'
import type { GameEvent, Point, Puzzle, World } from './types'

const TILE = 56
const HALF = TILE / 2
const INK = '#142421'
const PAPER = '#f3d7a3'
const LIVE = '#ffb05f'
const ECHO = '#86e9d4'
const RED = '#eb785d'
const CHANNELS = ['#e9c282', '#8fddca', '#c5b6ed']
const GATE_RAILS = [-13, -7, 7, 13]
const DOTTED = [2, 6]
const SOLID: number[] = []

type Context = CanvasRenderingContext2D
type Fixture = { kind: string; x: number; y: number; grid: Point }
type Plate = { name: string; color: string }
type Particle = {
  x: number
  y: number
  speedX: number
  speedY: number
  color: string
  born: number
  duration: number
  size: number
}

function center(coordinate: number) {
  return coordinate * TILE + HALF
}

function circle(ctx: Context, x: number, y: number, radius: number) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
}

function diamond(ctx: Context, x: number, y: number, radius: number) {
  ctx.beginPath()
  ctx.moveTo(x, y - radius)
  ctx.lineTo(x + radius, y)
  ctx.lineTo(x, y + radius)
  ctx.lineTo(x - radius, y)
  ctx.closePath()
}

function buildingCorners(ctx: Context, x: number, y: number, size: number, length: number) {
  ctx.beginPath()
  ctx.moveTo(x, y + length)
  ctx.lineTo(x, y)
  ctx.lineTo(x + length, y)
  ctx.moveTo(x + size - length, y)
  ctx.lineTo(x + size, y)
  ctx.lineTo(x + size, y + length)
  ctx.moveTo(x + size, y + size - length)
  ctx.lineTo(x + size, y + size)
  ctx.lineTo(x + size - length, y + size)
  ctx.moveTo(x + length, y + size)
  ctx.lineTo(x, y + size)
  ctx.lineTo(x, y + size - length)
  ctx.stroke()
}

function prepareBoard(level: Puzzle) {
  const bitmap = document.createElement('canvas')
  const width = level.width * TILE
  const height = level.height * TILE
  bitmap.width = width * 2
  bitmap.height = height * 2
  const ctx = bitmap.getContext('2d')!
  ctx.scale(2, 2)
  const fixtures: Fixture[] = []

  for (let row = 0; row < level.height; row++) {
    for (let col = 0; col < level.width; col++) {
      const kind = level.rows[row]?.[col] ?? '#'
      const x = col * TILE
      const y = row * TILE
      if (kind !== '#' && kind !== ' ' && kind !== '.') {
        fixtures.push({ kind, x: center(col), y: center(row), grid: { x: col, y: row } })
      }

      if (kind === '#') {
        ctx.fillStyle = '#1b302a'
        ctx.fillRect(x, y, TILE, TILE)
        ctx.fillStyle = '#263f35'
        ctx.fillRect(x + 2, y + 2, TILE - 4, TILE - 7)
        ctx.fillStyle = '#355144'
        ctx.fillRect(x + 2, y + 2, TILE - 4, 2)
        ctx.fillStyle = '#162820'
        ctx.fillRect(x + 2, y + TILE - 6, TILE - 4, 4)
        ctx.strokeStyle = '#31483d'
        ctx.beginPath()
        ctx.moveTo(x + 12, y + 27)
        ctx.lineTo(x + 17, y + 22)
        ctx.moveTo(x + 21, y + 28)
        ctx.lineTo(x + 29, y + 20)
        ctx.moveTo(x + 32, y + 25)
        ctx.lineTo(x + 37, y + 20)
        ctx.stroke()
        continue
      }

      ctx.fillStyle = (col + row) % 2 ? '#172c26' : '#182e27'
      ctx.fillRect(x, y, TILE, TILE)
      ctx.strokeStyle = '#2b4035'
      ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1)
      ctx.fillStyle = '#355446'
      ctx.fillRect(x + 4, y + 4, 2, 2)
      ctx.fillRect(x + TILE - 6, y + TILE - 6, 2, 2)
    }
  }

  return { bitmap, width, height, fixtures }
}

function channel(kind: string): Plate {
  const name = kind.toUpperCase()
  return { name, color: CHANNELS[name.charCodeAt(0) - 65] ?? PAPER }
}

function isOccupied(point: Point, world: World): boolean {
  return (point.x === world.player.x && point.y === world.player.y)
    || (point.x === world.echo?.x && point.y === world.echo.y)
}

function drawStart(ctx: Context, x: number, y: number) {
  ctx.strokeStyle = '#5d7767'
  ctx.lineWidth = 1.5
  buildingCorners(ctx, x - 17, y - 17, 34, 7)
  circle(ctx, x, y, 4)
  ctx.stroke()
}

function drawExit(ctx: Context, x: number, y: number, elapsed: number) {
  ctx.fillStyle = '#213f33'
  ctx.fillRect(x - HALF + 1, y - HALF + 1, TILE - 2, TILE - 2)
  ctx.strokeStyle = '#609c7b'
  ctx.lineWidth = 1.5
  buildingCorners(ctx, x - 21, y - 21, 42, 10)
  ctx.globalAlpha = 0.56 + Math.sin(elapsed * 0.0035) * 0.21
  ctx.strokeStyle = ECHO
  circle(ctx, x, y, 13)
  ctx.stroke()
  ctx.globalAlpha = 1
  ctx.fillStyle = '#acf2c1'
  diamond(ctx, x, y, 6)
  ctx.fill()
  ctx.fillRect(x - 1, y - 19, 2, 5)
  ctx.fillRect(x - 1, y + 14, 2, 5)
}

function drawPlate(ctx: Context, fixture: Fixture, active: boolean) {
  const { kind, x, y } = fixture
  const { name, color } = channel(kind)
  ctx.fillStyle = active ? color : '#2a3230'
  ctx.strokeStyle = color
  ctx.lineWidth = 2
  diamond(ctx, x, y, active ? 21 : 19)
  ctx.fill()
  ctx.stroke()
  ctx.font = '700 14px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = active ? INK : color
  ctx.fillText(name, x, y + 0.5)
  ctx.fillStyle = color
  ctx.fillRect(x - 23, y - 1, 3, 2)
  ctx.fillRect(x + 20, y - 1, 3, 2)
}

function drawGate(ctx: Context, fixture: Fixture, open: boolean) {
  const { kind, x, y } = fixture
  const { name, color } = channel(kind)
  ctx.strokeStyle = color
  ctx.fillStyle = '#20392e'
  ctx.fillRect(x - 25, y - 25, 50, 50)
  ctx.lineWidth = 2
  if (open) {
    ctx.globalAlpha = 0.72
    buildingCorners(ctx, x - 23, y - 23, 46, 7)
    ctx.globalAlpha = 1
    ctx.fillStyle = color
    ctx.fillRect(x - 21, y - 5, 3, 10)
    ctx.fillRect(x + 18, y - 5, 3, 10)
    ctx.globalAlpha = 0.55
  } else {
    ctx.fillStyle = '#283731'
    ctx.fillRect(x - 20, y - 20, 40, 40)
    ctx.strokeRect(x - 20, y - 20, 40, 40)
    ctx.globalAlpha = 0.45
    ctx.beginPath()
    for (const rail of GATE_RAILS) {
      ctx.moveTo(x - 18, y + rail)
      ctx.lineTo(x + 18, y + rail)
    }
    ctx.stroke()
    ctx.globalAlpha = 1
    ctx.fillStyle = '#182b24'
    ctx.fillRect(x - 9, y - 11, 18, 22)
  }
  ctx.font = '700 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
  ctx.fillText(name, x, y + 0.5)
  ctx.globalAlpha = 1
}

function drawHazard(ctx: Context, fixture: Fixture, active: boolean, warningBeats: number, elapsed: number) {
  const { x, y } = fixture
  const warning = !active && warningBeats > 0
  const fill = active ? '#452a26' : warning ? '#3a3023' : '#242c26'
  ctx.fillStyle = fill
  ctx.fillRect(x - 26, y - 26, 52, 52)
  ctx.strokeStyle = active ? '#bb5b48' : warning ? '#e3ad56' : '#6f6346'
  ctx.lineWidth = 1.5
  buildingCorners(ctx, x - 24, y - 24, 48, 8)
  if (active) {
    ctx.globalAlpha = 0.28 + Math.sin(elapsed * 0.005) * 0.1
    ctx.beginPath()
    for (let line = -15; line <= 15; line += 10) {
      ctx.moveTo(x + line - 10, y - 10)
      ctx.lineTo(x + line + 10, y + 10)
    }
    ctx.stroke()
    ctx.globalAlpha = 1
  }
  ctx.fillStyle = active ? '#f5a288' : warning ? '#f4c271' : '#a19065'
  ctx.beginPath()
  ctx.moveTo(x, y - 8)
  ctx.lineTo(x + 8, y + 7)
  ctx.lineTo(x - 8, y + 7)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = fill
  ctx.fillRect(x - 1, y - 2, 2, 4)
  ctx.fillRect(x - 1, y + 4, 2, 1.5)
  if (warning) {
    ctx.fillStyle = '#f4c271'
    for (let beat = 0; beat < warningBeats; beat++) {
      ctx.fillRect(x - 9 + beat * 10, y + 14, 8, 3)
    }
  }
}

function drawTrace(ctx: Context, world: World, elapsed: number) {
  if (world.tape.length === 0) return
  const recording = world.phase === 'recording'
  const replaying = world.phase === 'replaying' || world.phase === 'holding'
  if (!recording && !replaying) return

  const first = recording ? 0 : Math.max(0, world.cursor - 10)
  const last = recording ? world.tape.length : Math.min(world.tape.length, world.cursor + 14)
  const start = first === 0 ? world.level.start : world.tape[first - 1]
  ctx.strokeStyle = recording ? LIVE : ECHO
  ctx.fillStyle = recording ? LIVE : ECHO
  ctx.globalAlpha = recording ? 0.46 : 0.32
  ctx.lineWidth = 2
  ctx.lineJoin = 'round'
  ctx.setLineDash(DOTTED)
  ctx.lineDashOffset = recording ? 0 : -elapsed * 0.014 % 8
  ctx.beginPath()
  ctx.moveTo(center(start.x), center(start.y))
  for (let index = first; index < last; index++) {
    const point = world.tape[index]
    ctx.lineTo(center(point.x), center(point.y))
  }
  ctx.stroke()
  ctx.setLineDash(SOLID)
  ctx.globalAlpha = 1
}

function drawEcho(ctx: Context, world: World, mix: number, elapsed: number) {
  if (!world.echo) return
  const before = world.previousEcho ?? world.echo
  const x = center(before.x + (world.echo.x - before.x) * mix)
  const y = center(before.y + (world.echo.y - before.y) * mix)
  if (world.player.x === world.echo.x && world.player.y === world.echo.y) {
    ctx.globalAlpha = 0.75
  }
  ctx.lineWidth = 1.5
  ctx.strokeStyle = '#569f91'
  const radius = world.phase === 'holding' ? 21 + Math.sin(elapsed * 0.0045) * 2 : 21
  circle(ctx, x, y, radius)
  ctx.stroke()
  ctx.fillStyle = '#20483e'
  ctx.strokeStyle = ECHO
  ctx.lineWidth = 2.5
  diamond(ctx, x, y, 15)
  ctx.fill()
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(x, y, 7, -Math.PI * 0.78, Math.PI * 0.62)
  ctx.stroke()
  ctx.globalAlpha = 1
}

function drawPlayer(ctx: Context, world: World, mix: number, elapsed: number) {
  const before = world.previousPlayer
  const dx = world.player.x - before.x
  const dy = world.player.y - before.y
  const x = center(before.x + dx * mix)
  const y = center(before.y + dy * mix)

  if (mix < 1 && (dx || dy)) {
    ctx.fillStyle = LIVE
    ctx.globalAlpha = (1 - mix) * 0.26
    circle(ctx, x - dx * 9, y - dy * 9, 12)
    ctx.fill()
    ctx.globalAlpha = 1
  }

  ctx.fillStyle = '#0e211b'
  circle(ctx, x, y + 3, 17)
  ctx.fill()
  ctx.strokeStyle = world.phase === 'recording' ? '#f58c65' : PAPER
  ctx.fillStyle = world.status === 'lost' ? RED : LIVE
  ctx.lineWidth = 2.2
  circle(ctx, x, y, 13.5)
  ctx.fill()
  ctx.stroke()
  ctx.strokeStyle = '#523926'
  ctx.lineWidth = 2
  circle(ctx, x, y, 4.2)
  ctx.stroke()
  if (dx || dy) {
    ctx.fillStyle = '#65412a'
    circle(ctx, x + 9 * dx, y + 9 * dy, 2)
    ctx.fill()
  }

  if (world.phase === 'recording') {
    ctx.strokeStyle = '#ff916d'
    ctx.globalAlpha = 0.67 + 0.28 * Math.sin(elapsed * 0.008)
    ctx.lineWidth = 1.5
    circle(ctx, x, y, 20)
    ctx.stroke()
    ctx.globalAlpha = 1
  }
}

function drawGraphPaper(ctx: Context, width: number, height: number) {
  ctx.fillStyle = INK
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = '#1d3028'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let x = Math.floor(width / 2) % 28; x < width; x += 28) {
    ctx.moveTo(x + 0.5, 0)
    ctx.lineTo(x + 0.5, height)
  }
  for (let y = Math.floor(height / 2) % 28; y < height; y += 28) {
    ctx.moveTo(0, y + 0.5)
    ctx.lineTo(width, y + 0.5)
  }
  ctx.stroke()
}

export function createRenderer(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { alpha: false })!
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const pending: GameEvent[] = []
  const particles: Particle[] = []
  let level: Puzzle | null = null
  let board: ReturnType<typeof prepareBoard> | null = null
  let transition = -Infinity
  let impact = -Infinity
  let strength = 0

  function burst(point: Point, color: string, count: number, elapsed: number) {
    for (let index = 0; index < count; index++) {
      const angle = (index / count) * Math.PI * 2 + elapsed * 0.012
      const speed = 0.045 + ((index * 7) % 13) * 0.008
      particles.push({
        x: center(point.x), y: center(point.y),
        speedX: Math.cos(angle) * speed, speedY: Math.sin(angle) * speed,
        color, born: elapsed, duration: 240 + (index % 6) * 30, size: (index % 3) + 1.5,
      })
    }
    if (particles.length > 96) particles.splice(0, particles.length - 96)
  }

  function animateEvents(world: World, elapsed: number) {
    for (const event of pending) {
      switch (event) {
        case 'record':
          burst(world.player, LIVE, 8, elapsed)
          break
        case 'rewind':
          transition = elapsed - 80
          burst(world.level.start, ECHO, 18, elapsed)
          break
        case 'plate':
          if (!world.activePlates.size) break
          for (const fixture of board?.fixtures ?? []) {
            if (world.activePlates.has(fixture.kind) && isOccupied(fixture.grid, world)) {
              burst(fixture.grid, channel(fixture.kind).color, 9, elapsed)
            }
          }
          break
        case 'clear':
          burst(world.player, ECHO, 21, elapsed)
          break
        case 'fail':
          impact = elapsed
          strength = 5
          burst(world.player, RED, 17, elapsed)
          break
        case 'bump':
          impact = elapsed
          strength = 1.3
          break
        case 'start':
        case 'restart':
          transition = elapsed
          break
      }
    }
    pending.length = 0
  }

  function drawEffects(elapsed: number) {
    for (let index = particles.length - 1; index >= 0; index--) {
      const particle = particles[index]
      const age = elapsed - particle.born
      if (age >= particle.duration) {
        particles.splice(index, 1)
        continue
      }
      const progress = age / particle.duration
      const travel = age * (1 - progress * 0.42)
      ctx.globalAlpha = (1 - progress) ** 2
      ctx.fillStyle = particle.color
      ctx.fillRect(particle.x + travel * particle.speedX, particle.y + travel * particle.speedY, particle.size, particle.size)
    }
    ctx.globalAlpha = 1
  }

  return {
    render(world: World, blend: number, elapsedMs: number) {
      if (level !== world.level || !board) {
        level = world.level
        board = prepareBoard(level)
        particles.length = 0
        impact = -Infinity
        transition = elapsedMs - 65
      }

      const width = canvas.clientWidth
      const height = canvas.clientHeight
      if (width < 1 || height < 1) return
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      const pixelWidth = Math.round(width * ratio)
      const pixelHeight = Math.round(height * ratio)
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth
        canvas.height = pixelHeight
      }

      const reduced = reduceMotion.matches
      const elapsed = reduced ? 0 : elapsedMs
      const amount = reduced ? 1 : Math.max(0, Math.min(1, blend))
      const mix = amount * (2 - amount)
      animateEvents(world, elapsedMs)
      const impactAge = elapsedMs - impact
      const shake = reduced || impactAge >= 150 ? 0 : strength * (1 - impactAge / 150)
      const margin = Math.max(10, Math.min(width, height) * 0.045)
      const scale = Math.max(0, Math.min((width - margin * 2) / board.width, (height - margin * 2) / board.height))
      const offsetX = (width - board.width * scale) / 2 + (shake ? Math.sin(impactAge * 0.13) * shake : 0)
      const offsetY = (height - board.height * scale) / 2 + (shake ? Math.sin(impactAge * 0.09) * shake * 0.43 : 0)

      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      drawGraphPaper(ctx, width, height)
      ctx.save()
      ctx.translate(offsetX, offsetY)
      ctx.scale(scale, scale)
      ctx.fillStyle = '#10211b'
      ctx.fillRect(-4, 3, board.width + 8, board.height + 6)
      ctx.drawImage(board.bitmap, 0, 0, board.width, board.height)
      ctx.strokeStyle = '#577163'
      ctx.lineWidth = 1.1
      ctx.strokeRect(-0.5, -0.5, board.width + 1, board.height + 1)

      const beatsUntilHazard = HAZARD_ACTIVE_AT - world.time % HAZARD_PERIOD
      const warningBeats = beatsUntilHazard > 0 && beatsUntilHazard <= 2 ? beatsUntilHazard : 0
      for (const fixture of board.fixtures) {
        switch (fixture.kind) {
          case 'S':
            drawStart(ctx, fixture.x, fixture.y)
            break
          case 'X':
            drawExit(ctx, fixture.x, fixture.y, elapsed)
            break
          case '!':
          case '~':
            drawHazard(ctx, fixture, fixture.kind === '!' || world.hazardsOn, fixture.kind === '~' ? warningBeats : 0, elapsed)
            break
          default:
            if (fixture.kind >= 'a' && fixture.kind <= 'c') {
              drawPlate(ctx, fixture, isOccupied(fixture.grid, world))
            } else if (fixture.kind >= 'A' && fixture.kind <= 'C') {
              drawGate(ctx, fixture, world.openDoors.has(fixture.kind.toLowerCase()) || world.openDoors.has(fixture.kind))
            }
        }
      }

      drawTrace(ctx, world, elapsed)
      drawEcho(ctx, world, mix, elapsed)
      drawPlayer(ctx, world, mix, elapsed)
      if (!reduced) {
        drawEffects(elapsedMs)
        const transitionAge = elapsedMs - transition
        if (transitionAge < 220) {
          ctx.globalAlpha = (1 - transitionAge / 220) * 0.44
          ctx.fillStyle = INK
          ctx.fillRect(0, 0, board.width, board.height)
          ctx.globalAlpha = 1
        }
      }
      ctx.restore()
    },
    events(events: readonly GameEvent[]) {
      for (const event of events) pending.push(event)
    },
    reset() {
      pending.length = 0
      particles.length = 0
      transition = -Infinity
      impact = -Infinity
    },
  }
}
