import type { RouteRow, RouteStatus } from './supabase'

/** Color de la línea en el mapa: el primer color de la cromática que se vea sobre el mapa. */
export function lineColor(colors: string[]): string {
  for (const c of colors) {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c)
    if (!m) continue
    const [r, g, b] = m.slice(1).map((h) => parseInt(h, 16) / 255)
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    if (lum > 0.08 && lum < 0.8) return c
  }
  return '#0d9488'
}

export const STATUS_LABEL: Record<RouteStatus, string> = {
  active: 'Laborando normalmente',
  delayed: 'Con retrasos',
  suspended: 'Servicio suspendido',
}

export const hhmm = (t: string | null) => (t ? t.slice(0, 5) : '—')

const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}
const fromMin = (m: number) => {
  const x = ((m % 1440) + 1440) % 1440
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`
}

/** Minutos desde medianoche en hora del centro de México. */
function nowMexico(date = new Date()): number {
  const parts = new Intl.DateTimeFormat('es-MX', {
    timeZone: 'America/Mexico_City',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0)
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0)
  return h * 60 + m
}

/** Hora aproximada de llegada de la última corrida. */
export function lastArrival(r: RouteRow): string | null {
  if (!r.last_departure || !r.trip_duration_minutes) return null
  return fromMin(toMin(r.last_departure) + r.trip_duration_minutes)
}

export type ServiceNow = 'running' | 'not-started' | 'finished' | 'unknown' | 'suspended'

/** ¿Hay salidas en este momento? (no considera días festivos ni fines de semana) */
export function serviceNow(r: RouteRow, date?: Date): ServiceNow {
  if (r.status === 'suspended') return 'suspended'
  if (!r.first_departure || !r.last_departure) return 'unknown'
  const now = nowMexico(date)
  const a = toMin(r.first_departure)
  const b = toMin(r.last_departure)
  const inside = a <= b ? now >= a && now <= b : now >= a || now <= b
  if (inside) return 'running'
  return a <= b && now < a ? 'not-started' : 'finished'
}

export const SERVICE_LABEL: Record<ServiceNow, string> = {
  running: 'Hay salidas ahora',
  'not-started': 'Aún no inicia servicio',
  finished: 'Ya terminó el servicio de hoy',
  unknown: 'Horario no registrado',
  suspended: 'Sin servicio',
}

/** Destinos de una ruta vistos desde una parada: extremos opuestos. */
export function destinationsFrom(stopId: number, stopsInOrder: { id: number; name: string }[]): string[] {
  if (stopsInOrder.length < 2) return []
  const first = stopsInOrder[0]
  const last = stopsInOrder[stopsInOrder.length - 1]
  if (stopId === first.id) return [last.name]
  if (stopId === last.id) return [first.name]
  return [last.name, first.name]
}
