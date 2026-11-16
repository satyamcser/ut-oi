// Gentle ambient sound, generated on the device (no audio files): a soft
// lo-fi chord loop with little plucks, or rain. Off by default; browsers only
// let it start after a tap, so it never autoplays loudly.
export type AmbientKind = 'off' | 'music' | 'rain'

let ctx: AudioContext | null = null
let master: GainNode | null = null
let stopCurrent: (() => void) | null = null
let current: AmbientKind = 'off'

const CHORDS = [
  [261.63, 329.63, 392.0, 493.88], // Cmaj7
  [220.0, 261.63, 329.63, 392.0], // Am7
  [174.61, 220.0, 261.63, 329.63], // Fmaj7
  [196.0, 246.94, 293.66, 329.63], // G6
]
const PENTA = [523.25, 587.33, 659.25, 783.99, 880.0]

function ensure(): AudioContext {
  if (!ctx) {
    ctx = new AudioContext()
    master = ctx.createGain()
    master.gain.value = 0
    master.connect(ctx.destination)
  }
  return ctx
}

function music(ac: AudioContext, out: GainNode): () => void {
  let step = 0
  let alive = true
  const pad = (freq: number, at: number, dur: number) => {
    const o = ac.createOscillator()
    const g = ac.createGain()
    o.type = 'triangle'
    o.frequency.value = freq / 2
    o.detune.value = (Math.random() - 0.5) * 8
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(0.05, at + 0.8)
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur)
    o.connect(g).connect(out)
    o.start(at)
    o.stop(at + dur + 0.1)
  }
  const pluck = (freq: number, at: number) => {
    const o = ac.createOscillator()
    const g = ac.createGain()
    o.type = 'sine'
    o.frequency.value = freq
    g.gain.setValueAtTime(0.0001, at)
    g.gain.exponentialRampToValueAtTime(0.035, at + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, at + 1.4)
    o.connect(g).connect(out)
    o.start(at)
    o.stop(at + 1.5)
  }
  const bar = () => {
    if (!alive) return
    const t = ac.currentTime + 0.05
    CHORDS[step % CHORDS.length].forEach((f) => pad(f, t, 4.2))
    for (let i = 0; i < 4; i++) if (Math.random() < 0.55) pluck(PENTA[Math.floor(Math.random() * PENTA.length)], t + i + Math.random() * 0.3)
    step++
  }
  bar()
  const id = setInterval(bar, 4000)
  return () => {
    alive = false
    clearInterval(id)
  }
}

function rain(ac: AudioContext, out: GainNode): () => void {
  const len = ac.sampleRate * 2
  const buf = ac.createBuffer(1, len, ac.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
  const src = ac.createBufferSource()
  src.buffer = buf
  src.loop = true
  const lp = ac.createBiquadFilter()
  lp.type = 'lowpass'
  lp.frequency.value = 1400
  const g = ac.createGain()
  g.gain.value = 0.09
  src.connect(lp).connect(g).connect(out)
  src.start()
  // the odd heavier drop
  const drip = setInterval(() => {
    const o = ac.createOscillator()
    const dg = ac.createGain()
    const t = ac.currentTime
    o.frequency.setValueAtTime(900 + Math.random() * 900, t)
    o.frequency.exponentialRampToValueAtTime(300, t + 0.08)
    dg.gain.setValueAtTime(0.02, t)
    dg.gain.exponentialRampToValueAtTime(0.0001, t + 0.1)
    o.connect(dg).connect(out)
    o.start(t)
    o.stop(t + 0.12)
  }, 700)
  return () => {
    clearInterval(drip)
    src.stop()
  }
}

/** Switches the ambient sound. Safe to call repeatedly; quietly does nothing without audio support. */
export function setAmbient(kind: AmbientKind) {
  if (kind === current) return
  current = kind
  try {
    stopCurrent?.()
    stopCurrent = null
    if (kind === 'off') {
      if (ctx && master) master.gain.setTargetAtTime(0, ctx.currentTime, 0.3)
      return
    }
    const ac = ensure()
    void ac.resume()
    master!.gain.setTargetAtTime(kind === 'music' ? 0.7 : 1, ac.currentTime, 0.8)
    stopCurrent = kind === 'music' ? music(ac, master!) : rain(ac, master!)
  } catch {
    current = 'off'
  }
}

/** Browsers start audio suspended until a tap; call this from any user gesture. */
export function resumeAmbient() {
  if (ctx && ctx.state === 'suspended' && current !== 'off') void ctx.resume()
}
