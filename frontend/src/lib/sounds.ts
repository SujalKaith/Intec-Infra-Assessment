/**
 * Call sounds synthesised with Web Audio, so there are no audio files to ship.
 * Ringback follows the Indian pattern: 400 Hz, two short rings, then a pause.
 */
let ctx: AudioContext | null = null
const audio = () => (ctx ??= new AudioContext())

function tone(freq: number, start: number, duration: number, gain = 0.07, ac = audio()) {
  const osc = ac.createOscillator()
  const amp = ac.createGain()
  osc.frequency.value = freq
  osc.type = 'sine'
  amp.gain.setValueAtTime(0, start)
  amp.gain.linearRampToValueAtTime(gain, start + 0.02)
  amp.gain.setValueAtTime(gain, start + duration - 0.03)
  amp.gain.linearRampToValueAtTime(0, start + duration)
  osc.connect(amp).connect(ac.destination)
  osc.start(start)
  osc.stop(start + duration)
}

/** Starts ringback; returns a function that stops it. */
export function startRingback(): () => void {
  const ac = audio()
  void ac.resume()
  let stopped = false
  const ring = () => {
    if (stopped) return
    const t = ac.currentTime + 0.05
    tone(400, t, 0.4)
    tone(450, t, 0.4, 0.035)
    tone(400, t + 0.6, 0.4)
    tone(450, t + 0.6, 0.4, 0.035)
  }
  ring()
  const id = window.setInterval(ring, 2000)
  return () => {
    stopped = true
    window.clearInterval(id)
  }
}

export function playConnected() {
  const ac = audio()
  const t = ac.currentTime + 0.02
  tone(880, t, 0.08, 0.05)
  tone(1320, t + 0.1, 0.12, 0.05)
}

export function playHangup() {
  const ac = audio()
  const t = ac.currentTime + 0.02
  for (let i = 0; i < 3; i++) tone(480, t + i * 0.32, 0.2, 0.06)
}

export function playChime() {
  const ac = audio()
  const t = ac.currentTime + 0.02
  tone(660, t, 0.16, 0.04)
  tone(990, t + 0.12, 0.28, 0.04)
}
