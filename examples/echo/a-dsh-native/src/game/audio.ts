/**
 * ECHO — procedural audio (Web Audio API, zero external assets).
 *
 * Everything is synthesised on the fly: short-lived oscillators and noise
 * bursts feed a shared master bus -> compressor -> destination, plus a very
 * quiet two-oscillator room drone. Only the drone loops; one-shots are
 * scheduled on the AudioContext clock and torn down in their `onended`.
 *
 * The engine treats this as best-effort decoration: every method is safe to
 * call before a user gesture, without Web Audio support, and after dispose.
 */

import type { AudioEngine, SoundName } from './types';

/** default master bus level (muted -> ramped to 0) */
const MASTER_LEVEL = 0.5;
/** mute / unmute fade, seconds (avoids the click a hard cut produces) */
const MUTE_RAMP_SECONDS = 0.02;

/**
 * Minimum gap between two plays of the same name, milliseconds. Prevents a
 * single simulation frame from stacking several copies of the same transient
 * (which sounds like clipping, not like an event).
 */
const THROTTLE_MS: Record<SoundName, number> = {
  ui: 45,
  start: 400,
  phase: 500,
  echo: 350,
  dash: 70,
  shard: 45,
  plate: 45,
  door: 120,
  denied: 240,
  desync: 500,
  clear: 600,
  win: 800,
  threat: 300,
};

type AudioContextCtor = new (options?: AudioContextOptions) => AudioContext;

/** A short-lived voice: every node it creates, plus the sources to stop. */
interface Voice {
  nodes: AudioNode[];
  sources: AudioScheduledSourceNode[];
}

function resolveAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const scope = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return scope.AudioContext ?? scope.webkitAudioContext ?? null;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0.5;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function safeDisconnect(node: AudioNode): void {
  try {
    node.disconnect();
  } catch {
    /* node was already disconnected */
  }
}

/**
 * Build the audio engine. No AudioContext exists until `unlock()` (user
 * gesture) or the first `play()`; if Web Audio is unavailable every method
 * degrades to a no-op.
 */
