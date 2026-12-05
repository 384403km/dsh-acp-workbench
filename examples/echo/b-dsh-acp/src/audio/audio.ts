/**
 * ECHO / 回声 —— 程序化音效引擎（Web Audio API，零外部文件）。
 * 气质：轻、短、有空间感；暗房里的霓虹，不是 8-bit 卡通。
 * 主输出 master(≈0.22) → compressor → destination；静音只把 master 淡变到 0。
 */
import type { AudioApi, SoundName } from '../game/api';

const MASTER = 0.22;
const MUTE_KEY = 'echo.muted';
const FADE_S = 0.06;
const MAX_VOICES = 24;
/** -38dB 的张力层上限 */
const TENSION_MAX = Math.pow(10, -38 / 20);

interface Voice {
  out: GainNode;
  nodes: AudioNode[];
  sources: AudioScheduledSourceNode[];
  pending: number;
  dead: boolean;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function readMuted(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMuted(m: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(MUTE_KEY, m ? '1' : '0');
  } catch {
    /* 隐私模式等场景下持久化失败可忽略 */
  }
}

function ctxCtor(): typeof AudioContext | null {
  if (typeof AudioContext !== 'undefined') return AudioContext;
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { webkitAudioContext?: typeof AudioContext };
  return typeof w.webkitAudioContext === 'function' ? w.webkitAudioContext : null;
}

export function createAudio(): AudioApi {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let comp: DynamicsCompressorNode | null = null;
  let noiseBuf: AudioBuffer | null = null;
  let muted = readMuted();
  const voices: Voice[] = [];

  let tGain: GainNode | null = null;
  let tFilter: BiquadFilterNode | null = null;
  let tOscs: OscillatorNode[] = [];

  function release(v: Voice): void {
    if (v.dead) return;
    v.dead = true;
    const i = voices.indexOf(v);
    if (i >= 0) voices.splice(i, 1);
    for (const s of v.sources) {
      s.onended = null;
      try {
        s.disconnect();
      } catch {
        /* 已断开 */
      }
    }
    for (const n of v.nodes) {
      try {
        n.disconnect();
      } catch {
        /* 已断开 */
      }
    }
    try {
      v.out.disconnect();
    } catch {
      /* 已断开 */
    }
  }

  /** 丢最旧：立即从计数里移除，15ms 淡出后由 onended 收尾断开 */
  function kill(v: Voice): void {
    const i = voices.indexOf(v);
    if (i >= 0) voices.splice(i, 1);
    if (!ctx) {
      release(v);
      return;
    }
    const t = ctx.currentTime;
    v.out.gain.cancelScheduledValues(t);
    v.out.gain.setValueAtTime(v.out.gain.value, t);
    v.out.gain.linearRampToValueAtTime(0.0001, t + 0.015);
    for (const s of v.sources) {
      try {
        s.stop(t + 0.02);
      } catch {
        /* 已停止 */
      }
    }
  }

  function makeVoice(pan: number): Voice | null {
    if (!ctx || !master) return null;
    while (voices.length >= MAX_VOICES) {
      const oldest = voices[0];
      if (!oldest) break;
      kill(oldest);
    }
    const out = ctx.createGain();
    out.gain.value = 1;
    const v: Voice = { out, nodes: [], sources: [], pending: 0, dead: false };
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      out.connect(p);
      p.connect(master);
      v.nodes.push(p);
    } else {
      out.connect(master);
    }
    voices.push(v);
    return v;
  }

  function addSource(v: Voice, s: AudioScheduledSourceNode, startAt: number, stopAt: number): void {
    s.start(startAt);
    s.stop(stopAt);
    v.sources.push(s);
    v.pending += 1;
    s.onended = (): void => {
      v.pending -= 1;
      if (v.pending <= 0) release(v);
    };
  }

  /** 简化 AR 包络；返回包络结束时刻 */
  function env(g: GainNode, t0: number, attack: number, peak: number, dur: number): number {
    const end = t0 + dur;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    return end;
  }

