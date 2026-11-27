import { useEffect, useRef } from 'react'
import type { CallState, Speaker } from '../lib/useCall'

type Props = {
  state: CallState
  speaker: Speaker
  mic?: MediaStreamTrack
  bot?: MediaStreamTrack
}

const COLORS = { caller: '#F2B33D', agent: '#7FE0C4', idle: '#3E6B60' }

/**
 * The call's audio drawn as a patient-monitor trace.
 *
 * At rest the line beats like a slow heart rhythm. When someone talks, their
 * voice level drives the trace instead: amber for the caller, mint for the agent.
 * Each column of the canvas is one sample; the newest is on the right and a
 * short gap ahead of the write head mimics a monitor's sweep.
 */
export function VitalsTrace({ state, speaker, mic, bot }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const speakerRef = useRef<Speaker>(speaker)
  speakerRef.current = speaker

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const g = canvas.getContext('2d')
    if (!g) return

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const ac = new AudioContext()
    const meter = (track?: MediaStreamTrack) => {
      if (!track) return null
      const analyser = ac.createAnalyser()
      analyser.fftSize = 512
      ac.createMediaStreamSource(new MediaStream([track])).connect(analyser)
      return { analyser, buf: new Float32Array(analyser.fftSize) }
    }
    const meters = { caller: meter(mic), agent: meter(bot) }
    const level = (m: ReturnType<typeof meter>) => {
      if (!m) return 0
      m.analyser.getFloatTimeDomainData(m.buf)
      let sum = 0
      for (const v of m.buf) sum += v * v
      return Math.sqrt(sum / m.buf.length)
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let w = 0
    let h = 0
    const resize = () => {
      w = canvas.clientWidth
      h = canvas.clientHeight
      canvas.width = w * dpr
      canvas.height = h * dpr
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(canvas)

    const STEP = 2 // px per sample
    const samples: { y: number; c: string }[] = []
    let head = 0
    let beat = 0
    let raf = 0
    let last = performance.now()

    // One PQRST complex, 0..1 phase -> offset (negative is up)
    const heartbeat = (p: number) => {
      if (p < 0.1) return -Math.sin((p / 0.1) * Math.PI) * 0.08
      if (p < 0.16) return 0
      if (p < 0.19) return ((p - 0.16) / 0.03) * 0.12
      if (p < 0.23) return 0.12 - ((p - 0.19) / 0.04) * 1.12
      if (p < 0.27) return -1 + ((p - 0.23) / 0.04) * 1.3
      if (p < 0.3) return 0.3 - ((p - 0.27) / 0.03) * 0.3
      if (p < 0.42) return 0
      if (p < 0.58) return -Math.sin(((p - 0.42) / 0.16) * Math.PI) * 0.2
      return 0
    }

    const frame = (now: number) => {
      const dt = Math.min(now - last, 64)
      last = now
      const cols = Math.max(1, Math.floor(w / STEP))
      const callerLv = level(meters.caller)
      const agentLv = level(meters.agent)
      const who = speakerRef.current ?? (agentLv > 0.02 ? 'agent' : callerLv > 0.03 ? 'caller' : null)
      const advance = Math.max(1, Math.round(dt / 12))

      for (let i = 0; i < advance; i++) {
        let y: number
        let c: string
        if (who) {
          const lv = who === 'agent' ? agentLv : callerLv
          const amp = Math.min(1, lv * 7)
          y = (Math.random() * 2 - 1) * amp * 0.9 + Math.sin(now / 37 + i) * amp * 0.25
          c = COLORS[who]
        } else {
          beat = (beat + 12 / 1000 / (state === 'live' ? 0.95 : 0.8)) % 1
          y = state === 'ringing' || state === 'live' ? heartbeat(beat) : 0
          c = COLORS.idle
        }
        samples[head] = { y, c }
        head = (head + 1) % cols
      }

      g.clearRect(0, 0, w, h)
      // faint monitor grid
      g.strokeStyle = 'rgba(127, 224, 196, 0.06)'
      g.lineWidth = 1
      for (let x = 0; x < w; x += 16) {
        g.beginPath()
        g.moveTo(x + 0.5, 0)
        g.lineTo(x + 0.5, h)
        g.stroke()
      }
      for (let y = 0; y < h; y += 16) {
        g.beginPath()
        g.moveTo(0, y + 0.5)
        g.lineTo(w, y + 0.5)
        g.stroke()
      }

      const mid = h / 2
      const scale = h * 0.42
      g.lineWidth = 1.75
      g.lineJoin = 'round'
      const gap = 10
      for (let x = 1; x < cols; x++) {
        const dist = (x - head + cols) % cols
        if (dist < gap) continue // sweep gap ahead of the write head
        const a = samples[x - 1]
        const b = samples[x]
        if (!a || !b) continue
        g.strokeStyle = b.c
        g.globalAlpha = 0.35 + 0.65 * (dist / cols)
        g.beginPath()
        g.moveTo((x - 1) * STEP, mid + a.y * scale)
        g.lineTo(x * STEP, mid + b.y * scale)
        g.stroke()
      }
      g.globalAlpha = 1
      // write head
      const hx = ((head - 1 + cols) % cols) * STEP
      const hs = samples[(head - 1 + cols) % cols]
      if (hs) {
        g.fillStyle = hs.c
        g.shadowColor = hs.c
        g.shadowBlur = 8
        g.beginPath()
        g.arc(hx, mid + hs.y * scale, 2.4, 0, Math.PI * 2)
        g.fill()
        g.shadowBlur = 0
      }

      if (!reduceMotion) raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    const slow = reduceMotion ? window.setInterval(() => frame(performance.now()), 120) : 0

    return () => {
      cancelAnimationFrame(raf)
      window.clearInterval(slow)
      ro.disconnect()
      void ac.close()
    }
  }, [mic, bot, state])

  return <canvas ref={canvasRef} className="trace" aria-hidden="true" />
}