export function createAudio(): AudioEngine {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;
  let reversedNoiseBuffer: AudioBuffer | null = null;
  let stopAmbient: (() => void) | null = null;
  let muted = false;
  let disposed = false;
  let lastPlayedAt: Partial<Record<SoundName, number>> = {};

  // -------------------------------------------------------------------------
  // Core graph
  // -------------------------------------------------------------------------

  function ensureContext(): AudioContext | null {
    if (disposed) return null;
    if (ctx) return ctx;
    const Ctor = resolveAudioContextCtor();
    if (!Ctor) return null;

    let created: AudioContext;
    try {
      created = new Ctor({ latencyHint: 'interactive' });
    } catch {
      return null;
    }

    try {
      const bus = created.createGain();
      const compressor = created.createDynamicsCompressor();
      // Gentle glue/limiter: catches stacked transients without pumping.
      try {
        compressor.threshold.value = -18;
        compressor.knee.value = 14;
        compressor.ratio.value = 3.5;
        compressor.attack.value = 0.004;
        compressor.release.value = 0.16;
      } catch {
        /* some engines expose these as read-only; defaults are fine */
      }
      bus.gain.value = muted ? 0 : MASTER_LEVEL;
      bus.connect(compressor);
      compressor.connect(created.destination);
      ctx = created;
      master = bus;
      return created;
    } catch {
      try {
        void created.close().catch(() => {
          /* already closing */
        });
      } catch {
        /* ignore */
      }
      return null;
    }
  }

  /** Ramp the master bus toward `target`, holding its current value first. */
  function rampMaster(target: number): void {
    const c = ctx;
    const bus = master;
    if (!c || !bus || disposed) return;
    try {
      const now = c.currentTime;
      const gain = bus.gain;
      const holdable = gain as AudioParam & {
        cancelAndHoldAtTime?: (cancelTime: number) => AudioParam;
      };
      if (typeof holdable.cancelAndHoldAtTime === 'function') {
        holdable.cancelAndHoldAtTime(now);
      } else {
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(gain.value, now);
      }
      gain.linearRampToValueAtTime(target, now + MUTE_RAMP_SECONDS);
    } catch {
      /* automation is optional */
    }
  }

  /**
   * The room tone: two detuned low sines through a slow LFO. It lives on the
   * master bus, so muting silences it together with the effects.
   */
  function startAmbient(c: AudioContext): void {
    const bus = master;
    if (!bus) return;
    try {
      const ambientGain = c.createGain();
      ambientGain.gain.value = 0.0001;
      const lowpass = c.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 300;
      lowpass.Q.value = 0.5;

      const oscA = c.createOscillator();
      oscA.type = 'sine';
      oscA.frequency.value = 55;
      oscA.detune.value = -7;

      const oscB = c.createOscillator();
      oscB.type = 'sine';
      oscB.frequency.value = 82;
      oscB.detune.value = 6;

      const lfo = c.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.055;
      const lfoDepth = c.createGain();
      lfoDepth.gain.value = 0.004;

      lfo.connect(lfoDepth);
      lfoDepth.connect(ambientGain.gain);
      oscA.connect(lowpass);
      oscB.connect(lowpass);
      lowpass.connect(ambientGain);
      ambientGain.connect(bus);

      const t = c.currentTime;
      ambientGain.gain.cancelScheduledValues(t);
      ambientGain.gain.setValueAtTime(0.0001, t);
      ambientGain.gain.linearRampToValueAtTime(0.015, t + 1.8);

      oscA.start(t);
      oscB.start(t);
      lfo.start(t);

      const nodes: AudioNode[] = [oscA, oscB, lfo, lfoDepth, lowpass, ambientGain];
      stopAmbient = () => {
        try {
          oscA.stop();
          oscB.stop();
          lfo.stop();
        } catch {
          /* already stopped */
        }
        for (const node of nodes) safeDisconnect(node);
      };
    } catch {
      stopAmbient = null;
    }
  }

  // -------------------------------------------------------------------------
  // Node helpers (each node is tracked on the voice for teardown)
  // -------------------------------------------------------------------------

  function newVoice(): Voice {
    return { nodes: [], sources: [] };
  }

  function addGain(c: AudioContext, voice: Voice, initial = 0.0001): GainNode {
    const node = c.createGain();
    node.gain.value = initial;
    voice.nodes.push(node);
    return node;
  }

  function addFilter(
    c: AudioContext,
    voice: Voice,
    type: BiquadFilterType,
    from: number,
    to: number,
    q: number,
    t: number,
    duration: number,
  ): BiquadFilterNode {
    const node = c.createBiquadFilter();
    node.type = type;
    node.Q.value = Math.max(0.0001, q);
    node.frequency.setValueAtTime(Math.max(10, from), t);
    if (to !== from) {
      node.frequency.exponentialRampToValueAtTime(
        Math.max(10, to),
        t + Math.max(0.005, duration),
      );
    }
    voice.nodes.push(node);
    return node;
  }

  function addOsc(
    c: AudioContext,
    voice: Voice,
    type: OscillatorType,
    from: number,
    to: number,
    t: number,
    duration: number,
    detuneCents = 0,
  ): OscillatorNode {
    const node = c.createOscillator();
    node.type = type;
    node.frequency.setValueAtTime(Math.max(1, from), t);
    if (to !== from) {
      node.frequency.exponentialRampToValueAtTime(
        Math.max(1, to),
        t + Math.max(0.005, duration),
      );
    }
    if (detuneCents !== 0) node.detune.setValueAtTime(detuneCents, t);
    voice.sources.push(node);
    voice.nodes.push(node);
    return node;
  }

  function addNoise(
    c: AudioContext,
    voice: Voice,
    buffer: AudioBuffer,
    t: number,
    duration: number,
  ): AudioBufferSourceNode {
    const node = c.createBufferSource();
    node.buffer = buffer;
    node.loop = false;
    const offset = Math.max(0, buffer.duration - duration) * Math.random();
    node.start(t, offset);
    voice.sources.push(node);
    voice.nodes.push(node);
    return node;
  }

  function buildNoise(c: AudioContext): AudioBuffer {
    const length = Math.max(64, Math.floor(c.sampleRate));
    const buffer = c.createBuffer(1, length, c.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  function buildReversed(c: AudioContext, source: AudioBuffer): AudioBuffer {
    const length = source.length;
    const buffer = c.createBuffer(1, length, source.sampleRate);
    const from = source.getChannelData(0);
    const to = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) to[i] = from[length - 1 - i];
    return buffer;
  }

  function getNoise(c: AudioContext, reversed: boolean): AudioBuffer {
    if (reversed) {
      if (!reversedNoiseBuffer) reversedNoiseBuffer = buildReversed(c, buildNoise(c));
      return reversedNoiseBuffer;
    }
    if (!noiseBuffer) noiseBuffer = buildNoise(c);
    return noiseBuffer;
  }

  /** Percussive envelope: tiny attack, exponential fall to near silence. */
  function envelope(
    param: AudioParam,
    t: number,
    peak: number,
    attack: number,
    decay: number,
  ): void {
    const top = Math.max(0.0002, peak);
    param.setValueAtTime(0.0001, t);
    param.exponentialRampToValueAtTime(top, t + Math.max(0.002, attack));
    param.exponentialRampToValueAtTime(0.0001, t + Math.max(0.004, attack + decay));
  }

  /** Slow swell (echo / pad): linear rise, linear fall, no click. */
  function swell(
    param: AudioParam,
    t: number,
    peak: number,
    attack: number,
    release: number,
  ): void {
    const top = Math.max(0.0002, peak);
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(top, t + Math.max(0.01, attack));
    param.linearRampToValueAtTime(0.0001, t + Math.max(0.02, attack + release));
  }

  /**
   * Schedule every source to stop at `endAt` and release the whole voice when
   * the last one ends. No timers, no loops, no lingering nodes.
   */
  function finish(voice: Voice, endAt: number): void {
    for (const source of voice.sources) {
      try {
        source.stop(endAt);
      } catch {
        /* already stopped */
      }
    }
    const last = voice.sources[voice.sources.length - 1];
    if (!last) {
      for (const node of voice.nodes) safeDisconnect(node);
      return;
    }
    last.onended = () => {
      last.onended = null;
      for (const node of voice.nodes) safeDisconnect(node);
    };
  }

  // -------------------------------------------------------------------------
  // One-shots
  // -------------------------------------------------------------------------

  function soundUi(c: AudioContext, out: AudioNode, t: number): void {
    const voice = newVoice();
    const gain = addGain(c, voice);
    envelope(gain.gain, t, 0.15, 0.004, 0.04);
    const osc = addOsc(c, voice, 'sine', 1200, 1200, t, 0.045);
    osc.connect(gain);
    gain.connect(out);
    finish(voice, t + 0.055);
  }

  function soundStart(c: AudioContext, out: AudioNode, t: number): void {
    const voice = newVoice();

    // Filtered saw sweep: the "system comes online".
    const sweepGain = addGain(c, voice);
    envelope(sweepGain.gain, t, 0.1, 0.06, 0.38);
    const lowpass = addFilter(c, voice, 'lowpass', 420, 3200, 1.1, t, 0.42);
    const saw = addOsc(c, voice, 'sawtooth', 108, 470, t, 0.44);
    saw.connect(lowpass);
    lowpass.connect(sweepGain);
    sweepGain.connect(out);

    // A short noise whoosh to give the sweep some air.
    const airGain = addGain(c, voice);
    envelope(airGain.gain, t + 0.02, 0.045, 0.1, 0.3);
    const bandpass = addFilter(c, voice, 'bandpass', 320, 2200, 1.3, t, 0.4);
    const air = addNoise(c, voice, getNoise(c, false), t, 0.45);
    air.connect(bandpass);
    bandpass.connect(airGain);
    airGain.connect(out);

    finish(voice, t + 0.55);
  }

  /** The loop rewind — the game's heartbeat. Low, felt more than heard. */
  function soundPhase(c: AudioContext, out: AudioNode, t: number): void {
    const voice = newVoice();

    // 55 -> 38 Hz sine body.
    const bassGain = addGain(c, voice);
    bassGain.gain.setValueAtTime(0.0001, t);
    bassGain.gain.linearRampToValueAtTime(0.32, t + 0.03);
    bassGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
    const bass = addOsc(c, voice, 'sine', 55, 38, t, 0.4);
    bass.connect(bassGain);
    bassGain.connect(out);

    // Reversed noise whoosh: swells up, then cuts dead at the rewind.
    const whooshGain = addGain(c, voice);
    whooshGain.gain.setValueAtTime(0.0001, t + 0.02);
    whooshGain.gain.linearRampToValueAtTime(0.07, t + 0.26);
    whooshGain.gain.linearRampToValueAtTime(0.0001, t + 0.33);
    const bandpass = addFilter(
      c,
      voice,
      'bandpass',
      1150,
      260,
      1.7,
      t + 0.02,
      0.32,
    );
    const whoosh = addNoise(c, voice, getNoise(c, true), t + 0.02, 0.36);
    whoosh.connect(bandpass);
    bandpass.connect(whooshGain);
    whooshGain.connect(out);

    // A soft tick right at the boundary.
    const tickGain = addGain(c, voice);
    envelope(tickGain.gain, t + 0.005, 0.045, 0.002, 0.022);
    const tick = addOsc(c, voice, 'triangle', 1600, 1400, t + 0.005, 0.03);
    tick.connect(tickGain);
    tickGain.connect(out);

    finish(voice, t + 0.44);
  }

  function soundEcho(c: AudioContext, out: AudioNode, t: number): void {
    const voice = newVoice();
    const lowpass = addFilter(c, voice, 'lowpass', 1100, 1100, 0.6, t, 0.5);
    const gain = addGain(c, voice);
    swell(gain.gain, t, 0.045, 0.32, 0.22);
    const a = addOsc(c, voice, 'triangle', 330, 330, t, 0.55);
    const b = addOsc(c, voice, 'triangle', 334, 334, t + 0.03, 0.55);
    a.connect(lowpass);
    b.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(out);
    finish(voice, t + 0.62);
  }

  function soundDash(c: AudioContext, out: AudioNode, t: number): void {
    const voice = newVoice();

    // Bandpassed noise burst with a downward sweep.
    const burstGain = addGain(c, voice);
    envelope(burstGain.gain, t, 0.12, 0.005, 0.11);
    const bandpass = addFilter(c, voice, 'bandpass', 1250, 520, 1.4, t, 0.11);
    const burst = addNoise(c, voice, getNoise(c, false), t, 0.12);
    burst.connect(bandpass);
    bandpass.connect(burstGain);
    burstGain.connect(out);

    // A quiet falling body underneath.
    const toneGain = addGain(c, voice);
    envelope(toneGain.gain, t, 0.04, 0.012, 0.09);
    const tone = addOsc(c, voice, 'sine', 280, 150, t, 0.1);
    tone.connect(toneGain);
    toneGain.connect(out);
    finish(voice, t + 0.15);
  }

  function soundShard(c: AudioContext, out: AudioNode, t: number, k: number): void {
    const voice = newVoice();
    // Remaining-shard ratio nudges the pickup pitch up a touch.
    const rise = 1 + 0.1 * k;
    const f0 = 880 * rise;
    const f1 = 1320 * rise;

    const gain = addGain(c, voice);
    envelope(gain.gain, t, 0.1, 0.005, 0.105);
    const osc = addOsc(c, voice, 'triangle', f0, f1, t, 0.12);
    osc.connect(gain);
    gain.connect(out);

    // 5 ms delayed octave shimmer.
    const shimmerGain = addGain(c, voice);
    envelope(shimmerGain.gain, t + 0.005, 0.028, 0.004, 0.05);
    const shimmer = addOsc(c, voice, 'sine', f0 * 2, f1 * 2, t + 0.005, 0.06);
    shimmer.connect(shimmerGain);
    shimmerGain.connect(out);

    finish(voice, t + 0.16);
  }

  function soundPlate(c: AudioContext, out: AudioNode, t: number): void {
    const voice = newVoice();

    const clickGain = addGain(c, voice);
    envelope(clickGain.gain, t, 0.09, 0.002, 0.03);
    const lowpass = addFilter(c, voice, 'lowpass', 1900, 1900, 0.7, t, 0.03);
    const click = addOsc(c, voice, 'square', 220, 220, t, 0.035);
    click.connect(lowpass);
    lowpass.connect(clickGain);
    clickGain.connect(out);

    const thumpGain = addGain(c, voice);
    envelope(thumpGain.gain, t, 0.11, 0.006, 0.13);
    const thump = addOsc(c, voice, 'sine', 82, 62, t, 0.15);
    thump.connect(thumpGain);
    thumpGain.connect(out);

    finish(voice, t + 0.18);
  }

  function soundDoor(c: AudioContext, out: AudioNode, t: number): void {
    const voice = newVoice();

    const bodyGain = addGain(c, voice);
    envelope(bodyGain.gain, t, 0.17, 0.02, 0.2);
    const body = addOsc(c, voice, 'sine', 90, 78, t, 0.22);
    body.connect(bodyGain);
    bodyGain.connect(out);

    const metalGain = addGain(c, voice);
    envelope(metalGain.gain, t + 0.02, 0.045, 0.006, 0.16);
    const bandpass = addFilter(
      c,
      voice,
      'bandpass',
      1800,
      1600,
      2.2,
      t + 0.02,
      0.16,
    );
    const metal = addOsc(c, voice, 'triangle', 440, 430, t + 0.02, 0.18);
    metal.connect(bandpass);
    bandpass.connect(metalGain);
    metalGain.connect(out);

    finish(voice, t + 0.26);
  }

  function soundDenied(c: AudioContext, out: AudioNode, t: number): void {
    const voice = newVoice();
    const lowpass = addFilter(c, voice, 'lowpass', 950, 700, 0.8, t, 0.1);
    const gain = addGain(c, voice);
    envelope(gain.gain, t, 0.11, 0.004, 0.1);
    const osc = addOsc(c, voice, 'square', 160, 120, t, 0.1);
    osc.connect(lowpass);
    lowpass.connect(gain);
    gain.connect(out);
    finish(voice, t + 0.13);
  }

  function soundDesync(c: AudioContext, out: AudioNode, t: number): void {
    const voice = newVoice();

    // Long saw fall.
    const fallGain = addGain(c, voice);
    envelope(fallGain.gain, t, 0.17, 0.008, 0.4);
    const fallFilter = addFilter(c, voice, 'lowpass', 2000, 340, 0.9, t, 0.42);
    const fall = addOsc(c, voice, 'sawtooth', 320, 50, t, 0.44);
    fall.connect(fallFilter);
    fallFilter.connect(fallGain);
    fallGain.connect(out);

    // Noise impact.
    const impactGain = addGain(c, voice);
    envelope(impactGain.gain, t, 0.13, 0.003, 0.22);
    const impactFilter = addFilter(c, voice, 'lowpass', 1500, 520, 0.7, t, 0.2);
    const impact = addNoise(c, voice, getNoise(c, false), t, 0.3);
    impact.connect(impactFilter);
    impactFilter.connect(impactGain);
    impactGain.connect(out);

    // Sub rumble underneath the whole hit.
    const rumbleGain = addGain(c, voice);
    envelope(rumbleGain.gain, t, 0.2, 0.02, 0.45);
    const rumble = addOsc(c, voice, 'sine', 46, 34, t, 0.5);
    rumble.connect(rumbleGain);
    rumbleGain.connect(out);

    finish(voice, t + 0.55);
  }

  function soundClear(c: AudioContext, out: AudioNode, t: number): void {
    const voice = newVoice();
    const lowpass = addFilter(c, voice, 'lowpass', 2800, 2800, 0.6, t, 0.6);
    lowpass.connect(out);
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, index) => {
      const at = t + index * 0.11;
      const gain = addGain(c, voice);
      envelope(gain.gain, at, 0.08, 0.008, 0.22);
      const osc = addOsc(c, voice, 'triangle', freq, freq, at, 0.24);
      osc.connect(gain);
      gain.connect(lowpass);
    });
    finish(voice, t + 0.62);
  }

  function soundWin(c: AudioContext, out: AudioNode, t: number): void {
    const voice = newVoice();
    const lowpass = addFilter(c, voice, 'lowpass', 2200, 2200, 0.6, t, 1.2);
    lowpass.connect(out);
    const notes = [392, 523.25, 659.25, 783.99];
    notes.forEach((freq, index) => {
      const at = t + index * 0.13;
      const gain = addGain(c, voice);
      envelope(gain.gain, at, 0.075, 0.01, 0.28);
      const osc = addOsc(c, voice, 'triangle', freq, freq, at, 0.3);
      osc.connect(gain);
      gain.connect(lowpass);
    });

    // Soft sustained pad under the arpeggio.
    const padFilter = addFilter(c, voice, 'lowpass', 900, 900, 0.5, t, 1.2);
    const padGain = addGain(c, voice);
    swell(padGain.gain, t, 0.03, 0.45, 0.7);
    const padA = addOsc(c, voice, 'sine', 196, 196, t, 1.2);
    const padB = addOsc(c, voice, 'sine', 294, 294, t, 1.2);
    padA.connect(padFilter);
    padB.connect(padFilter);
    padFilter.connect(padGain);
    padGain.connect(out);

    finish(voice, t + 1.25);
  }

  function soundThreat(c: AudioContext, out: AudioNode, t: number, k: number): void {
    const voice = newVoice();
    const gain = addGain(c, voice);
    // Proximity controls loudness; the pitch stays a low pulse.
    envelope(gain.gain, t, 0.05 + 0.15 * k, 0.012, 0.14);
    const osc = addOsc(c, voice, 'sine', 48, 40, t, 0.16);
    osc.connect(gain);
    gain.connect(out);
    finish(voice, t + 0.2);
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  function unlock(): void {
    if (disposed) return;
    const c = ensureContext();
    if (!c) return;
    try {
      if (c.state !== 'running') {
        void c.resume().catch(() => {
          /* autoplay policy refused; stay silent, never throw */
        });
      }
    } catch {
      /* ignore */
    }
    if (!stopAmbient) startAmbient(c);
  }

  function play(name: SoundName, intensity?: number): void {
    if (muted || disposed) return;
    const c = ensureContext();
    const out = master;
    if (!c || !out) return;

    if (c.state !== 'running') {
      // Scheduling into a suspended clock would pile everything up at one
      // timestamp later. Try to resume (works when this call is inside a
      // gesture) and skip this single instance otherwise.
      try {
        void c.resume().catch(() => {
          /* ignore */
        });
      } catch {
        /* ignore */
      }
      return;
    }

    const now = c.currentTime;
    const previous = lastPlayedAt[name];
    if (previous !== undefined && now - previous < THROTTLE_MS[name] / 1000) {
      return;
    }
    lastPlayedAt[name] = now;

    const level = clamp01(intensity ?? 0.5);
    // A few ms in the future keeps parameter automation well defined.
    const at = now + 0.008;
    try {
      switch (name) {
        case 'ui':
          soundUi(c, out, at);
          break;
        case 'start':
          soundStart(c, out, at);
          break;
        case 'phase':
          soundPhase(c, out, at);
          break;
        case 'echo':
          soundEcho(c, out, at);
          break;
        case 'dash':
          soundDash(c, out, at);
          break;
        case 'shard':
          soundShard(c, out, at, level);
          break;
        case 'plate':
          soundPlate(c, out, at);
          break;
        case 'door':
          soundDoor(c, out, at);
          break;
        case 'denied':
          soundDenied(c, out, at);
          break;
        case 'desync':
          soundDesync(c, out, at);
          break;
        case 'clear':
          soundClear(c, out, at);
          break;
        case 'win':
          soundWin(c, out, at);
          break;
        case 'threat':
          soundThreat(c, out, at, level);
          break;
      }
    } catch {
      /* audio is decoration; a synthesis failure must never break the game */
    }
  }

  function setMuted(next: boolean): void {
    const value = Boolean(next);
    if (muted === value) return;
    muted = value;
    rampMaster(value ? 0 : MASTER_LEVEL);
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    const stop = stopAmbient;
    stopAmbient = null;
    if (stop) stop();
    const c = ctx;
    ctx = null;
    master = null;
    noiseBuffer = null;
    reversedNoiseBuffer = null;
    lastPlayedAt = {};
    if (c) {
      try {
        void c.close().catch(() => {
          /* may already be closed */
        });
      } catch {
        /* ignore */
      }
    }
  }

  return {
    unlock,
    play,
    setMuted,
    isMuted: () => muted,
    dispose,
  };
}
