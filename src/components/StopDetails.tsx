import { TRANSPORT_TYPES } from '../data/catalog'
import type { RouteRow, StopRow } from '../lib/supabase'
import { VerifiedBadge } from './business/VerifiedBadge'
import { RouteFeatures, dayNames, todayMexico } from './route/RouteFeatures'
import { OccupancyBadge } from './route/OccupancySection'
import { VerificationBadge } from './route/VerificationBadge'
import type { OccupancyReport } from '../lib/community'
import { STATUS_LABEL, destinationsFrom, hhmm, lineColor } from '../lib/routeInfo'

interface Props {
  stop: StopRow
  routes: RouteRow[]
  stopsOfRoute: Map<number, StopRow[]>
  onClose: () => void
  onRouteClick: (routeId: number) => void
  occupancyByRoute: Map<number, OccupancyReport[]>
  stopById: Map<number, StopRow>
}

/** Lista de todas las rutas que hacen parada en un paradero o parada. */
export function StopDetails({ stop, routes, stopsOfRoute, onClose, onRouteClick, occupancyByRoute, stopById }: Props) {
  const sorted = [...routes].sort(
    (a, b) =>
      Number(a.status === 'suspended') - Number(b.status === 'suspended') ||
      Number(!!b.operator_verified) - Number(!!a.operator_verified) ||
      b.operator_priority - a.operator_priority ||
      a.name.localeCompare(b.name, 'es'),
  )

  return (
    <article className="flex flex-col gap-4" aria-label={stop.name}>
      <header className="flex items-start gap-3">
        <button
          onClick={onClose}
          className="-ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Volver"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {stop.is_terminal ? 'Paradero / base' : 'Parada'}
            {stop.municipality ? ` · ${stop.municipality}` : ''}
          </p>
          <h2 className="text-lg font-bold leading-snug text-slate-900 dark:text-white">{stop.name}</h2>
          {stop.reference && <p className="text-xs text-slate-500 dark:text-slate-400">{stop.reference}</p>}
          {!!stop.market_days?.length && (
            <p className="mt-1 text-xs text-orange-800 dark:text-orange-300">
              🧺 Día de plaza en {stop.municipality}: {dayNames(stop.market_days)}
              {stop.market_days.includes(todayMexico()) && <strong> (hoy)</strong>}
            </p>
          )}
        </div>
      </header>

      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
        {sorted.length === 0 ? 'Ninguna ruta registrada para este punto' : `Rutas que paran aquí (${sorted.length})`}
      </h3>
      <ul className="flex flex-col gap-2">
        {sorted.map((r) => {
          const t = TRANSPORT_TYPES.find((x) => x.id === r.transport_type)
          const dest = destinationsFrom(stop.id, stopsOfRoute.get(r.id) ?? [])
          return (
            <li key={r.id}>
              <button
                onClick={() => onRouteClick(r.id)}
                className="flex w-full items-stretch gap-3 rounded-xl border border-slate-200 p-3 text-left transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <span className="w-1.5 shrink-0 rounded-full" style={{ background: lineColor(r.livery_colors) }} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">{r.name}</span>
                  {r.operator_verified && <VerifiedBadge small />}
                  <RouteFeatures route={r} compact /> <VerificationBadge route={r} small />
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    {t?.icon} {t?.label}
                    {r.operator_name ? ` · ${r.operator_name}` : ''}
                  </span>
                  {dest.length > 0 && (
                    <span className="mt-1 block text-sm text-slate-700 dark:text-slate-300">
                      Hacia <strong>{dest.join(' o ')}</strong>
                    </span>
                  )}
                  <span className="mt-1 block text-xs text-slate-600 dark:text-slate-300">
                    {hhmm(r.first_departure)}–{hhmm(r.last_departure)}
                    {r.frequency_minutes ? ` · cada ${r.frequency_minutes} min` : ''}
                  </span>
                  <OccupancyBadge report={occupancyByRoute.get(r.id)?.[0]} stopName={(id) => stopById.get(id)?.name} />
                  {r.status !== 'active' && (
                    <span className={`mt-1 block text-xs font-semibold ${r.status === 'suspended' ? 'text-rose-600' : 'text-amber-600'}`}>
                      {STATUS_LABEL[r.status]}
                    </span>
                  )}
                  {r.is_sample_data && <span className="mt-0.5 block text-[11px] text-amber-700 dark:text-amber-400">Datos de ejemplo</span>}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </article>
  )
}
