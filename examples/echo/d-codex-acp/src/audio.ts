import type { GameEvent } from './types'

type AudioContextConstructor = new () => AudioContext

interface FilterShape {
  readonly type?: BiquadFilterType
  readonly freq: number
  readonly endFreq?: number
  readonly q?: number
}

interface ToneOptions {
  readonly freq: number
  readonly endFreq?: number
  readonly dur: number
  readonly gain: number
  readonly at?: number
  readonly type?: OscillatorType
  readonly attack?: number
  readonly pan?: number
  readonly filter?: FilterShape
}

interface NoiseOptions {
  readonly dur: number
  readonly gain: number
  readonly at?: number
  readonly type?: BiquadFilterType
  readonly freq: number
  readonly endFreq?: number
  readonly q?: number
  readonly attack?: number
  readonly pan?: number
}

const MASTER_LEVEL = 0.6
const MAX_LIVE_SOURCES = 28
const MAX_EVENTS_PER_CALL = 8
const MAX_PENDING_EVENTS = 12

const EVENT_GAP_MS: Record<GameEvent, number> = {
  step: 70,
  bump: 100,
  record: 120,
  rewind: 230,
  plate: 110,
  clear: 700,
  fail: 700,
  restart: 250,
  start: 1000,
  full: 500,
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value))
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now()
  }
  return Date.now()
}

function audioContextConstructor(): AudioContextConstructor | null {
  const scope = globalThis as unknown as {
    AudioContext?: AudioContextConstructor
    webkitAudioContext?: AudioContextConstructor
  }
  try {
    return scope.AudioContext ?? scope.webkitAudioContext ?? null
  } catch {
    return null
  }
}

function closeQuietly(context: AudioContext): void {
  try {
    const closing = context.close()
    if (closing && typeof closing.catch === 'function') {
      closing.catch(() => undefined)
    }
  } catch {
    // Closing is best effort; a dead context is already silent.
  }
}

function makeNoiseBuffer(context: AudioContext): AudioBuffer | null {
  try {
    const length = Math.max(1, Math.floor(context.sampleRate * 0.8))
    const buffer = context.createBuffer(1, length, context.sampleRate)
    const data = buffer.getChannelData(0)
    let smoothed = 0
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1
      smoothed = smoothed * 0.34 + white * 0.66
      data[i] = smoothed
    }
    return buffer
  } catch {
    return null
  }
}

function makeImpulse(context: AudioContext): AudioBuffer | null {
  try {
    const seconds = 1.05
    const length = Math.max(1, Math.floor(context.sampleRate * seconds))
    const buffer = context.createBuffer(2, length, context.sampleRate)
    const fadeIn = Math.max(1, Math.floor(context.sampleRate * 0.008))

    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel)
      const decay = 2.9 + channel * 0.25
      let smoothed = 0

      for (let i = 0; i < length; i += 1) {
        const progress = i / length
        const white = Math.random() * 2 - 1
        smoothed = smoothed * 0.62 + white * 0.38
        const onset = Math.min(1, i / fadeIn)
        data[i] = smoothed * Math.pow(1 - progress, decay) * onset
      }
    }

    return buffer
  } catch {
    return null
  }
}

function getWindow(): Window | null {
  try {
    return typeof window !== 'undefined' ? window : null
  } catch {
    return null
  }
}

/**
 * Small procedural sound engine for the archive-room / tape aesthetic.
 *
 * The context is created only after a user gesture. Every public method is
 * best-effort: unsupported Web Audio APIs, blocked autoplay, or a closed
 * context never throw into the game loop.
 */
