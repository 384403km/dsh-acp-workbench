import {
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type Direction,
  type Echo,
  type GameEvent,
  type GameState,
  type Level,
  type Point,
  type Rect,
} from './types'

const WIDTH = WORLD_WIDTH
const HEIGHT = WORLD_HEIGHT
const MINT = '#6ee8c5'
const COOL_MINT = '#8adff0'
const SAND = '#f4e7d3'
const ORANGE = '#ff775f'
const INK = '#101724'
const TAU = Math.PI * 2
const MONO = '"Cascadia Mono", "SFMono-Regular", Consolas, monospace'
const LABEL = '"Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif'
const HEADING: Record<Direction, number> = {
  right: 0,
  down: Math.PI / 2,
  left: Math.PI,
  up: -Math.PI / 2,
}

type Pen = CanvasRenderingContext2D

interface Spark extends Point {
  vx: number
  vy: number
  age: number
  life: number
  ink: string
}

interface Ripple extends Point {
  age: number
  life: number
  radius: number
  ink: string
}

function line(ctx: Pen, x: number, y: number, x2: number, y2: number) {
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x2, y2)
  ctx.stroke()
}

function ring(ctx: Pen, x: number, y: number, r: number, start = 0, end = TAU) {
  ctx.beginPath()
  ctx.arc(x, y, r, start, end)
  ctx.stroke()
}

function disc(ctx: Pen, x: number, y: number, r: number) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, TAU)
  ctx.fill()
}

function corners(ctx: Pen, box: Rect, length: number) {
  const { x, y, w, h } = box
  ctx.beginPath()
  for (const [cx, cy, sx, sy] of [
    [x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1],
  ]) {
    ctx.moveTo(cx + length * sx, cy)
    ctx.lineTo(cx, cy)
    ctx.lineTo(cx, cy + length * sy)
  }
  ctx.stroke()
}

function drawGrid(ctx: Pen) {
  const base = ctx.createRadialGradient(478, 244, 54, 478, 244, 560)
  base.addColorStop(0, '#17293b')
  base.addColorStop(0.58, '#111e2e')
  base.addColorStop(1, '#0c121e')
  ctx.fillStyle = base
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  ctx.save()
  ctx.strokeStyle = '#7a9eb41a'
  ctx.beginPath()
  ctx.rect(32, 34, 896, 472)
  ctx.clip()
  for (let x = 48.5; x < WIDTH; x += 24) line(ctx, x, 34, x, 506)
  for (let y = 36.5; y < HEIGHT; y += 24) line(ctx, 32, y, 928, y)

  ctx.fillStyle = '#8cb6c52b'
  for (let x = 48; x < 928; x += 48) {
    for (let y = 36; y < 506; y += 48) ctx.fillRect(x, y, 2, 2)
  }

  ctx.strokeStyle = '#7db5bd21'
  for (const radius of [80, 128, 176, 224, 272, 320, 368, 416, 464]) {
    ring(ctx, 480, 270, radius)
  }
  ctx.setLineDash([4, 7])
  line(ctx, 480.5, 34, 480.5, 506)
  line(ctx, 32, 270.5, 928, 270.5)
  ctx.setLineDash([])

  ctx.fillStyle = '#070d171e'
  for (let y = 35; y < 507; y += 4) ctx.fillRect(32, y, 896, 1)
  ctx.restore()

  ctx.strokeStyle = '#496780'
  ctx.strokeRect(32.5, 34.5, 895, 471)
  ctx.strokeStyle = '#547289'
  ctx.lineWidth = 2
  corners(ctx, { x: 30, y: 32, w: 900, h: 476 }, 12)
  ctx.lineWidth = 1

  ctx.strokeStyle = '#365267'
  for (let x = 48; x < 928; x += 24) {
    const depth = x % 96 === 48 ? 7 : 3
    line(ctx, x + 0.5, 29, x + 0.5, 29 - depth)
    line(ctx, x + 0.5, 511, x + 0.5, 511 + depth)
  }
  for (let y = 47; y < 506; y += 24) {
    line(ctx, 23, y + 0.5, 27, y + 0.5)
    line(ctx, 933, y + 0.5, 937, y + 0.5)
  }
}

