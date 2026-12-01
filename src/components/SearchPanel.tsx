import { useId, useMemo, useState } from 'react'
import { PLACES, STATES, TRANSPORT_TYPES, type StateInfo, type TransportType } from '../data/catalog'
import type { LocationStatus } from '../hooks/useEphemeralLocation'
import type { TripOption } from '../lib/planner'
import { TripOptionCard } from './TripViews'
import type { Destination, Origin, PickMode } from '../types'

interface Props {
  state: StateInfo
  onStateChange: (s: StateInfo) => void
  origin: Origin
  onUseMyLocation: () => void
  onClearOrigin: () => void
  locationStatus: LocationStatus
  locationError: string | null
  destination: Destination
  onDestinationChange: (d: Destination) => void
  pickMode: PickMode
  onPickMode: (m: PickMode) => void
  types: TransportType[]
  onToggleType: (t: TransportType) => void
  onSearch: () => void
  searching: boolean
  trips: TripOption[] | null
  onSelectTrip: (index: number) => void
  onOpenOperatorPortal: () => void
  backendReady: boolean
  networkLoading: boolean
  networkError: string | null
  /** Fecha de la copia guardada cuando no hay conexión. */
  offlineSince?: number | null
}

/** La opción más rápida (puede no ser la primera si hay líneas verificadas arriba). */
const fastestId = (trips: TripOption[]) => trips.reduce((a, b) => (b.totalMin < a.totalMin ? b : a)).id

const field =
  'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-base text-slate-900 outline-none md:text-sm transition placeholder:text-slate-400 focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-900'
const linkBtn = 'text-xs font-medium text-teal-700 hover:underline dark:text-teal-400'

