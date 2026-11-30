import { useId, useMemo, useState } from 'react'
import { PLACES, STATES, TRANSPORT_TYPES, type StateInfo, type TransportType } from '../data/catalog'
import type { LocationStatus } from '../hooks/useEphemeralLocation'
import type { RouteMatch } from '../lib/search'
import { formatDistance } from '../lib/geo'
import { lineColor } from '../lib/routeInfo'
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
  matches: RouteMatch[] | null
  onSelectMatch: (m: RouteMatch) => void
  backendReady: boolean
  networkLoading: boolean
  networkError: string | null
}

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
      {p.networkLoading && <p className="text-xs text-slate-500 dark:text-slate-400">Cargando rutas…</p>}

      {/* Resultados */}
      {p.matches && (
        <div>
          {p.matches.length === 0 ? (
            <p className="rounded-xl bg-slate-100 px-3 py-3 text-sm text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {!p.state.available
                ? `Aún no hay rutas para ${p.state.name}. ¡Pronto!`
                : !p.backendReady
                  ? 'La base de datos de rutas aún no está conectada.'
                  : 'No encontramos una ruta directa con paradas a menos de 1.5 km de tu origen y destino. Toca las líneas del mapa para explorar las rutas.'}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {p.matches.map((m) => {
                const r = m.route
                const t = TRANSPORT_TYPES.find((x) => x.id === r.transport_type)
                return (
                  <li key={r.id}>
                    <button
                      onClick={() => p.onSelectMatch(m)}
                      className="flex w-full items-stretch gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-left transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      <span className="w-1.5 shrink-0 rounded-full" style={{ background: lineColor(r.livery_colors) }} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900 dark:text-slate-100">{r.name}</span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400">
                          {t?.icon} {t?.label}
                          {r.frequency_minutes ? ` · cada ${r.frequency_minutes} min` : ''}
                        </span>
                        <span className="mt-1 block text-xs text-slate-700 dark:text-slate-300">
                          Sube en <strong>{m.board.name}</strong> ({formatDistance(m.walkToBoard)} caminando) · baja en{' '}
                          <strong>{m.alight.name}</strong> ({formatDistance(m.walkFromAlight)} al destino)
                        </span>
                        {(r.status !== 'active' || r.is_sample_data) && (
                          <span className="mt-0.5 block text-xs text-amber-700 dark:text-amber-400">
                            {r.status === 'delayed' ? 'Con retrasos' : ''}
                            {r.status !== 'active' && r.is_sample_data ? ' · ' : ''}
                            {r.is_sample_data ? 'Datos de ejemplo, sin verificar' : ''}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
