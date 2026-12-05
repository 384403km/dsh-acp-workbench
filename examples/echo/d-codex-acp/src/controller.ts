import { createAudio } from './audio'
import { createWorld, pulse, PULSE_MS, restartWorld, TAPE_MAX, toggleEcho } from './engine'
import { levels } from './levels'
import { createRenderer } from './renderer'
import type { Direction, GameEvent, Hud, Screen } from './types'

const STEP_MS = 1000 / 60
const STEPS_PER_PULSE = Math.round(PULSE_MS / STEP_MS)
const MAX_STEPS_PER_FRAME = 5
const GLIDE_MS = 105
const MUTE_KEY = 'echo-archive-muted'

const directions: Record<string, Direction | undefined> = {
  arrowup: 'up', w: 'up',
  arrowdown: 'down', s: 'down',
  arrowleft: 'left', a: 'left',
  arrowright: 'right', d: 'right',
}

function savedMute(): boolean {
  try { return window.localStorage.getItem(MUTE_KEY) === '1' } catch { return false }
}

export function mountGame(canvas: HTMLCanvasElement, onHud: (hud: Hud) => void) {
  const world = createWorld(levels[0])
  const renderer = createRenderer(canvas)
  let muted = savedMute()
  const audio = createAudio(muted)
  const held = new Map<string, Direction>()
  let tap: Direction | undefined
  let levelIndex = 0
  let bankedMoves = 0
  let attempts = 0
  let screen: Screen = 'title'
  let visualTime = 0
  let motionTime = -GLIDE_MS
  let frozenUntil = 0
  let frameId = 0
  let lastFrame: number | null = null
  let accumulated = 0
  let stepCount = 0
  let paused = document.hidden
  let latestHudKey = ''

  function publish(): void {
    const key = `${screen}|${levelIndex}|${world.phase}|${world.tape.length}|${world.cursor}|${world.moves}|${muted}|${attempts}`
    if (key === latestHudKey) return
    latestHudKey = key
    const tape = Math.max(0, world.tape.length - 1)
    onHud({
      status: screen,
      levelIndex,
      levelCount: levels.length,
      name: world.level.name,
      objective: world.level.objective,
      hint: world.level.hint,
      phase: world.phase,
      tape,
      tapeMax: TAPE_MAX,
      progress: world.phase === 'recording' ? tape / TAPE_MAX : world.cursor / Math.max(1, tape),
      muted,
      moves: world.moves,
      totalMoves: bankedMoves + world.moves,
      attempts,
    })
  }

  function effects(events: readonly GameEvent[]): void {
    if (events.length === 0) return
    renderer.events(events)
    audio.play(events)
    if (events.includes('rewind') || events.includes('clear')) frozenUntil = visualTime + 34
  }

  function clearInput(): void {
    held.clear()
    tap = undefined
  }

  function resetPulse(): void {
    stepCount = 0
    accumulated = 0
    motionTime = visualTime - GLIDE_MS
    frozenUntil = visualTime
    clearInput()
  }

  function enter(index: number, event: 'start' | 'restart'): void {
    levelIndex = index
    restartWorld(world, levels[index])
    screen = 'playing'
    attempts++
    resetPulse()
    renderer.reset()
    effects([event])
    renderer.render(world, 1, visualTime)
    publish()
  }

  function start(): void {
    audio.unlock()
    if (screen !== 'title' && screen !== 'won') return
    bankedMoves = 0
    attempts = 0
    enter(0, 'start')
  }

  function restart(): void {
    audio.unlock()
    if (screen === 'title' || screen === 'won') {
      start()
      return
    }
    bankedMoves += world.moves
    enter(levelIndex, 'restart')
  }

  function next(): void {
    audio.unlock()
    if (screen !== 'cleared') return
    bankedMoves += world.moves
    enter(levelIndex + 1, 'start')
  }

  function echo(): void {
    audio.unlock()
    if (screen !== 'playing') return
    const events = toggleEcho(world)
    if (events.length === 0) return
    resetPulse()
    effects(events)
    renderer.render(world, 1, visualTime)
    publish()
  }

  function toggleMute(): void {
    muted = !muted
    audio.setMuted(muted)
    if (!muted) audio.unlock()
    try { window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0') } catch { /* Private browsing can disable storage. */ }
    publish()
  }

  function pressWith(key: string, direction: Direction): void {
    audio.unlock()
    if (screen !== 'playing' || held.has(key)) return
    held.set(key, direction)
    tap = direction
  }

  function press(direction: Direction): void { pressWith(`pointer-${direction}`, direction) }
  function release(direction: Direction): void { held.delete(`pointer-${direction}`) }

  function onKeyDown(event: KeyboardEvent): void {
    const target = event.target
    if (event.altKey || event.ctrlKey || event.metaKey ||
      (target instanceof HTMLElement && target.matches('input, textarea, select, [contenteditable]'))) return
    const key = event.key.toLowerCase()
    const direction = directions[key]
    if (direction && screen === 'playing') {
      event.preventDefault()
      if (!event.repeat) pressWith(key, direction)
      return
    }
    if (event.repeat) return
    switch (key) {
      case 'e': echo(); break
      case 'r': restart(); break
      case 'm': toggleMute(); break
      case 'enter': {
        if (target instanceof HTMLElement && target.closest('button')) return
        if (screen === 'cleared') next()
        else if (screen === 'lost') restart()
        else start()
        break
      }
      default: return
    }
    event.preventDefault()
  }

  function onKeyUp(event: KeyboardEvent): void { held.delete(event.key.toLowerCase()) }
  function resetFrame(hidden: boolean): void {
    paused = hidden
    lastFrame = null
    accumulated = 0
    clearInput()
  }
  function onBlur(): void { resetFrame(true) }
  function onFocus(): void { resetFrame(document.hidden) }
  function onVisibility(): void { resetFrame(document.hidden || !document.hasFocus()) }

  function simulatePulse(): void {
    let direction = tap
    if (!direction) for (const pressed of held.values()) direction = pressed
    tap = undefined
    const events = pulse(world, direction)
    motionTime = visualTime
    if (events.includes('rewind')) resetPulse()
    if (world.status === 'cleared') screen = levelIndex === levels.length - 1 ? 'won' : 'cleared'
    if (world.status === 'lost') screen = 'lost'
    if (screen !== 'playing') clearInput()
    effects(events)
    publish()
  }

  function frame(now: number): void {
    frameId = window.requestAnimationFrame(frame)
    const rawDelta = lastFrame === null ? 0 : Math.max(0, now - lastFrame)
    lastFrame = now
    if (paused) return
    const delta = rawDelta > 160 ? 0 : Math.min(rawDelta, STEP_MS * MAX_STEPS_PER_FRAME)
    visualTime += delta
    if (screen === 'playing' && visualTime >= frozenUntil) {
      accumulated += delta
      while (accumulated + 0.001 >= STEP_MS && screen === 'playing') {
        accumulated = Math.max(0, accumulated - STEP_MS)
        stepCount++
        if (stepCount < STEPS_PER_PULSE) continue
        stepCount = 0
        simulatePulse()
      }
    }
    renderer.render(world, Math.min(1, (visualTime - motionTime) / GLIDE_MS), visualTime)
  }

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  window.addEventListener('focus', onFocus)
  document.addEventListener('visibilitychange', onVisibility)
  publish()
  renderer.render(world, 1, visualTime)
  frameId = window.requestAnimationFrame(frame)

  function dispose(): void {
    window.cancelAnimationFrame(frameId)
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    window.removeEventListener('blur', onBlur)
    window.removeEventListener('focus', onFocus)
    document.removeEventListener('visibilitychange', onVisibility)
    audio.dispose()
  }

  return { start, echo, restart, next, toggleMute, press, release, dispose }
}
