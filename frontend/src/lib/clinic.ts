import { useCallback, useEffect, useRef, useState } from 'react'

export type Doctor = { id: string; name: string; speciality: string; room: string }
export type Slot = { id: string; doctor_id: string; starts_at: string; booked: boolean }
export type Appointment = {
  id: string
  patient_name: string
  phone: string
  status: 'booked' | 'cancelled'
  created_at: string
  cancelled_at: string | null
  slot_id: string
  starts_at: string
  doctor_id: string
  doctor_name: string
  speciality: string
  room: string
}
export type CallRecord = {
  session_id: string
  started_at: string
  ended_at: string | null
  transcript: { role: 'user' | 'assistant' | 'tool'; text: string }[]
}

export type ClinicEvent =
  | { type: 'appointment.booked' | 'appointment.cancelled'; data: Appointment; at: string }
  | {
      type: 'agent.tool'
      data: { tool: string; detail: string; doctor_ids?: string[]; date?: string | null }
      at: string
    }
  | { type: 'call.connected' | 'call.ended'; data: { session_id: string }; at: string }
  | { type: 'data.reset'; data: object; at: string }

const getJSON = async <T,>(url: string): Promise<T> => {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url} → ${res.status}`)
  return res.json()
}

/**
 * Clinic data plus a live event stream. Every booking, cancellation and tool
 * call the agent makes arrives over Server-Sent Events; we refetch the small
 * tables when data changes, and hand each event to `onEvent` for highlights.
 */
export function useClinic(onEvent: (e: ClinicEvent) => void) {
  const [doctors, setDoctors] = useState<Doctor[]>([])
  const [slots, setSlots] = useState<Slot[]>([])
  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [calls, setCalls] = useState<CallRecord[]>([])
  const [online, setOnline] = useState<boolean | null>(null)
  const onEventRef = useRef(onEvent)
  onEventRef.current = onEvent

  const refresh = useCallback(async () => {
    try {
      const [d, a, c] = await Promise.all([
        getJSON<{ doctors: Doctor[]; slots: Slot[] }>(base() + 'api/doctors'),
        getJSON<{ appointments: Appointment[] }>(base() + 'api/appointments'),
        getJSON<{ calls: CallRecord[] }>(base() + 'api/calls'),
      ])
      setDoctors(d.doctors)
      setSlots(d.slots)
      setAppointments(a.appointments)
      setCalls(c.calls)
      setOnline(true)
    } catch {
      setOnline(false)
    }
  }, [])

  useEffect(() => {
    refresh()
    const source = new EventSource(base() + 'api/events')
    source.onopen = () => {
      setOnline(true)
      refresh()
    }
    source.onerror = () => setOnline(false)
    source.onmessage = (msg) => {
      const event = JSON.parse(msg.data) as ClinicEvent
      onEventRef.current(event)
      if (event.type !== 'agent.tool' && event.type !== 'call.connected') refresh()
    }
    return () => source.close()
  }, [refresh])

  const reset = useCallback(async () => {
    await fetch(base() + 'api/reset', { method: 'POST' })
    refresh()
  }, [refresh])

  return { doctors, slots, appointments, calls, online, refresh, reset }
}

/** API root: '/' in dev (Vite proxy), '/' as well when served by the backend at /app/. */
export function base() {
  return '/'
}

// ---------- formatting ----------

const pad = (n: number) => String(n).padStart(2, '0')

export const toDate = (iso: string) => new Date(iso)

export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** Local wall-clock time as 'YYYY-MM-DDTHH:MM', same shape as slot times from the API. */
export const localNow = () => {
  const d = new Date()
  return `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export const timeOf = (iso: string) => {
  const d = toDate(iso)
  const h = d.getHours() % 12 || 12
  return `${h}:${pad(d.getMinutes())}`
}

export const meridiem = (iso: string) => (toDate(iso).getHours() < 12 ? 'am' : 'pm')

export const dayLabel = (d: Date, today = new Date()) => {
  const diff = Math.round((startOfDay(d).getTime() - startOfDay(today).getTime()) / 86_400_000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  return d.toLocaleDateString('en-IN', { weekday: 'short' })
}

export const shortDate = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })

export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

export const formatPhone = (digits: string) =>
  digits.length === 10 ? `${digits.slice(0, 5)} ${digits.slice(5)}` : digits

export const initials = (name: string) =>
  name
    .replace(/^Dr\.?\s*/, '')
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