export function SearchPanel(p: Props) {
  const ids = { state: useId(), dest: useId() }
  const [query, setQuery] = useState('')
  const [showSug, setShowSug] = useState(false)

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = PLACES[p.state.id] ?? []
    return q ? list.filter((x) => x.name.toLowerCase().includes(q)) : list
  }, [query, p.state.id])

  const originLabel =
    p.origin?.kind === 'gps' ? 'Tu ubicación' : p.origin?.kind === 'point' ? p.origin.label : null

  return (
    <div className="flex flex-col gap-5">
      {/* Estado */}
      <div>
        <label htmlFor={ids.state} className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Estado
        </label>
        <select
          id={ids.state}
          className={field}
          value={p.state.id}
          onChange={(e) => p.onStateChange(STATES.find((s) => s.id === e.target.value)!)}
        >
          {STATES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {s.available ? '' : ' (próximamente)'}
            </option>
          ))}
        </select>
      </div>

      {/* Origen y destino */}
      <div className="relative flex gap-3">
        <div className="flex flex-col items-center pt-4" aria-hidden>
          <span className="h-3 w-3 rounded-full border-[3px] border-teal-600" />
          <span className="my-1 w-px flex-1 border-l-2 border-dotted border-slate-300 dark:border-slate-600" />
          <span className="h-3 w-3 rounded-sm bg-rose-500" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {/* Origen */}
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Origen</span>
              {originLabel && (
                <button className={linkBtn} onClick={p.onClearOrigin}>
                  Quitar
                </button>
              )}
            </div>
            {originLabel ? (
              <div className={`${field} flex items-center gap-2`}>
                {p.origin?.kind === 'gps' && <span className="h-2 w-2 shrink-0 rounded-full bg-sky-500 ring-4 ring-sky-500/20" />}
                <span className="truncate">{originLabel}</span>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  className="rounded-xl bg-teal-600 px-3 py-2.5 text-sm font-medium text-white transition hover:bg-teal-700 disabled:opacity-60"
                  onClick={p.onUseMyLocation}
                  disabled={p.locationStatus === 'requesting' || p.locationStatus === 'unavailable'}
                >
                  {p.locationStatus === 'requesting' ? 'Ubicando…' : 'Tu ubicación'}
                </button>
                <button
                  className={`rounded-xl border px-3 py-2.5 text-sm font-medium transition ${
                    p.pickMode === 'origin'
                      ? 'border-teal-600 bg-teal-50 text-teal-800 dark:bg-teal-950 dark:text-teal-200'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                  onClick={() => p.onPickMode(p.pickMode === 'origin' ? null : 'origin')}
                >
                  {p.pickMode === 'origin' ? 'Toca el mapa…' : 'Tocar el mapa'}
                </button>
              </div>
            )}
            {p.locationError && <p className="mt-1 text-xs text-rose-600 dark:text-rose-400">{p.locationError}</p>}
          </div>

          {/* Destino */}
          <div className="relative">
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor={ids.dest} className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Destino
              </label>
              <button className={linkBtn} onClick={() => p.onPickMode(p.pickMode === 'destination' ? null : 'destination')}>
                {p.pickMode === 'destination' ? 'Toca el mapa…' : 'Elegir en mapa'}
              </button>
            </div>
            <input
              id={ids.dest}
              className={field}
              placeholder="¿A dónde vas?"
              autoComplete="off"
              value={p.destination ? p.destination.label : query}
              onChange={(e) => {
                p.onDestinationChange(null)
                setQuery(e.target.value)
                setShowSug(true)
              }}
              onFocus={() => setShowSug(true)}
              onBlur={() => setTimeout(() => setShowSug(false), 150)}
            />
            {showSug && !p.destination && suggestions.length > 0 && (
              <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg dark:border-slate-700 dark:bg-slate-800">
                {suggestions.map((s) => (
                  <li key={s.name}>
                    <button
                      className="w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        p.onDestinationChange({ label: s.name, lng: s.lng, lat: s.lat })
                        setQuery('')
                        setShowSug(false)
                      }}
                    >
                      {s.name}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {/* Tipo de transporte */}
      <div>
        <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Tipo de transporte
        </span>
        <div className="flex flex-wrap gap-2">
          {TRANSPORT_TYPES.map((t) => {
            const on = p.types.includes(t.id)
            return (
              <button
                key={t.id}
                aria-pressed={on}
                onClick={() => p.onToggleType(t.id)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition ${
                  on
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                <span aria-hidden>{t.icon}</span>
                {t.label}
              </button>
            )
          })}
        </div>
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">Sin selección = todos los tipos.</p>
      </div>

      <button
        className="rounded-xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-teal-500 dark:text-slate-950 dark:hover:bg-teal-400"
        onClick={p.onSearch}
        disabled={!p.origin || !p.destination || p.searching}
      >
        {p.searching ? 'Buscando…' : 'Buscar rutas'}
      </button>

      {/* Estado de la red */}
      {p.networkError && <p className="text-sm text-rose-600 dark:text-rose-400">{p.networkError}</p>}
      {p.offlineSince && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-300" role="status">
          📴 Sin conexión: usando rutas, paradas y tarifas guardadas el{' '}
          {new Date(p.offlineSince).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}. Aportes, votos y alertas
          necesitan internet.
        </p>
      )}
      {p.networkLoading && <p className="text-xs text-slate-500 dark:text-slate-400">Cargando rutas…</p>}

      {/* Opciones de viaje */}
      {p.trips && (
        <div>
          {p.trips.length === 0 ? (
            <p className="rounded-xl bg-slate-100 px-3 py-3 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {!p.state.available
                ? `Aún no hay rutas para ${p.state.name}. ¡Pronto!`
                : !p.backendReady
                  ? 'La base de datos de rutas aún no está conectada.'
                  : 'No encontramos opciones (directas o con 1 transbordo) con paradas a menos de 2 km de tu origen y destino.'}
            </p>
          ) : (
            <>
              <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">
                {p.trips.length} {p.trips.length === 1 ? 'opción' : 'opciones'} para llegar
              </h3>
              <ul className="flex flex-col gap-2">
                {p.trips.map((t, i) => (
                  <li key={t.id}>
                    <TripOptionCard option={t} best={p.trips!.length > 1 && t.id === fastestId(p.trips!)} onSelect={() => p.onSelectTrip(i)} />
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {/* Menú */}
      <nav className="mt-2 border-t border-slate-100 pt-3 dark:border-slate-800" aria-label="Más opciones">
        <button
          onClick={p.onOpenOperatorPortal}
          className="flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left text-sm font-medium text-slate-700 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <span aria-hidden>🚌</span> Soy Empresa Transportista
          <span className="ml-auto text-slate-400" aria-hidden>›</span>
        </button>
      </nav>
    </div>
  )
}
