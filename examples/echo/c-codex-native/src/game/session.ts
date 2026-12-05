import { createAudio } from './audio'
import { createGame, stepGame } from './engine'
import { LEVELS } from './levels'
import { createRenderer } from './renderer'
import { LOOP_TICKS, STEP_HZ, type Direction, type Frame, type GameInput } from './types'

export type Mode = 'title' | 'playing' | 'failed' | 'room-clear' | 'campaign-clear'
export type Action = 'primary' | 'reset' | 'pulse' | 'seal'
export interface RunTotals { ticks: number; attempts: number; echoes: number }
export interface View {
  mode: Mode
  room: number
  tick: number
  count: number
  charges: readonly number[]
  gateOpen: boolean
  marks: readonly (readonly number[])[]
  notice: string
  totals: RunTotals
}

const STEP_MS = 1000 / STEP_HZ
const keys: Record<string, Direction> = {
  KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
}

export const INTRO_VIEW: View = {
  mode: 'title', room: 0, tick: 0, count: 0, charges: [], gateOpen: false,
  marks: [[]], notice: '', totals: { ticks: 0, attempts: 0, echoes: 0 },
}

function pulseMarks(frames: readonly Frame[]) {
  return frames.flatMap((frame, index) => frame.pulse ? [index / LOOP_TICKS] : [])
}

