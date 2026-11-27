import { useMemo } from 'react'
import {
  dayKey,
  dayLabel,
  initials,
  meridiem,
  shortDate,
  startOfDay,
  timeOf,
  toDate,
  type Doctor,
  type Slot,
} from '../lib/clinic'

export type Flash = Record<string, 'booked' | 'cancelled'>

type Props = {
  doctors: Doctor[]
  slots: Slot[]
  day: string
  onDay: (day: string) => void
  flash: Flash
  lookingAt: string[]
  agentName: string
}

const DAYS = 7

export function Schedule({ doctors, slots, day, onDay, flash, lookingAt, agentName }: Props) {
  const days = useMemo(() => {
    const today = startOfDay(new Date())
    return Array.from({ length: DAYS }, (_, i) => new Date(today.getTime() + i * 86_400_000))
  }, [])

  const byDay = useMemo(() => {
    const map = new Map<string, Slot[]>()
    for (const s of slots) {
      const k = dayKey(toDate(s.starts_at))
      map.set(k, [...(map.get(k) ?? []), s])
    }
    return map
  }, [slots])

  const todays = byDay.get(day) ?? []
  const times = useMemo(
    () => [...new Set(todays.map((s) => s.starts_at.slice(11)))].sort(),
    [todays],
  )
  const morning = times.filter((t) => t < '13:00')
  const evening = times.filter((t) => t >= '13:00')

  return (
    <section className="schedule" aria-labelledby="schedule-title">
      <header className="panel-head">
        <h2 id="schedule-title">Doctors and open slots</h2>
        <div className="days" role="tablist" aria-label="Day">
          {days.map((d) => {
            const k = dayKey(d)
            const daySlots = byDay.get(k) ?? []
            const open = daySlots.filter((s) => !s.booked).length
            return (
              <button
                key={k}
                role="tab"
                aria-selected={k === day}
                className="day"
                onClick={() => onDay(k)}
              >
                <span className="day-name">{dayLabel(d)}</span>
                <span className="day-date">{shortDate(d)}</span>
                <span className="day-open" aria-label={`${open} open`}>
                  {open}
                </span>
              </button>
            )
          })}
        </div>
      </header>

      <div className="grid-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th scope="col" className="doc-col">
                <span className="sr-only">Doctor</span>
              </th>
              {morning.map((t) => (
                <th scope="col" key={t}>
                  {timeOf(`${day}T${t}`)}
                  <span className="pm">{meridiem(`${day}T${t}`)}</span>
                </th>
              ))}
              {morning.length > 0 && evening.length > 0 && <th className="break" aria-hidden />}
              {evening.map((t) => (
                <th scope="col" key={t}>
                  {timeOf(`${day}T${t}`)}
                  <span className="pm">{meridiem(`${day}T${t}`)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {doctors.map((doc) => {
              const mine = todays.filter((s) => s.doctor_id === doc.id)
              const at = new Map(mine.map((s) => [s.starts_at.slice(11), s]))
              const looking = lookingAt.includes(doc.id)
              const cell = (t: string) => {
                const s = at.get(t)
                if (!s) return <td key={t} className="cell off" aria-label="Not in clinic" />
                const f = flash[s.id]
                const label = `${doc.name}, ${timeOf(s.starts_at)} ${meridiem(s.starts_at)}: ${
                  s.booked ? 'booked' : 'open'
                }`
                return (
                  <td
                    key={t}
                    className={`cell ${s.booked ? 'taken' : 'open'} ${f ? `flash-${f}` : ''}`}
                    aria-label={label}
                    title={label}
                  >
                    <span />
                  </td>
                )
              }
              return (
                <tr key={doc.id} className={looking ? 'looking' : undefined}>
                  <th scope="row" className="doc">
                    <span className="doc-mark" aria-hidden>
                      {initials(doc.name)}
                    </span>
                    <span className="doc-text">
                      <span className="doc-name">{doc.name}</span>
                      <span className="doc-meta">
                        {doc.speciality}, room {doc.room}
                      </span>
                    </span>
                    {looking && (
                      <span className="looking-tag">{agentName} is checking</span>
                    )}
                  </th>
                  {morning.map(cell)}
                  {morning.length > 0 && evening.length > 0 && <td className="break" aria-hidden />}
                  {evening.map(cell)}
                </tr>
              )
            })}
          </tbody>
        </table>
        {todays.length === 0 && doctors.length > 0 && (
          <p className="empty">No clinic hours on this day.</p>
        )}
      </div>

      <footer className="legend" aria-hidden>
        <span>
          <i className="sw open" /> Open
        </span>
        <span>
          <i className="sw taken" /> Booked
        </span>
        <span>
          <i className="sw off" /> Not in clinic
        </span>
      </footer>
    </section>
  )
}