function drawWall(ctx: Pen, wall: Rect) {
  const { x, y, w, h } = wall
  ctx.fillStyle = '#060b145c'
  ctx.fillRect(x + 3, y + 5, w, h)
  ctx.fillStyle = '#18283b'
  ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = '#425d73'
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)

  ctx.save()
  ctx.beginPath()
  ctx.rect(x + 1, y + 1, w - 2, h - 2)
  ctx.clip()
  ctx.strokeStyle = '#6d8fa31b'
  ctx.beginPath()
  for (let i = -h; i < w; i += 8) {
    ctx.moveTo(x + i, y + h)
    ctx.lineTo(x + i + h, y)
  }
  ctx.stroke()
  ctx.restore()
  ctx.strokeStyle = '#7c9bac75'
  corners(ctx, wall, Math.min(w, h, 6))
}

function drawHazard(ctx: Pen, hazard: Rect) {
  const { x, y, w, h } = hazard
  ctx.fillStyle = '#512830b5'
  ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = '#fa7c62a8'
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
  ctx.save()
  ctx.beginPath()
  ctx.rect(x + 1, y + 1, w - 2, h - 2)
  ctx.clip()
  ctx.strokeStyle = '#f67c6468'
  ctx.lineWidth = 2
  ctx.beginPath()
  for (let i = -h; i < w; i += 12) {
    ctx.moveTo(x + i, y + h)
    ctx.lineTo(x + i + h, y)
  }
  ctx.stroke()
  ctx.restore()

  ctx.strokeStyle = ORANGE
  corners(ctx, hazard, Math.min(w, h, 8))
  if (w >= 40 && h >= 21) {
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 12px ' + MONO
    ctx.fillStyle = '#281822'
    ctx.fillRect(x + w / 2 - 9, y + h / 2 - 9, 18, 18)
    ctx.fillStyle = ORANGE
    ctx.fillText('!', x + w / 2, y + h / 2 + 1)
  }
}

function drawMarker(ctx: Pen, x: number, y: number, label: string) {
  ctx.font = '500 14px ' + LABEL
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  const width = ctx.measureText(label).width + 17
  const center = Math.min(922 - width / 2, Math.max(38 + width / 2, x))
  ctx.fillStyle = '#101724ec'
  ctx.fillRect(center - width / 2, y - 11, width, 22)
  ctx.fillStyle = '#c5d6df'
  ctx.fillText(label, center, y)
}

function paintBackdrop(ctx: Pen, level: Level) {
  drawGrid(ctx)
  const { x, y } = level.spawn
  ctx.setLineDash([2, 4])
  ctx.strokeStyle = '#e5d5b868'
  ring(ctx, x, y, 21)
  ctx.setLineDash([])
  corners(ctx, { x: x - 26, y: y - 26, w: 52, h: 52 }, 5)
  for (const wall of level.walls) drawWall(ctx, wall)
  for (const hazard of level.hazards) drawHazard(ctx, hazard)
  for (const marker of level.markers ?? []) drawMarker(ctx, marker.x, marker.y, marker.text)
}

function drawReceiver(
  ctx: Pen,
  x: number,
  y: number,
  radius: number,
  id: string,
  charge: number,
  open: boolean,
  ink: string,
) {
  const lit = charge > 0 || open
  const r = Math.max(radius, 9)
  ctx.fillStyle = lit ? '#15443e' : '#142c36'
  disc(ctx, x, y, r + 2)
  ctx.strokeStyle = lit ? '#80ffdb' : '#69b6ad'
  ctx.lineWidth = lit ? 2 : 1.5
  ring(ctx, x, y, r)
  ctx.lineWidth = 1
  ctx.strokeStyle = lit ? '#a4ffeaba' : '#609f9780'
  corners(ctx, { x: x - r - 6, y: y - r - 6, w: r * 2 + 12, h: r * 2 + 12 }, 6)
  if (lit) {
    ctx.strokeStyle = '#7df9d744'
    ring(ctx, x, y, r + 10)
    ctx.strokeStyle = ink
    ctx.lineWidth = 2
    ring(ctx, x, y, r + 8, -Math.PI / 2, -Math.PI / 2 + TAU * (open ? 1 : charge))
    ctx.lineWidth = 1
  }
  ctx.font = 'bold ' + Math.min(13, r) + 'px ' + MONO
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = lit ? '#e1fff4' : '#a7dbd3'
  ctx.fillText(id, x, y + 0.5, r * 1.55)
}