  function tone(
    v: Voice,
    type: OscillatorType,
    f0: number,
    f1: number,
    t0: number,
    dur: number,
    peak: number,
    attack = 0.004,
  ): void {
    if (!ctx) return;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
    const g = ctx.createGain();
    const end = env(g, t0, attack, peak, dur);
    o.connect(g);
    g.connect(v.out);
    v.nodes.push(g);
    addSource(v, o, t0, end + 0.02);
  }

  function noise(
    v: Voice,
    t0: number,
    dur: number,
    peak: number,
    ftype: BiquadFilterType,
    freq: number,
    q = 0.8,
  ): void {
    if (!ctx || !noiseBuf) return;
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = ftype;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    const end = env(g, t0, 0.002, peak, dur);
    s.connect(f);
    f.connect(g);
    g.connect(v.out);
    v.nodes.push(f, g);
    addSource(v, s, t0, end + 0.02);
  }

  function unlock(): void {
    if (ctx) {
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
      return;
    }
    const Ctor = ctxCtor();
    if (!Ctor) return;
    try {
      ctx = new Ctor();
    } catch {
      ctx = null;
      return;
    }
    master = ctx.createGain();
    master.gain.value = muted ? 0 : MASTER;
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;
    master.connect(comp);
    comp.connect(ctx.destination);
    const len = Math.floor(ctx.sampleRate * 0.2);
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i += 1) d[i] = Math.random() * 2 - 1;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  }

  function setMuted(m: boolean): void {
    muted = m;
    writeMuted(m);
    if (ctx && master) {
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(master.gain.value, t);
      master.gain.linearRampToValueAtTime(m ? 0 : MASTER, t + FADE_S);
    }
  }

  function play(name: SoundName, opts?: { intensity?: number; pan?: number }): void {
    if (!ctx || muted) return;
    const k = clamp(opts?.intensity ?? 1, 0, 1);
    if (k <= 0) return;
    const pan = clamp(opts?.pan ?? 0, -1, 1);
    const v = makeVoice(pan);
    if (!v) return;
    const t = ctx.currentTime + 0.003;
    switch (name) {
      case 'move':
        // 几乎听不见的短 click
        tone(v, 'sine', 1500, 1050, t, 0.03, 0.05 * k, 0.002);
        break;
      case 'commit':
        // 下行 sweep：记忆封存
        tone(v, 'triangle', 740, 165, t, 0.2, 0.2 * k, 0.004);
        tone(v, 'sine', 185, 92, t + 0.02, 0.16, 0.08 * k, 0.006);
        break;
      case 'echoSpawn':
        // 主 ping + 两次衰减回声（轻微失谐制造空间感）
        tone(v, 'sine', 1046.5, 1046.5, t, 0.13, 0.16 * k, 0.003);
        tone(v, 'sine', 1041, 1041, t + 0.11, 0.12, 0.07 * k, 0.003);
        tone(v, 'sine', 1052, 1052, t + 0.22, 0.11, 0.03 * k, 0.004);
        break;
      case 'plateOn':
        tone(v, 'sine', 659.25, 659.25, t, 0.09, 0.14 * k, 0.003);
        tone(v, 'sine', 987.77, 987.77, t + 0.055, 0.11, 0.12 * k, 0.003);
        break;
      case 'plateOff':
        tone(v, 'sine', 987.77, 987.77, t, 0.08, 0.1 * k, 0.003);
        tone(v, 'sine', 659.25, 659.25, t + 0.05, 0.1, 0.08 * k, 0.003);
        break;
      case 'death':
        // 短噪声爆 + 低频下坠（比常规音重 ≤3dB）
        noise(v, t, 0.12, 0.24 * k, 'bandpass', 900, 0.7);
        tone(v, 'sine', 200, 38, t, 0.32, 0.28 * k, 0.003);
        break;
      case 'win': {
        // 克制的大三和弦琶音（C5 E5 G5），慢间距 + 弱八度泛音
        const notes = [523.25, 659.25, 783.99];
        notes.forEach((f, i) => tone(v, 'sine', f, f, t + i * 0.11, 0.3, 0.12 * k, 0.012));
        tone(v, 'sine', 1046.5, 1046.5, t + 0.33, 0.4, 0.05 * k, 0.02);
        break;
      }
      case 'fail':
        // 低频闷响
        tone(v, 'sine', 100, 48, t, 0.38, 0.28 * k, 0.005);
        noise(v, t, 0.08, 0.1 * k, 'lowpass', 160, 0.5);
        break;
      case 'uiMove':
        tone(v, 'sine', 900, 900, t, 0.035, 0.06 * k, 0.002);
        break;
      case 'uiSelect':
        tone(v, 'sine', 660, 660, t, 0.05, 0.1 * k, 0.002);
        tone(v, 'sine', 990, 990, t + 0.045, 0.07, 0.1 * k, 0.002);
        break;
      case 'alert':
        // 猎手警觉：两声短促双音，1150/1217Hz 拍频制造不安
        tone(v, 'triangle', 1150, 1150, t, 0.07, 0.16 * k, 0.002);
        tone(v, 'triangle', 1217, 1217, t, 0.07, 0.12 * k, 0.002);
        tone(v, 'triangle', 1150, 1150, t + 0.11, 0.07, 0.13 * k, 0.002);
        tone(v, 'triangle', 1217, 1217, t + 0.11, 0.07, 0.1 * k, 0.002);
        break;
      case 'levelStart':
        // 暗房里缓缓亮起的五度垫音 + 一声轻 ping
        tone(v, 'triangle', 220, 220, t, 0.7, 0.09 * k, 0.12);
        tone(v, 'triangle', 330, 330, t + 0.04, 0.66, 0.06 * k, 0.14);
        tone(v, 'sine', 880, 880, t + 0.18, 0.22, 0.05 * k, 0.01);
        break;
    }
    if (v.pending === 0) release(v);
  }

  function setTension(ratio: number): void {
    const c = ctx;
    if (!c || !master) return;
    const r = clamp(ratio, 0, 1);
    if (!tGain) {
      if (r <= 0) return;
      const g = c.createGain();
      g.gain.value = 0;
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 140;
      f.connect(g);
      g.connect(master);
      const oscs: OscillatorNode[] = [];
      // 54 / 54.6Hz 慢拍频 = 隐约的心跳感
      for (const freq of [54, 54.6]) {
        const o = c.createOscillator();
        o.type = 'sine';
        o.frequency.value = freq;
        o.connect(f);
        o.start();
        oscs.push(o);
      }
      tGain = g;
      tFilter = f;
      tOscs = oscs;
    }
    const t = c.currentTime;
    tGain.gain.setTargetAtTime(TENSION_MAX * r, t, 0.45);
    if (tFilter) tFilter.frequency.setTargetAtTime(120 + 260 * r, t, 0.45);
  }

  function dispose(): void {
    for (const v of [...voices]) release(v);
    for (const o of tOscs) {
      try {
        o.stop();
      } catch {
        /* 已停止 */
      }
      try {
        o.disconnect();
      } catch {
        /* 已断开 */
      }
    }
    tOscs = [];
    if (tFilter) {
      try {
        tFilter.disconnect();
      } catch {
        /* 已断开 */
      }
      tFilter = null;
    }
    if (tGain) {
      try {
        tGain.disconnect();
      } catch {
        /* 已断开 */
      }
      tGain = null;
    }
    if (master) {
      try {
        master.disconnect();
      } catch {
        /* 已断开 */
      }
      master = null;
    }
    if (comp) {
      try {
        comp.disconnect();
      } catch {
        /* 已断开 */
      }
      comp = null;
    }
    noiseBuf = null;
    const c = ctx;
    ctx = null;
    if (c && c.state !== 'closed') void c.close().catch(() => undefined);
  }

  return {
    unlock,
    isMuted: (): boolean => muted,
    setMuted,
    toggleMute: (): boolean => {
      setMuted(!muted);
      return muted;
    },
    play,
    setTension,
    dispose,
  };
}