export function createSession(canvas: HTMLCanvasElement, onView: (view: View) => void, initialMute: boolean) {
  const renderer = createRenderer(canvas)
  const audio = createAudio()
  if (initialMute) audio.mute(true)
  const active = new Map<string, Direction>()
  let state = createGame(LEVELS[0])
  let mode: Mode = 'title'
  let room = 0
  let totals: RunTotals = { ticks: 0, attempts: 0, echoes: 0 }
  let lastFrame: number | undefined
  let lastPublish = 0
  let accumulator = 0
  let rAF = 0
  let hitstop = 0
  let notice = ''
  let noticeUntil = 0
  let pendingAim: Direction | undefined
  let pulse = false
  let seal = false
  let visibilityChanges = 0

  function publish(now = performance.now()) {
    lastPublish = now
    const marks = [pulseMarks(state.take), ...state.echoes.map(echo => pulseMarks(echo.frames))]
    canvas.dataset.telemetry = JSON.stringify({
      mode, room, x: state.player.x, y: state.player.y, vx: state.player.vx, vy: state.player.vy,
      tick: state.tick, cycle: state.cycle, echoes: state.echoes.length, charges: state.charges,
      gateOpen: state.gateOpen, pulseCount: state.pulseCount, beams: state.beams.length, marks, visibilityChanges,
    })
    onView({
      mode, room, tick: state.tick, count: state.echoes.length, charges: [...state.charges],
      gateOpen: state.gateOpen, marks, notice: now < noticeUntil ? notice : '', totals: { ...totals },
    })
  }

  function clearInput() {
    active.clear()
    pendingAim = undefined
    pulse = false
    seal = false
  }

  function startRoom(index: number) {
    room = index
    state = createGame(LEVELS[index])
    mode = 'playing'
    totals.attempts++
    clearInput()
    renderer.clear()
    lastFrame = undefined
    accumulator = 0
    hitstop = 0
    noticeUntil = 0
    audio.clear()
    audio.transition()
    canvas.focus({ preventScroll: true })
    publish()
  }

  function action(kind: Action) {
    if (kind === 'primary') {
      if (mode === 'playing') return
      audio.unlock()
      if (mode === 'title' || mode === 'campaign-clear') {
        totals = { ticks: 0, attempts: 0, echoes: 0 }
        startRoom(0)
      } else startRoom(mode === 'room-clear' ? room + 1 : room)
    } else if (kind === 'reset') {
      if (mode === 'title') return
      audio.unlock()
      if (mode === 'campaign-clear') {
        totals = { ticks: 0, attempts: 0, echoes: 0 }
        startRoom(0)
      } else startRoom(room)
    } else if (mode === 'playing') {
      audio.unlock()
      if (kind === 'pulse') pulse = true
      if (kind === 'seal') seal = true
    }
  }

  function input(direction: Direction, id: string, pressed: boolean) {
    if (pressed && mode === 'playing' && !active.has(id)) {
      active.set(id, direction)
      pendingAim = direction
    } else if (!pressed) active.delete(id)
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const direction = keys[event.code]
    if (direction && mode === 'playing') {
      event.preventDefault()
      input(direction, event.code, true)
      return
    }
    if (event.target instanceof HTMLButtonElement && (event.code === 'Space' || event.code === 'Enter')) return
    const actionKey: Partial<Record<string, Action>> = { Enter: 'primary', KeyR: 'reset', Space: 'pulse', KeyE: 'seal' }
    const key = actionKey[event.code]
    if (!key) return
    event.preventDefault()
    if (!event.repeat) action(key)
  }

  function onKeyUp(event: KeyboardEvent) {
    const direction = keys[event.code]
    if (direction) input(direction, event.code, false)
  }

  function suspend() {
    clearInput()
    lastFrame = undefined
    accumulator = 0
  }

  function onVisibility() {
    visibilityChanges++
    suspend()
    publish()
  }

  function fixedUpdate(now: number) {
    const held = [...active.values()]
    const frame: GameInput = {
      x: Number(held.includes('right')) - Number(held.includes('left')),
      y: Number(held.includes('down')) - Number(held.includes('up')),
      aim: pendingAim ?? held.at(-1), pulse, seal: seal && !pulse,
    }
    pendingAim = undefined
    // When Space and E land in the same tick, include the pulse in the sealed take.
    seal = seal && pulse
    pulse = false
    stepGame(state, frame)
    totals.ticks++
    renderer.accept(state.events)
    for (const event of state.events) {
      audio.event(event)
      if (event.type === 'seal') {
        totals.echoes++
        clearInput()
        hitstop = now + 48
        notice = '回声已封存 · 所有声部回到起拍'
        noticeUntil = now + 1450
      } else if (event.type === 'gate') {
        hitstop = now + 58
        notice = '门已打开 · 前往右侧出口'
        noticeUntil = now + 2300
      } else if (event.type === 'seal-empty') {
        notice = '发射一次，再封存这段回声'
        noticeUntil = now + 1500
      } else if (event.type === 'seal-full') {
        notice = '回声轨已满 · R 可重开本室'
        noticeUntil = now + 1500
      }
    }
    if (state.phase === 'failed') mode = 'failed'
    if (state.phase === 'won') mode = room === LEVELS.length - 1 ? 'campaign-clear' : 'room-clear'
    if (mode !== 'playing') clearInput()
    if (now - lastPublish >= 70 || state.events.some(event => event.type !== 'pulse' && event.type !== 'hit')) publish(now)
  }

  function renderFrame(now: number) {
    const delta = lastFrame === undefined ? 0 : Math.min(Math.max(now - lastFrame, 0), 67)
    lastFrame = now
    if (mode === 'playing' && !document.hidden && now >= hitstop) {
      accumulator += delta
      while (accumulator >= STEP_MS && mode === 'playing' && now >= hitstop) {
        accumulator -= STEP_MS
        fixedUpdate(now)
      }
    } else accumulator = 0
    const alpha = mode === 'playing' && delta > 0 && now >= hitstop ? accumulator / STEP_MS : 1
    renderer.render(state, alpha, now)
    rAF = requestAnimationFrame(renderFrame)
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', suspend)
  document.addEventListener('visibilitychange', onVisibility)
  publish()
  rAF = requestAnimationFrame(renderFrame)

  return {
    action, input, mute: audio.mute,
    destroy() {
      cancelAnimationFrame(rAF)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', suspend)
      document.removeEventListener('visibilitychange', onVisibility)
      renderer.destroy()
      audio.destroy()
    },
  }
}