export function createAudio(initialMuted?: boolean): {
  unlock(): void
  play(events: readonly GameEvent[]): void
  setMuted(muted: boolean): void
  dispose(): void
} {
  let muted = initialMuted === true
  let disposed = false

  let context: AudioContext | null = null
  let input: GainNode | null = null
  let master: GainNode | null = null
  let noiseBuffer: AudioBuffer | null = null

  const liveSources = new Set<AudioScheduledSourceNode>()
  const lastPlayed: Partial<Record<GameEvent, number>> = {}

  let pendingEvents: GameEvent[] = []
  let resumePromise: Promise<void> | null = null
  let stepParity = 0

  let listenersAttached = false
  let gestureHandler: (() => void) | null = null

  function track(source: AudioScheduledSourceNode): void {
    liveSources.add(source)
    source.addEventListener(
      'ended',
      () => {
        liveSources.delete(source)
      },
      { once: true },
    )
  }

  function panned(node: AudioNode, pan: number): AudioNode {
    if (!context || Math.abs(pan) < 0.02) {
      return node
    }

    try {
      if (typeof context.createStereoPanner !== 'function') {
        return node
      }
      const panner = context.createStereoPanner()
      panner.pan.setValueAtTime(clamp(pan, -1, 1), context.currentTime)
      node.connect(panner)
      return panner
    } catch {
      return node
    }
  }

  function tone(options: ToneOptions): void {
    const currentContext = context
    const destination = input
    if (!currentContext || !destination) {
      return
    }

    const duration = Math.max(0.03, options.dur)
    const start = currentContext.currentTime + 0.008 + Math.max(0, options.at ?? 0)
    const attack = Math.min(
      Math.max(0.002, options.attack ?? 0.004),
      duration * 0.4,
    )
    const peak = clamp(options.gain, 0.0002, 0.25)

    const oscillator = currentContext.createOscillator()
    oscillator.type = options.type ?? 'sine'
    oscillator.frequency.setValueAtTime(Math.max(1, options.freq), start)
    if (
      options.endFreq !== undefined &&
      Math.abs(options.endFreq - options.freq) > 0.5
    ) {
      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(1, options.endFreq),
        start + duration,
      )
    }

    let tail: AudioNode = oscillator
    if (options.filter) {
      const filter = currentContext.createBiquadFilter()
      filter.type = options.filter.type ?? 'lowpass'
      filter.frequency.setValueAtTime(
        Math.max(20, options.filter.freq),
        start,
      )
      if (
        options.filter.endFreq !== undefined &&
        Math.abs(options.filter.endFreq - options.filter.freq) > 0.5
      ) {
        filter.frequency.exponentialRampToValueAtTime(
          Math.max(20, options.filter.endFreq),
          start + duration,
        )
      }
      filter.Q.setValueAtTime(
        clamp(options.filter.q ?? 0.7, 0.0001, 24),
        start,
      )
      oscillator.connect(filter)
      tail = filter
    }

    const envelope = currentContext.createGain()
    envelope.gain.setValueAtTime(0.0001, start)
    envelope.gain.exponentialRampToValueAtTime(peak, start + attack)
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    tail.connect(envelope)

    const output = panned(envelope, options.pan ?? 0)
    output.connect(destination)

    const end = start + duration + 0.025
    track(oscillator)
    try {
      oscillator.start(start)
      oscillator.stop(end)
    } catch {
      liveSources.delete(oscillator)
      try {
        oscillator.disconnect()
      } catch {
        // The node never entered the graph.
      }
    }
  }

  function noise(options: NoiseOptions): void {
    const currentContext = context
    const destination = input
    const buffer = noiseBuffer
    if (!currentContext || !destination || !buffer) {
      return
    }

    const available = buffer.duration - 0.01
    if (available <= 0.02) {
      return
    }

    const duration = clamp(options.dur, 0.02, available)
    const start = currentContext.currentTime + 0.008 + Math.max(0, options.at ?? 0)
    const attack = Math.min(
      Math.max(0.001, options.attack ?? 0.003),
      duration * 0.5,
    )
    const peak = clamp(options.gain, 0.0001, 0.2)

    const source = currentContext.createBufferSource()
    source.buffer = buffer
    source.loop = false

    const filter = currentContext.createBiquadFilter()
    filter.type = options.type ?? 'bandpass'
    filter.frequency.setValueAtTime(Math.max(20, options.freq), start)
    if (
      options.endFreq !== undefined &&
      Math.abs(options.endFreq - options.freq) > 0.5
    ) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(20, options.endFreq),
        start + duration,
      )
    }
    filter.Q.setValueAtTime(clamp(options.q ?? 0.9, 0.0001, 24), start)

    const envelope = currentContext.createGain()
    envelope.gain.setValueAtTime(0.0001, start)
    envelope.gain.exponentialRampToValueAtTime(peak, start + attack)
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration)
    source.connect(filter)
    filter.connect(envelope)

    const output = panned(envelope, options.pan ?? 0)
    output.connect(destination)

    const maxOffset = Math.max(0, buffer.duration - duration - 0.01)
    const offset = Math.random() * maxOffset

    track(source)
    try {
      source.start(start, offset, duration + 0.01)
    } catch {
      liveSources.delete(source)
      try {
        source.disconnect()
      } catch {
        // The source could not start; nothing is audible.
      }
    }
  }

  function tapeClick(at: number, level: number, pan: number): void {
    noise({
      at,
      dur: 0.02,
      gain: level,
      type: 'highpass',
      freq: 2100,
      q: 0.7,
      attack: 0.001,
      pan,
    })
    tone({
      at,
      dur: 0.035,
      freq: 210,
      endFreq: 132,
      gain: level * 0.5,
      type: 'triangle',
      attack: 0.001,
      filter: { type: 'lowpass', freq: 1300, q: 0.8 },
      pan: -pan * 0.6,
    })
  }

  function stepSound(): void {
    stepParity += 1
    const side = stepParity % 2 === 0 ? 1 : -1
    const pitch = 158 + (stepParity % 4) * 5

    tone({
      dur: 0.06,
      freq: pitch,
      endFreq: pitch * 0.72,
      gain: 0.034,
      type: 'triangle',
      attack: 0.002,
      filter: { type: 'lowpass', freq: 950, q: 0.8 },
      pan: side * 0.1,
    })
    noise({
      dur: 0.022,
      gain: 0.011,
      type: 'bandpass',
      freq: 1500 + (stepParity % 3) * 360,
      q: 1.2,
      attack: 0.001,
      pan: -side * 0.14,
    })
  }

  function bumpSound(): void {
    tapeClick(0, 0.014, 0)
    tone({
      dur: 0.16,
      freq: 92,
      endFreq: 47,
      gain: 0.11,
      type: 'sine',
      attack: 0.003,
    })
    tone({
      dur: 0.09,
      freq: 154,
      endFreq: 96,
      gain: 0.03,
      type: 'triangle',
      filter: { type: 'lowpass', freq: 620, q: 1.1 },
    })
    noise({
      dur: 0.075,
      gain: 0.043,
      type: 'lowpass',
      freq: 500,
      endFreq: 240,
      q: 0.8,
      attack: 0.002,
    })
  }

  function recordSound(): void {
    tapeClick(0, 0.014, 0.14)
    tone({
      at: 0.012,
      dur: 0.09,
      freq: 318,
      endFreq: 438,
      gain: 0.021,
      type: 'sine',
      attack: 0.004,
      pan: 0.12,
    })
    tone({
      at: 0.05,
      dur: 0.065,
      freq: 642,
      endFreq: 768,
      gain: 0.006,
      type: 'triangle',
      attack: 0.004,
      pan: 0.18,
    })
    noise({
      at: 0.008,
      dur: 0.085,
      gain: 0.011,
      type: 'bandpass',
      freq: 900,
      endFreq: 1700,
      q: 1.8,
      attack: 0.012,
      pan: 0.08,
    })
  }

  function rewindSound(): void {
    tapeClick(0, 0.018, -0.16)
    tone({
      dur: 0.27,
      freq: 760,
      endFreq: 188,
      gain: 0.031,
      type: 'sawtooth',
      attack: 0.004,
      filter: { type: 'lowpass', freq: 1850, endFreq: 680, q: 1.5 },
      pan: -0.18,
    })
    tone({
      dur: 0.24,
      freq: 742,
      endFreq: 178,
      gain: 0.011,
      type: 'triangle',
      attack: 0.007,
      pan: 0.16,
    })
    noise({
      dur: 0.23,
      gain: 0.015,
      type: 'bandpass',
      freq: 1800,
      endFreq: 480,
      q: 1.1,
      attack: 0.01,
      pan: 0.04,
    })
  }

  function plateSound(): void {
    tone({
      dur: 0.14,
      freq: 661,
      gain: 0.033,
      type: 'sine',
      attack: 0.002,
      pan: 0.16,
    })
    tone({
      dur: 0.11,
      freq: 991,
      gain: 0.016,
      type: 'triangle',
      attack: 0.002,
      pan: -0.12,
    })
    tone({
      dur: 0.085,
      freq: 1322,
      gain: 0.007,
      type: 'sine',
      attack: 0.001,
      pan: 0.2,
    })
    tone({
      dur: 0.07,
      freq: 112,
      endFreq: 82,
      gain: 0.042,
      type: 'sine',
      attack: 0.002,
    })
    noise({
      dur: 0.018,
      gain: 0.013,
      type: 'highpass',
      freq: 2400,
      q: 0.7,
      attack: 0.001,
      pan: 0.1,
    })
  }

  function clearSound(): void {
    tone({
      dur: 0.52,
      freq: 146.83,
      gain: 0.03,
      type: 'sine',
      attack: 0.015,
    })
    tone({
      dur: 0.34,
      freq: 293.66,
      gain: 0.043,
      type: 'triangle',
      attack: 0.004,
      filter: { type: 'lowpass', freq: 2600, q: 0.6 },
    })
    tone({
      at: 0.11,
      dur: 0.32,
      freq: 440,
      gain: 0.037,
      type: 'triangle',
      attack: 0.004,
      filter: { type: 'lowpass', freq: 3000, q: 0.6 },
    })
    tone({
      at: 0.22,
      dur: 0.46,
      freq: 587.33,
      gain: 0.034,
      type: 'triangle',
      attack: 0.005,
      filter: { type: 'lowpass', freq: 3400, q: 0.6 },
    })
    tone({
      at: 0.22,
      dur: 0.36,
      freq: 1174.66,
      gain: 0.006,
      type: 'sine',
      attack: 0.006,
      pan: 0.12,
    })
  }

  function failSound(): void {
    tapeClick(0, 0.018, -0.1)
    tone({
      dur: 0.58,
      freq: 82,
      endFreq: 33,
      gain: 0.105,
      type: 'sine',
      attack: 0.004,
    })
    tone({
      dur: 0.48,
      freq: 130,
      endFreq: 49,
      gain: 0.044,
      type: 'sawtooth',
      attack: 0.01,
      filter: { type: 'lowpass', freq: 540, endFreq: 170, q: 1.8 },
      pan: -0.08,
    })
    noise({
      dur: 0.38,
      gain: 0.026,
      type: 'lowpass',
      freq: 880,
      endFreq: 170,
      q: 0.8,
      attack: 0.006,
    })
  }

  function restartSound(): void {
    tapeClick(0, 0.016, 0.08)
    tone({
      dur: 0.135,
      freq: 520,
      endFreq: 178,
      gain: 0.033,
      type: 'triangle',
      attack: 0.002,
      filter: { type: 'lowpass', freq: 1600, endFreq: 560, q: 1.2 },
      pan: 0.06,
    })
    tone({
      at: 0.1,
      dur: 0.1,
      freq: 122,
      endFreq: 88,
      gain: 0.032,
      type: 'sine',
      attack: 0.003,
    })
  }

  function startSound(): void {
    noise({
      dur: 0.32,
      gain: 0.011,
      type: 'bandpass',
      freq: 360,
      endFreq: 1080,
      q: 0.8,
      attack: 0.21,
    })
    tone({
      at: 0.03,
      dur: 0.5,
      freq: 146.83,
      gain: 0.033,
      type: 'sine',
      attack: 0.03,
    })
    tone({
      at: 0.11,
      dur: 0.38,
      freq: 220,
      gain: 0.021,
      type: 'triangle',
      attack: 0.02,
      filter: { type: 'lowpass', freq: 1250, q: 0.6 },
    })
    tone({
      at: 0.23,
      dur: 0.34,
      freq: 293.66,
      gain: 0.013,
      type: 'sine',
      attack: 0.02,
    })
  }

  function fullSound(): void {
    tapeClick(0, 0.011, -0.18)
    tone({
      dur: 0.1,
      freq: 587.33,
      endFreq: 554.37,
      gain: 0.028,
      type: 'triangle',
      attack: 0.003,
      filter: { type: 'lowpass', freq: 2500, q: 0.8 },
      pan: -0.17,
    })
    tone({
      at: 0.13,
      dur: 0.11,
      freq: 493.88,
      endFreq: 466.16,
      gain: 0.028,
      type: 'triangle',
      attack: 0.003,
      filter: { type: 'lowpass', freq: 2200, q: 0.8 },
      pan: 0.17,
    })
    tone({
      at: 0.13,
      dur: 0.12,
      freq: 987.77,
      gain: 0.005,
      type: 'sine',
      attack: 0.003,
      pan: 0.2,
    })
    tone({
      dur: 0.12,
      freq: 108,
      gain: 0.026,
      type: 'sine',
      attack: 0.003,
    })
  }

  const handlers: Record<GameEvent, () => void> = {
    step: stepSound,
    bump: bumpSound,
    record: recordSound,
    rewind: rewindSound,
    plate: plateSound,
    clear: clearSound,
    fail: failSound,
    restart: restartSound,
    start: startSound,
    full: fullSound,
  }

  function buildGraph(currentContext: AudioContext): boolean {
    let nextInput: GainNode | null = null
    let nextMaster: GainNode | null = null

    try {
      nextInput = currentContext.createGain()
      nextInput.gain.value = 0.9

      nextMaster = currentContext.createGain()
      nextMaster.gain.value = muted ? 0 : MASTER_LEVEL

      const tapeFilter = currentContext.createBiquadFilter()
      tapeFilter.type = 'lowpass'
      tapeFilter.frequency.value = 5400
      tapeFilter.Q.value = 0.5

      const dry = currentContext.createGain()
      dry.gain.value = 0.94

      const wet = currentContext.createGain()
      wet.gain.value = 0.17

      const compressor = currentContext.createDynamicsCompressor()
      compressor.threshold.value = -21
      compressor.knee.value = 18
      compressor.ratio.value = 5
      compressor.attack.value = 0.004
      compressor.release.value = 0.24

      const rumbleGuard = currentContext.createBiquadFilter()
      rumbleGuard.type = 'highpass'
      rumbleGuard.frequency.value = 30
      rumbleGuard.Q.value = 0.6

      nextInput.connect(tapeFilter)
      tapeFilter.connect(dry)
      dry.connect(nextMaster)

      const impulse = makeImpulse(currentContext)
      if (impulse) {
        try {
          const convolver = currentContext.createConvolver()
          convolver.buffer = impulse

          const reverbHigh = currentContext.createBiquadFilter()
          reverbHigh.type = 'highpass'
          reverbHigh.frequency.value = 240
          reverbHigh.Q.value = 0.5

          const reverbLow = currentContext.createBiquadFilter()
          reverbLow.type = 'lowpass'
          reverbLow.frequency.value = 2900
          reverbLow.Q.value = 0.5

          tapeFilter.connect(reverbHigh)
          reverbHigh.connect(reverbLow)
          reverbLow.connect(convolver)
          convolver.connect(wet)
          wet.connect(nextMaster)
        } catch {
          // Dry signal is enough if a convolver is unavailable.
        }
      }

      nextMaster.connect(rumbleGuard)
      rumbleGuard.connect(compressor)
      compressor.connect(currentContext.destination)

      noiseBuffer = makeNoiseBuffer(currentContext)
      input = nextInput
      master = nextMaster
      return true
    } catch {
      try {
        nextMaster?.disconnect()
      } catch {
        // Ignore teardown failures after a partial graph build.
      }
      try {
        nextInput?.disconnect()
      } catch {
        // Ignore teardown failures after a partial graph build.
      }
      return false
    }
  }

  function ensureContext(): boolean {
    if (disposed) {
      return false
    }
    if (context) {
      return context.state !== 'closed'
    }

    const Constructor = audioContextConstructor()
    if (!Constructor) {
      return false
    }

    let created: AudioContext | null = null
    try {
      created = new Constructor()
    } catch {
      return false
    }

    if (!buildGraph(created)) {
      closeQuietly(created)
      return false
    }

    context = created
    return true
  }

  function scheduleNow(events: readonly GameEvent[]): void {
    if (!context || !input || muted || disposed) {
      return
    }

    let triggered = 0
    for (const event of events) {
      if (
        triggered >= MAX_EVENTS_PER_CALL ||
        liveSources.size >= MAX_LIVE_SOURCES
      ) {
        break
      }

      const handler: (() => void) | undefined = handlers[event]
      if (typeof handler !== 'function') {
        continue
      }

      const currentTime = nowMs()
      const lastTime = lastPlayed[event] ?? -1e9
      if (currentTime - lastTime < EVENT_GAP_MS[event]) {
        continue
      }

      lastPlayed[event] = currentTime
      triggered += 1
      try {
        handler()
      } catch {
        // Sound is decorative; a failed voice must not affect gameplay.
      }
    }
  }

  function flushPending(): void {
    if (!context || !input || muted || disposed) {
      return
    }
    if (context.state !== 'running' || pendingEvents.length === 0) {
      return
    }

    const batch = pendingEvents
    pendingEvents = []
    scheduleNow(batch)
  }

  function beginResume(): Promise<void> | null {
    const currentContext = context
    if (!currentContext || disposed) {
      return null
    }
    if (currentContext.state === 'running') {
      flushPending()
      return null
    }
    if (currentContext.state === 'closed') {
      pendingEvents = []
      return null
    }
    if (resumePromise) {
      return resumePromise
    }

    try {
      const attempt = currentContext.resume()
      resumePromise = Promise.resolve(attempt)
        .then(() => {
          resumePromise = null
          flushPending()
        })
        .catch(() => {
          resumePromise = null
          pendingEvents = []
        })
      return resumePromise
    } catch {
      pendingEvents = []
      return null
    }
  }

  function enqueuePending(events: readonly GameEvent[]): void {
    for (const event of events) {
      if (!(event in handlers)) {
        continue
      }
      if (pendingEvents.indexOf(event) === -1) {
        pendingEvents.push(event)
      }
      if (pendingEvents.length >= MAX_PENDING_EVENTS) {
        break
      }
    }
  }

  function detachGestureListeners(): void {
    if (!listenersAttached) {
      return
    }
    listenersAttached = false

    const target = getWindow()
    const handler = gestureHandler
    gestureHandler = null
    if (!target || !handler) {
      return
    }

    try {
      target.removeEventListener('pointerdown', handler, true)
      target.removeEventListener('keydown', handler, true)
      target.removeEventListener('touchstart', handler, true)
    } catch {
      // Listener cleanup is best effort.
    }
  }

  function attachGestureListeners(): void {
    const target = getWindow()
    if (!target || typeof target.addEventListener !== 'function') {
      return
    }

    gestureHandler = () => {
      unlock()
      if (context || audioContextConstructor() === null) {
        detachGestureListeners()
      }
    }
    listenersAttached = true
    try {
      target.addEventListener('pointerdown', gestureHandler, {
        capture: true,
        passive: true,
      })
      target.addEventListener('keydown', gestureHandler, {
        capture: true,
        passive: true,
      })
      target.addEventListener('touchstart', gestureHandler, {
        capture: true,
        passive: true,
      })
    } catch {
      detachGestureListeners()
    }
  }

  function unlock(): void {
    if (disposed) {
      return
    }
    if (!ensureContext() || !context) {
      return
    }
    detachGestureListeners()

    if (context.state === 'running') {
      flushPending()
      return
    }

    void beginResume()
  }

  function play(events: readonly GameEvent[]): void {
    if (disposed || muted || !context || !input) {
      return
    }
    if (context.state === 'running') {
      scheduleNow(events)
      return
    }
    if (context.state === 'closed') {
      return
    }

    enqueuePending(events)
    void beginResume()
  }

  function setMuted(nextMuted: boolean): void {
    if (disposed) {
      return
    }

    const value = nextMuted === true
    if (muted === value) {
      return
    }
    muted = value

    if (value) {
      pendingEvents = []
    }

    const currentContext = context
    const currentMaster = master
    if (!currentContext || !currentMaster) {
      return
    }

    const currentTime = currentContext.currentTime
    const target = value ? 0 : MASTER_LEVEL

    try {
      const gain = currentMaster.gain
      const from = gain.value
      gain.cancelScheduledValues(currentTime)
      gain.setValueAtTime(from, currentTime)
      gain.linearRampToValueAtTime(
        target,
        currentTime + (value ? 0.012 : 0.04),
      )
    } catch {
      try {
        currentMaster.gain.value = target
      } catch {
        // A failed mute still leaves the graph in its last known state.
      }
    }

    if (!value && currentContext.state !== 'running') {
      void beginResume()
    }
  }

  function dispose(): void {
    if (disposed) {
      return
    }
    disposed = true

    detachGestureListeners()
    pendingEvents = []
    resumePromise = null

    if (master) {
      try {
        master.gain.value = 0
      } catch {
        // Ignore.
      }
      try {
        master.disconnect()
      } catch {
        // Ignore.
      }
    }

    for (const source of liveSources) {
      try {
        source.stop()
      } catch {
        // A source may already have ended.
      }
      try {
        source.disconnect()
      } catch {
        // Ignore.
      }
    }
    liveSources.clear()

    if (input) {
      try {
        input.disconnect()
      } catch {
        // Ignore.
      }
    }

    const currentContext = context
    context = null
    input = null
    master = null
    noiseBuffer = null

    if (currentContext) {
      closeQuietly(currentContext)
    }
  }

  try {
    attachGestureListeners()
  } catch {
    // A failed automatic unlock hook simply leaves explicit unlock().
  }

  return { unlock, play, setMuted, dispose }
}
