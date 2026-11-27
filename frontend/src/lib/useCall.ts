import { PipecatClient } from '@pipecat-ai/client-js'
import { SmallWebRTCTransport } from '@pipecat-ai/small-webrtc-transport'
import { useCallback, useEffect, useRef, useState } from 'react'
import { playConnected, playHangup, startRingback } from './sounds'

export type CallState = 'idle' | 'ringing' | 'live' | 'ended' | 'failed'

export type Line = {
  id: string
  who: 'caller' | 'agent'
  text: string
  /** Interim STT text that may still change. */
  pending?: boolean
}

export type Speaker = 'caller' | 'agent' | null

/**
 * One browser call to the Pipecat bot over SmallWebRTC.
 *
 * The bot streams RTVI events back on the WebRTC data channel: what the caller
 * said (interim + final transcripts), what the agent is saying (sentence by
 * sentence), and who is speaking. This hook turns those into UI state.
 */
export function useCall() {
  const [state, setState] = useState<CallState>('idle')
  const [lines, setLines] = useState<Line[]>([])
  const [speaker, setSpeaker] = useState<Speaker>(null)
  const [muted, setMuted] = useState(false)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tracks, setTracks] = useState<{ mic?: MediaStreamTrack; bot?: MediaStreamTrack }>({})

  const clientRef = useRef<PipecatClient | null>(null)
  const stopRingRef = useRef<(() => void) | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const seenSegments = useRef(new Set<number>())
  const stateRef = useRef<CallState>('idle')
  stateRef.current = state

  const stopRing = () => {
    stopRingRef.current?.()
    stopRingRef.current = null
  }

  const addCallerText = useCallback((text: string, final: boolean) => {
    setLines((prev) => {
      const last = prev[prev.length - 1]
      // Interim results replace the pending line; the final one settles it.
      if (last?.who === 'caller' && last.pending) {
        return [...prev.slice(0, -1), { ...last, text, pending: !final }]
      }
      return [...prev, { id: crypto.randomUUID(), who: 'caller', text, pending: !final }]
    })
  }, [])

  const addAgentText = useCallback((text: string) => {
    setLines((prev) => {
      const last = prev[prev.length - 1]
      if (last?.who === 'agent') {
        return [...prev.slice(0, -1), { ...last, text: `${last.text} ${text}`.trim() }]
      }
      return [...prev, { id: crypto.randomUUID(), who: 'agent', text }]
    })
  }, [])

  const finish = useCallback((next: CallState) => {
    stopRing()
    if (stateRef.current === 'live' || stateRef.current === 'ringing') playHangup()
    setSpeaker(null)
    setState(next)
    setTracks({})
    clientRef.current = null
  }, [])

  const start = useCallback(async () => {
    if (clientRef.current) return
    setLines([])
    setError(null)
    setMuted(false)
    setStartedAt(null)
    seenSegments.current.clear()
    setState('ringing')
    stopRingRef.current = startRingback()

    const client = new PipecatClient({
      transport: new SmallWebRTCTransport(),
      enableMic: true,
      enableCam: false,
      callbacks: {
        onBotReady: () => {
          stopRing()
          playConnected()
          setStartedAt(Date.now())
          setState('live')
        },
        onUserTranscript: (data) => addCallerText(data.text, data.final),
        onBotOutput: (data) => {
          // Each sentence arrives once as "new", then again as its words are spoken.
          if (data.segment_id !== undefined) {
            if (seenSegments.current.has(data.segment_id)) return
            seenSegments.current.add(data.segment_id)
          }
          if (data.text?.trim()) addAgentText(data.text.trim())
        },
        onUserStartedSpeaking: () => setSpeaker('caller'),
        onUserStoppedSpeaking: () => setSpeaker((s) => (s === 'caller' ? null : s)),
        onBotStartedSpeaking: () => setSpeaker('agent'),
        onBotStoppedSpeaking: () => setSpeaker((s) => (s === 'agent' ? null : s)),
        onTrackStarted: (track, participant) => {
          if (track.kind !== 'audio') return
          if (participant?.local) {
            setTracks((t) => ({ ...t, mic: track }))
          } else {
            setTracks((t) => ({ ...t, bot: track }))
            if (audioRef.current) {
              audioRef.current.srcObject = new MediaStream([track])
              void audioRef.current.play().catch(() => {})
            }
          }
        },
        onDisconnected: () => finish(stateRef.current === 'ringing' ? 'failed' : 'ended'),
        onError: (msg) => setError(String((msg.data as { message?: string })?.message ?? 'Call failed')),
      },
    })
    clientRef.current = client

    try {
      await client.initDevices()
      await client.connect({
        endpoint: '/start',
        requestData: { createDailyRoom: false, enableDefaultIceServers: true, transport: 'webrtc' },
      })
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e)
      setError(
        /permission|denied|notallowed/i.test(message)
          ? 'Microphone access is blocked. Allow it in the browser and try again.'
          : 'Could not reach the agent. Is the backend running on port 7860?',
      )
      try {
        await client.disconnect()
      } catch {
        /* already closed */
      }
      finish('failed')
    }
  }, [addAgentText, addCallerText, finish])

  const hangUp = useCallback(async () => {
    const client = clientRef.current
    if (!client) return
    try {
      await client.disconnect()
    } finally {
      finish('ended')
    }
  }, [finish])

  const toggleMute = useCallback(() => {
    const client = clientRef.current
    if (!client) return
    const next = !muted
    client.enableMic(!next)
    setMuted(next)
  }, [muted])

  const dismiss = useCallback(() => {
    if (clientRef.current) return
    setState('idle')
  }, [])

  useEffect(() => () => void clientRef.current?.disconnect(), [])

  return { state, lines, speaker, muted, startedAt, error, tracks, audioRef, start, hangUp, toggleMute, dismiss }
}
