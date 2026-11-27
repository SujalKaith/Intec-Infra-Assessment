import { useEffect, useRef, useState } from 'react'
import { dayLabel, formatPhone, meridiem, shortDate, timeOf, toDate, type Appointment } from '../lib/clinic'
import type { useCall } from '../lib/useCall'
import { VitalsTrace } from './VitalsTrace'

type Call = ReturnType<typeof useCall>

export type Receipt = { kind: 'booked' | 'cancelled'; appt: Appointment }

type Props = {
  call: Call
  clinicName: string
  agentName: string
  receipt: Receipt | null
  activity: string | null
}

const STATUS: Record<Call['state'], string> = {
  idle: '',
  ringing: 'Calling…',
  live: '',
  ended: 'Call ended',
  failed: 'Call failed',
}

export function Phone({ call, clinicName, agentName, receipt, activity }: Props) {
  const { state, lines, speaker, muted, startedAt, error, tracks } = call
  const elapsed = useElapsed(startedAt, state === 'live')
  const scrollRef = useRef<HTMLOListElement>(null)
  const endRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [lines, receipt])

  useEffect(() => {
    if (state === 'ringing' || state === 'live') endRef.current?.focus()
    if (state === 'ended' || state === 'failed') closeRef.current?.focus()
  }, [state])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (state === 'ended' || state === 'failed') call.dismiss()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state, call])

  const status =
    state === 'live'
      ? speaker === 'agent'
        ? `${agentName} is speaking`
        : speaker === 'caller'
          ? 'Listening'
          : activity ?? `${agentName}, front desk`
      : STATUS[state]

  return (
    <div className={`phone-layer state-${state}`} role="dialog" aria-modal="false" aria-label="Call">
      <div className="phone">
        <div className="phone-notch" aria-hidden />

        <header className="phone-head">
          <div className="caller-mark" aria-hidden>
            <svg viewBox="0 0 24 24">
              <path d="M3 12.5h4.5l2-5 3.5 10 2.5-7.5 1.5 2.5H21" />
            </svg>
          </div>
          <h2 className="caller-name">{clinicName}</h2>
          <p className="caller-status" aria-live="polite">
            {status}
          </p>
          <p className="timer" aria-label="Call duration">
            {state === 'live' || state === 'ended' ? elapsed : ' '}
          </p>
        </header>

        <VitalsTrace state={state} speaker={speaker} mic={tracks.mic} bot={tracks.bot} />

        <ol className="transcript" ref={scrollRef} aria-live="polite" aria-label="Live transcript">
          {state === 'ringing' && <li className="hint">Connecting to {agentName}…</li>}
          {lines.map((l) => (
            <li key={l.id} className={`bubble ${l.who} ${l.pending ? 'pending' : ''}`}>
              {l.text}
            </li>
          ))}
          {receipt && <ReceiptCard receipt={receipt} />}
          {error && <li className="hint error">{error}</li>}
        </ol>

        <footer className="controls">
          {state === 'ringing' || state === 'live' ? (
            <>
              <button
                className={`ctl mute ${muted ? 'on' : ''}`}
                onClick={call.toggleMute}
                aria-pressed={muted}
                disabled={state !== 'live'}
              >
                <MicIcon off={muted} />
                <span>{muted ? 'Unmute' : 'Mute'}</span>
              </button>
              <button className="ctl hang" onClick={call.hangUp} ref={endRef}>
                <HangIcon />
                <span>End</span>
              </button>
            </>
          ) : (
            <>
              <button className="ctl ghost" onClick={call.dismiss} ref={closeRef}>
                <span>Close</span>
              </button>
              <button className="ctl redial" onClick={call.start}>
                <PhoneIcon />
                <span>Call again</span>
              </button>
            </>
          )}
        </footer>
      </div>
      {/* Bot audio plays through this element */}
      <audio ref={call.audioRef} autoPlay />
    </div>
  )
}

function ReceiptCard({ receipt }: { receipt: Receipt }) {
  const { appt, kind } = receipt
  const d = toDate(appt.starts_at)
  return (
    <li className={`receipt ${kind}`}>
      <p className="receipt-kind">{kind === 'booked' ? 'Appointment booked' : 'Appointment cancelled'}</p>
      <p className="receipt-time">
        {dayLabel(d)}, {shortDate(d)} at {timeOf(appt.starts_at)} {meridiem(appt.starts_at)}
      </p>
      <dl>
        <div>
          <dt>Doctor</dt>
          <dd>{appt.doctor_name}</dd>
        </div>
        <div>
          <dt>Patient</dt>
          <dd>{appt.patient_name}</dd>
        </div>
        <div>
          <dt>Mobile</dt>
          <dd>{formatPhone(appt.phone)}</dd>
        </div>
        <div>
          <dt>Room</dt>
          <dd>{appt.room}</dd>
        </div>
      </dl>
      <p className="receipt-ref">Ref {appt.id}</p>
    </li>
  )
}

function useElapsed(since: number | null, running: boolean) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(id)
  }, [running])
  if (!since) return '0:00'
  const s = Math.max(0, Math.floor((now - since) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

const MicIcon = ({ off }: { off: boolean }) => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
    {off && <path d="M4 4l16 16" />}
  </svg>
)

const HangIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M3.5 14.5c4.7-4 12.3-4 17 0l-1.8 2.4-3.4-1.3-.4-2.6c-2-.6-3.8-.6-5.8 0l-.4 2.6-3.4 1.3z" />
  </svg>
)

const PhoneIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden>
    <path d="M6.6 3.5l2.6 3.2-1.4 2.6a12 12 0 0 0 6.9 6.9l2.6-1.4 3.2 2.6-1.3 3.1c-8.3.4-15.4-6.7-15-15z" />
  </svg>
)
