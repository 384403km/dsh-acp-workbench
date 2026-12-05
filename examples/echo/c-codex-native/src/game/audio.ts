import type { GameEvent } from './types'

export function createAudio() {
  let context: AudioContext | undefined
  let master: GainNode | undefined
  let muted = false
  const active = new Set<OscillatorNode>()

  function unlock() {
    if (muted || typeof window.AudioContext !== 'function') return
    if (!context) {
      context = new AudioContext()
      master = context.createGain()
      master.gain.value = 0.26
      master.connect(context.destination)
    }
    if (context.state === 'suspended') void context.resume().catch(() => {})
  }

  function tone(hz: number, end: number, length: number, volume: number, type: OscillatorType, offset = 0) {
    if (!context || !master || muted || context.state !== 'running') return
    const at = context.currentTime + offset + 0.005
    const oscillator = context.createOscillator()
    const envelope = context.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(hz, at)
    oscillator.frequency.exponentialRampToValueAtTime(end, at + length)
    envelope.gain.setValueAtTime(0.001, at)
    envelope.gain.exponentialRampToValueAtTime(volume, at + 0.012)
    envelope.gain.exponentialRampToValueAtTime(0.001, at + length)
    oscillator.connect(envelope)
    envelope.connect(master)
    active.add(oscillator)
    oscillator.start(at)
    oscillator.stop(at + length + 0.008)
    oscillator.onended = () => {
      active.delete(oscillator)
      oscillator.disconnect()
      envelope.disconnect()
    }
  }

  return {
    unlock,
    clear() {
      for (const oscillator of active) oscillator.stop()
      active.clear()
    },
    mute(value: boolean) {
      muted = value
      if (context && master) master.gain.setTargetAtTime(value ? 0 : 0.26, context.currentTime, 0.006)
      if (!value) unlock()
    },
    transition() { tone(146, 292, 0.16, 0.28, 'sine') },
    event(event: GameEvent) {
      switch (event.type) {
        case 'pulse':
          if (event.voice === 'echo') tone(300, 151, 0.10, 0.15, 'sine')
          else tone(212, 112, 0.085, 0.31, 'triangle')
          break
        case 'hit':
          tone(587, 602, 0.19, 0.20, 'sine')
          break
        case 'seal':
          tone(156, 310, 0.23, 0.29, 'triangle')
          tone(466, 349, 0.30, 0.19, 'sine', 0.035)
          break
        case 'gate':
          tone(196, 196, 0.36, 0.27, 'triangle')
          tone(294, 294, 0.28, 0.21, 'sine', 0.055)
          tone(392, 392, 0.28, 0.18, 'sine', 0.10)
          break
        case 'win':
          tone(392, 392, 0.36, 0.27, 'sine')
          tone(494, 494, 0.36, 0.22, 'sine', 0.07)
          tone(659, 659, 0.46, 0.23, 'sine', 0.14)
          break
        case 'fail':
          tone(208, 58, 0.32, 0.31, 'triangle')
          break
        case 'seal-empty':
        case 'seal-full':
          tone(105, 73, 0.09, 0.13, 'sine')
          break
        case 'wrap':
          tone(118, 176, 0.13, 0.14, 'sine')
          break
      }
    },
    destroy() { if (context && context.state !== 'closed') void context.close().catch(() => {}) },
  }
}