function drawGate(ctx: Pen, gate: Rect, open: boolean) {
  const { x, y, w, h } = gate
  const vertical = h >= w
  const span = vertical ? h : w
  ctx.fillStyle = open ? '#51ffc328' : '#325661'
  ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = open ? '#70eecab0' : '#66a299'
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1)
  const count = Math.max(2, Math.round(span / 11))
  for (let index = 1; index < count; index += 1) {
    const offset = (index / count) * span
    if (vertical) line(ctx, x + 3, y + offset, x + w - 3, y + offset)
    else line(ctx, x + offset, y + 3, x + offset, y + h - 3)
  }
  ctx.strokeStyle = open ? MINT : '#86c2b8'
  corners(ctx, gate, Math.min(w, h, 7))
}

function drawExit(ctx: Pen, box: Rect, open: boolean, now: number) {
  const { x, y, w, h } = box
  const cx = x + w / 2
  const cy = y + h / 2
  const r = Math.min(w, h) * 0.36
  ctx.fillStyle = open ? '#224d48' : '#182c39'
  ctx.fillRect(x, y, w, h)
  ctx.strokeStyle = open ? '#6ff7cf' : '#5b8c91'
  corners(ctx, box, Math.min(w, h, 11))
  ctx.setLineDash([3, 4])
  ring(ctx, cx, cy, r)
  ctx.setLineDash([])

  if (open) {
    const wave = (now % 2200) / 2200
    ctx.strokeStyle = MINT
    ctx.globalAlpha = (1 - wave) * 0.66
    ring(ctx, cx, cy, r + wave * 15)
    ctx.globalAlpha = 1
    ctx.strokeStyle = '#affeeb'
    ctx.beginPath()
    ctx.moveTo(cx - 5, cy - 6)
    ctx.lineTo(cx + 1, cy)
    ctx.lineTo(cx - 5, cy + 6)
    ctx.moveTo(cx + 1, cy - 6)
    ctx.lineTo(cx + 7, cy)
    ctx.lineTo(cx + 1, cy + 6)
    ctx.stroke()
  } else {
    ctx.fillStyle = '#638f99'
    ctx.fillRect(cx - 5, cy - 1, 10, 7)
    ctx.strokeStyle = '#638f99'
    ring(ctx, cx, cy - 1, 3, Math.PI, TAU)
  }
}

function drawTrail(ctx: Pen, echo: Echo, tick: number, position: Point) {
  ctx.lineWidth = 1.5
  const oldest = Math.max(0, tick - 53)
  for (let index = Math.min(tick - 4, echo.frames.length - 1); index >= oldest; index -= 4) {
    const frame = echo.frames[index]
    const next = index + 4 < tick && echo.frames[index + 4] ? echo.frames[index + 4] : position
    if (Math.hypot(frame.x - next.x, frame.y - next.y) < 0.4) continue
    ctx.globalAlpha = 0.48 * (1 - (tick - index) / 55)
    line(ctx, frame.x, frame.y, next.x, next.y)
  }
  ctx.globalAlpha = 1
  ctx.lineWidth = 1
}

function drawAvatar(ctx: Pen, point: Point, aim: Direction, index?: number) {
  const live = index === undefined
  const ink = live ? SAND : echoInk(index)
  ctx.save()
  ctx.translate(point.x, point.y)
  ctx.rotate(HEADING[aim])
  ctx.strokeStyle = ink

  if (live) {
    ctx.globalAlpha = 0.5
    ctx.setLineDash([2, 4])
    line(ctx, 16, 0, 40, 0)
    ctx.setLineDash([])
    ctx.globalAlpha = 1
    ctx.fillStyle = '#f4e7d32a'
    disc(ctx, 0, 0, 16)
  } else {
    ctx.globalAlpha = 0.34
    ring(ctx, 0, 0, 15, -2.7, 0.8)
    ctx.globalAlpha = 0.9
  }

  ctx.lineJoin = 'round'
  ctx.lineWidth = live ? 1.5 : 1.7
  ctx.beginPath()
  ctx.moveTo(12, 0)
  ctx.lineTo(-6, -8)
  ctx.lineTo(-10, -5)
  ctx.lineTo(-7, 0)
  ctx.lineTo(-10, 5)
  ctx.lineTo(-6, 8)
  ctx.closePath()
  ctx.fillStyle = live ? SAND : '#122c31'
  ctx.fill()
  ctx.stroke()
  ctx.fillStyle = live ? INK : ink
  disc(ctx, -1, 0, 2.1)
  ctx.restore()

  if (index !== undefined && index > 0) {
    ctx.fillStyle = ink
    disc(ctx, point.x, point.y + 17, 1.3)
  }
}

