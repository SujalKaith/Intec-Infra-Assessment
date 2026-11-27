import { useCallback, useEffect, useRef, useState } from 'react'
import { Phone, type Receipt } from './components/Phone'
import { Register } from './components/Register'
import { Schedule, type Flash } from './components/Schedule'
import { dayKey, type ClinicEvent, useClinic } from './lib/clinic'
import { playChime } from './lib/sounds'
import { useCall } from './lib/useCall'

const CLINIC = 'Sunrise Clinic'
const AGENT = 'Asha'

const TOOL_LABEL: Record<string, string> = {
  check_doctor_availability: 'Checking the schedule',
  book_appointment: 'Booking the slot',
  find_my_appointments: 'Looking up your bookings',
  cancel_appointment: 'Cancelling',
}

export default function App() {
  const call = useCall()
  const [day, setDay] = useState(() => dayKey(new Date()))
  const [flash, setFlash] = useState<Flash>({})
  const [lookingAt, setLookingAt] = useState<string[]>([])
  const [receipt, setReceipt] = useState<Receipt | null>(null)
  const [activity, setActivity] = useState<string | null>(null)
  const timers = useRef<number[]>([])
  const callActive = call.state === 'ringing' || call.state === 'live'
  const callActiveRef = useRef(callActive)
  callActiveRef.current = callActive

  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms))

  const onEvent = useCallback((e: ClinicEvent) => {
    if (e.type === 'appointment.booked' || e.type === 'appointment.cancelled') {
      const kind = e.type === 'appointment.booked' ? 'booked' : 'cancelled'
      const slot = e.data.slot_id
      setFlash((f) => ({ ...f, [slot]: kind }))
      later(() => setFlash(({ [slot]: _, ...rest }) => rest), 6000)
      setDay(e.data.starts_at.slice(0, 10))
      setLookingAt([])
      setActivity(null)
      if (callActiveRef.current) setReceipt({ kind, appt: e.data })
      playChime()
    }
    if (e.type === 'agent.tool') {
      setActivity(TOOL_LABEL[e.data.tool] ?? null)
      later(() => setActivity(null), 4000)
      if (e.data.doctor_ids?.length) {
        setLookingAt(e.data.doctor_ids.length < 6 ? e.data.doctor_ids : [])
        if (e.data.date) setDay(e.data.date)
        later(() => setLookingAt([]), 8000)
      }
    }
    if (e.type === 'data.reset') setReceipt(null)
  }, [])

  const clinic = useClinic(onEvent)

  useEffect(() => {
    if (call.state === 'ringing') setReceipt(null)
    if (call.state === 'ended') clinic.refresh()
  }, [call.state]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  // Open on the first day that still has free slots (late evening, that is tomorrow).
  const pickedDay = useRef(false)
  useEffect(() => {
    if (pickedDay.current || clinic.slots.length === 0) return
    pickedDay.current = true
    const first = clinic.slots.find((s) => !s.booked)
    if (first) setDay(first.starts_at.slice(0, 10))
  }, [clinic.slots])

  const phoneOpen = call.state !== 'idle'

  return (
    <div className={`app ${phoneOpen ? 'with-phone' : ''}`}>
      <header className="top">
        <div className="brand">
          <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden>
            <rect width="32" height="32" rx="9" />
            <path d="M4 17h7l2.5-6 4 12 3-9 1.5 3H28" />
          </svg>
          <div>
            <h1>{CLINIC}</h1>
            <p className="brand-sub">Front desk</p>
          </div>
        </div>

        <div className="top-actions">
          <span className={`backend ${clinic.online === false ? 'down' : ''}`} role="status">
            {clinic.online === false ? 'Backend offline' : `${AGENT} is on the desk`}
          </span>
          <button className="btn quiet" onClick={clinic.reset} disabled={callActive}>
            Reset demo data
          </button>
          <button className="btn call" onClick={call.start} disabled={callActive}>
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="M6.6 3.5l2.6 3.2-1.4 2.6a12 12 0 0 0 6.9 6.9l2.6-1.4 3.2 2.6-1.3 3.1c-8.3.4-15.4-6.7-15-15z" />
            </svg>
            Try call
          </button>
        </div>
      </header>

      <main className="board">
        <Schedule
          doctors={clinic.doctors}
          slots={clinic.slots}
          day={day}
          onDay={setDay}
          flash={flash}
          lookingAt={lookingAt}
          agentName={AGENT}
        />
        <Register appointments={clinic.appointments} calls={clinic.calls} flash={flash} />
      </main>

      {phoneOpen && (
        <Phone call={call} clinicName={CLINIC} agentName={AGENT} receipt={receipt} activity={activity} />
      )}
    </div>
  )
}
