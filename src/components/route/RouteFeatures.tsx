import type { RouteRow, StopRow } from '../../lib/supabase'

export const FEATURES = [
  { key: 'allows_bulky_cargo', icon: '🛍️', label: 'Bultos / mandado' },
  { key: 'allows_pets', icon: '🐕', label: 'Mascotas' },
  { key: 'accessible', icon: '♿', label: 'Silla de ruedas / carriola' },
] as const

export type FeatureKey = (typeof FEATURES)[number]['key']

/** Etiquetas de la unidad. `compact` muestra solo las que se sabe que SÍ se permiten. */
export function RouteFeatures({ route, compact = false }: { route: RouteRow; compact?: boolean }) {
  if (compact) {
    const yes = FEATURES.filter((f) => route[f.key] === true)
    if (!yes.length) return null
    return (
      <span className="inline-flex gap-1" aria-label={`Permite: ${yes.map((f) => f.label).join(', ')}`}>
        {yes.map((f) => (
          <span key={f.key} title={f.label} className="rounded-md bg-slate-100 px-1 text-xs dark:bg-slate-800">
            {f.icon}
          </span>
        ))}
      </span>
    )
  }
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Características de la unidad">
      {FEATURES.map((f) => {
        const v = route[f.key]
        return (
          <li
            key={f.key}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
              v === true
                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                : v === false
                  ? 'bg-slate-100 text-slate-500 line-through decoration-rose-500 dark:bg-slate-800 dark:text-slate-400'
                  : 'border border-dashed border-slate-300 text-slate-500 dark:border-slate-600 dark:text-slate-400'
            }`}
            title={v == null ? 'Sin dato: puedes aportarlo' : v ? 'Sí se permite' : 'No se permite'}
          >
            <span aria-hidden>{f.icon}</span>
            {f.label}
            <span className="sr-only">: {v == null ? 'sin dato' : v ? 'sí' : 'no'}</span>
            {v == null && <span className="text-[10px]">?</span>}
          </li>
        )
      })}
    </ul>
  )
}

const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

/** Día de la semana (0 = domingo) en hora del centro de México. */
export function todayMexico(date = new Date()): number {
  const name = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'America/Mexico_City' }).format(date)
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(name)
}

export const dayNames = (days: number[]) => days.map((d) => DAYS[d]).join(', ')

/** Municipios por los que pasa la ruta y que hoy tienen día de plaza. */
export function marketTodayAlong(stops: StopRow[], date?: Date): string[] {
  const today = todayMexico(date)
  return [...new Set(stops.filter((s) => s.municipality && s.market_days?.includes(today)).map((s) => s.municipality!))]
}

export function MarketDayNotice({ towns }: { towns: string[] }) {
  if (!towns.length) return null
  return (
    <p className="rounded-xl bg-orange-50 px-3 py-2 text-sm text-orange-900 dark:bg-orange-950/40 dark:text-orange-200">
      🧺 Hoy es día de plaza en <strong>{towns.join(', ')}</strong>: la unidad puede ir más llena y con bultos.
    </p>
  )
}