function echoInk(index: number): string {
  return index === 0 ? MINT : COOL_MINT
}

function interpolate(point: Point, previous: Point, alpha: number): Point {
  return { x: previous.x + (point.x - previous.x) * alpha, y: previous.y + (point.y - previous.y) * alpha }
}

export function createRenderer(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d', { alpha: false })
  const backdrop = document.createElement('canvas')
  const backdropPen = backdrop.getContext('2d', { alpha: false })
  if (!ctx || !backdropPen) throw new Error('Canvas 2D is unavailable')

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let level: Level | undefined
  let sceneScale = 0
  let lastTime: number | undefined
  let lastEvents: readonly GameEvent[] | undefined
  let duration = 0
  let shake = 0
  let cachedState: GameState | undefined
  const sparks: Spark[] = []
  const ripples: Ripple[] = []

  function clear() {
    sparks.length = 0
    ripples.length = 0
    duration = 0
    shake = 0
    lastTime = undefined
    lastEvents = undefined
    cachedState = undefined
  }

  function accept(events: readonly GameEvent[]) {
    if (events === lastEvents) return
    lastEvents = events
    for (const event of events) {
      if (!event.at) continue
      const { x, y } = event.at
      const ink = event.type === 'fail' ? ORANGE : event.voice === 'live' ? SAND : MINT
      let count = 0
      let radius = 0
      switch (event.type) {
        case 'pulse': radius = 23; break
        case 'hit': count = 8; radius = 30; break
        case 'gate': count = 12; radius = 50; shake = 1.6; duration = 0.18; break
        case 'seal': count = 14; radius = 75; shake = 1.8; duration = 0.2; break
        case 'fail': count = 18; radius = 54; shake = 2.5; duration = 0.25; break
        case 'win': count = 20; radius = 75; break
      }
      if (radius === 0) continue
      if (ripples.length >= 20) ripples.shift()
      ripples.push({ x, y, age: 0, life: 0.27 + radius / 240, radius, ink })
      if (reducedMotion.matches) continue
      for (let n = 0; n < count && sparks.length < 160; n += 1) {
        const angle = (n / count) * TAU + Math.random() * 0.4
        const speed = 25 + Math.random() * 120
        sparks.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          age: 0, life: 0.2 + Math.random() * 0.45, ink })
      }
    }
  }

  function drawEffects(pen: Pen, dt: number) {
    for (let i = ripples.length - 1; i >= 0; i -= 1) {
      const ripple = ripples[i]
      ripple.age += dt
      if (ripple.age >= ripple.life) {
        ripples.splice(i, 1)
        continue
      }
      const progress = ripple.age / ripple.life
      pen.strokeStyle = ripple.ink
      pen.globalAlpha = (1 - progress) * 0.7
      const radius = reducedMotion.matches ? 15 : 8 + ripple.radius * (1 - (1 - progress) ** 2)
      ring(pen, ripple.x, ripple.y, radius)
    }

    for (let i = sparks.length - 1; i >= 0; i -= 1) {
      const spark = sparks[i]
      spark.age += dt
      if (spark.age >= spark.life) {
        sparks.splice(i, 1)
        continue
      }
      spark.x += spark.vx * dt
      spark.y += spark.vy * dt
      pen.globalAlpha = (1 - spark.age / spark.life) * 0.86
      pen.strokeStyle = spark.ink
      line(pen, spark.x, spark.y, spark.x - spark.vx * 0.035, spark.y - spark.vy * 0.035)
    }
    pen.globalAlpha = 1
  }

  function render(state: GameState, alpha: number, now: number) {
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2)
    const deviceWidth = Math.max(1, Math.round((canvas.clientWidth || WIDTH) * pixelRatio))
    const deviceHeight = Math.max(1, Math.round((canvas.clientHeight || HEIGHT) * pixelRatio))
    if (canvas.width !== deviceWidth || canvas.height !== deviceHeight) {
      canvas.width = deviceWidth
      canvas.height = deviceHeight
    }

    const scale = Math.min(deviceWidth / WIDTH, deviceHeight / HEIGHT)
    const bakeScale = Math.max(1, Math.min(2, Math.ceil(scale)))
    if (level !== state.level || bakeScale !== sceneScale) {
      level = state.level
      sceneScale = bakeScale
      backdrop.width = WIDTH * bakeScale
      backdrop.height = HEIGHT * bakeScale
      backdropPen!.setTransform(bakeScale, 0, 0, bakeScale, 0, 0)
      paintBackdrop(backdropPen!, level)
    }

    if (cachedState && cachedState !== state) clear()
    cachedState = state
    accept(state.events)

    const dt = lastTime === undefined ? 0 : Math.min(0.04, Math.max(0, (now - lastTime) / 1000))
    lastTime = now
    duration = Math.max(0, duration - dt)
    const pen = ctx!
    const offsetX = (deviceWidth - WIDTH * scale) / 2
    const offsetY = (deviceHeight - HEIGHT * scale) / 2
    pen.setTransform(1, 0, 0, 1, 0, 0)
    if (offsetX >= 1 || offsetY >= 1) {
      pen.fillStyle = INK
      pen.fillRect(0, 0, deviceWidth, deviceHeight)
    }
    pen.setTransform(scale, 0, 0, scale, offsetX, offsetY)
    pen.drawImage(backdrop, 0, 0, WIDTH, HEIGHT)
    pen.save()

    if (duration > 0 && !reducedMotion.matches) {
      const strength = shake * Math.min(1, duration * 5)
      pen.translate(Math.sin(now * 0.18) * strength, Math.cos(now * 0.23) * strength * 0.5)
    }
    for (let i = 0; i < level.receivers.length; i += 1) {
      const receiver = level.receivers[i]
      const charge = Math.max(0, Math.min(1, state.charges[i] / level.chargeTicks))
      const owner = state.chargeOwners[i]
      const ink = owner === null ? MINT : owner < 0 ? SAND : echoInk(owner)
      drawReceiver(pen, receiver.x, receiver.y, receiver.radius, receiver.id, charge, state.gateOpen, ink)
    }
    drawGate(pen, level.gate, state.gateOpen)
    drawExit(pen, level.exit, state.gateOpen, reducedMotion.matches ? 0 : now)

    for (const [index, echo] of state.echoes.entries()) {
      pen.strokeStyle = echoInk(index)
      drawTrail(pen, echo, state.tick, interpolate(echo.current, echo.previous, alpha))
    }

    pen.lineCap = 'round'
    for (const beam of state.beams) {
      const intensity = Math.min(1, beam.ttl / 8)
      pen.strokeStyle = beam.voice === 'live' ? SAND : MINT
      for (const [lineWidth, opacity] of [[13, 0.12], [6, 0.34], [2, 1]]) {
        pen.lineWidth = lineWidth
        pen.globalAlpha = opacity * intensity
        line(pen, beam.from.x, beam.from.y, beam.to.x, beam.to.y)
      }
    }
    pen.globalAlpha = 1
    pen.lineWidth = 1
    pen.lineCap = 'butt'

    const player = interpolate(state.player, state.player.previous, alpha)
    for (let i = 0; i < state.echoes.length; i += 1) {
      const echo = state.echoes[i]
      const position = interpolate(echo.current, echo.previous, alpha)
      drawAvatar(pen, position, echo.current.aim, i)
      // Echoes and the current pilot can occupy the same coordinates just after rewinding.
      if (Math.hypot(position.x - player.x, position.y - player.y) <= 9) {
        pen.strokeStyle = echoInk(i)
        pen.globalAlpha = 0.74
        ring(pen, position.x, position.y, 18 + i * 3, Math.PI / 4, Math.PI)
        pen.globalAlpha = 1
      }
    }
    if (state.phase !== 'failed') drawAvatar(pen, player, state.player.aim)
    drawEffects(pen, dt)
    pen.restore()
  }

  return { render, accept, clear, destroy: clear }
}
