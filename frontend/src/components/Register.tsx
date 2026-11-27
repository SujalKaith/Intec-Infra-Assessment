import { useMemo, useState } from 'react'
import {
  dayLabel,
  formatPhone,
  localNow,
  meridiem,
  shortDate,
  timeOf,
  toDate,
  type Appointment,
  type CallRecord,
} from '../lib/clinic'
import type { Flash } from './Schedule'

type Props = {
  appointments: Appointment[]
  calls: CallRecord[]
  flash: Flash
}

/** Right-hand column: the appointment register, and a log of past calls. */
export function Register({ appointments, calls, flash }: Props) {
  const [tab, setTab] = useState<'appointments' | 'calls'>('appointments')

  const rows = useMemo(() => {
    const now = localNow()
    const upcoming = appointments
      .filter((a) => a.status === 'booked' && a.starts_at >= now)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    const cancelled = appointments
      .filter((a) => a.status === 'cancelled')
      .sort((a, b) => (b.cancelled_at ?? '').localeCompare(a.cancelled_at ?? ''))
      .slice(0, 6)
    return { upcoming, cancelled }
  }, [appointments])

  return (
    <section className="register" aria-label="Appointments and calls">
      <header className="panel-head tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'appointments'} onClick={() => setTab('appointments')}>
          Appointments <span className="count">{rows.upcoming.length}</span>
        </button>
        <button role="tab" aria-selected={tab === 'calls'} onClick={() => setTab('calls')}>
          Call log <span className="count">{calls.length}</span>
        </button>
      </header>

      {tab === 'appointments' ? (
        <div className="register-body" role="tabpanel">
          {rows.upcoming.length === 0 && (
            <p className="empty">No upcoming appointments. Start a call to book one.</p>
          )}
          <ol className="appts">
            {rows.upcoming.map((a) => (
              <AppointmentRow key={a.id} a={a} flash={flash[a.slot_id]} />
            ))}
          </ol>
          {rows.cancelled.length > 0 && (
            <>
              <h3 className="sub">Cancelled</h3>
              <ol className="appts">
                {rows.cancelled.map((a) => (
                  <AppointmentRow key={a.id} a={a} flash={flash[a.slot_id]} />
                ))}
              </ol>
            </>
          )}
        </div>
      ) : (
        <div className="register-body" role="tabpanel">
          {calls.length === 0 && <p className="empty">Calls appear here after they end.</p>}
          <ol className="calls">
            {calls.map((c) => (
              <CallRow key={c.session_id} c={c} />
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}

function AppointmentRow({ a, flash }: { a: Appointment; flash?: 'booked' | 'cancelled' }) {
  const d = toDate(a.starts_at)
  const cancelled = a.status === 'cancelled'
  const justNow = (flash === 'booked' && !cancelled) || (flash === 'cancelled' && cancelled)
  return (
    <li className={`appt ${cancelled ? 'is-cancelled' : ''} ${justNow ? `flash-${flash}` : ''}`}>
      <div className="when">
        <span className="when-time">
          {timeOf(a.starts_at)}
          <small>{meridiem(a.starts_at)}</small>
        </span>
        <span className="when-day">
          {dayLabel(d)}, {shortDate(d)}
        </span>
      </div>
      <div className="who">
        <span className="who-name">{a.patient_name}</span>
        <span className="who-phone">{formatPhone(a.phone)}</span>
      </div>
      <div className="with">
        <span>{a.doctor_name}</span>
        <span className="with-meta">Room {a.room}</span>
      </div>
      {justNow && <span className="badge">{cancelled ? 'Just cancelled' : 'Just booked'}</span>}
    </li>
  )
}

function CallRow({ c }: { c: CallRecord }) {
  const [open, setOpen] = useState(false)
  const started = toDate(c.started_at)
  const secs = c.ended_at ? Math.max(0, (toDate(c.ended_at).getTime() - started.getTime()) / 1000) : 0
  const tools = c.transcript.filter((t) => t.role === 'tool').map((t) => t.text)
  const outcome = tools.includes('book_appointment')
    ? 'Booked'
    : tools.includes('cancel_appointment')
      ? 'Cancelled'
      : tools.includes('check_doctor_availability')
        ? 'Enquiry'
        : 'No action'
  return (
    <li className="call">
      <button className="call-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="call-when">
          {dayLabel(started)}, {timeOf(c.started_at)} {meridiem(c.started_at)}
        </span>
        <span className="call-len">
          {Math.floor(secs / 60)}:{String(Math.round(secs % 60)).padStart(2, '0')}
        </span>
        <span className={`call-outcome o-${outcome.toLowerCase().replace(' ', '-')}`}>{outcome}</span>
      </button>
      {open && (
        <ol className="call-lines">
          {c.transcript.map((t, i) =>
            t.role === 'tool' ? (
              <li key={i} className="line tool">
                {t.text.replaceAll('_', ' ')}
              </li>
            ) : (
              <li key={i} className={`line ${t.role === 'user' ? 'caller' : 'agent'}`}>
                {t.text}
              </li>
            ),
          )}
        </ol>
      )}
    </li>
  )
}
