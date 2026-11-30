import { useCallback, useRef, useState } from 'react'
import { MapView, type MapHandle } from './components/MapView'
import { MapControls } from './components/MapControls'
import { PrivacyNotice } from './components/PrivacyNotice'
import { SearchPanel } from './components/SearchPanel'
import { BottomSheet } from './components/BottomSheet'
import { DEFAULT_STATE, type StateInfo, type TransportType } from './data/catalog'
import { useEphemeralLocation } from './hooks/useEphemeralLocation'
import { useTheme } from './hooks/useTheme'
import { useMediaQuery } from './hooks/useMediaQuery'
import { fetchRoutes, supabase, type RouteRow } from './lib/supabase'
import type { Destination, LngLat, Origin, PickMode } from './types'

export default function App() {
  const { theme, toggle } = useTheme()
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const location = useEphemeralLocation()
  const mapRef = useRef<MapHandle>(null)

  const [state, setState] = useState<StateInfo>(DEFAULT_STATE)
  const [origin, setOrigin] = useState<Origin>(null)
  const [destination, setDestination] = useState<Destination>(null)
  const [pickMode, setPickMode] = useState<PickMode>(null)
  const [types, setTypes] = useState<TransportType[]>([])
  const [results, setResults] = useState<RouteRow[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)

  const useMyLocation = useCallback(async () => {
    const ok = await location.request()
    if (ok) {
      setOrigin({ kind: 'gps' })
      setPickMode(null)
    }
  }, [location])

  const clearOrigin = useCallback(() => {
    if (origin?.kind === 'gps') location.clear()
    setOrigin(null)
    setResults(null)
  }, [origin, location])

  const onMapClick = useCallback(
    (p: LngLat) => {
      const label = `Punto en el mapa (${p.lat.toFixed(4)}, ${p.lng.toFixed(4)})`
      const target: PickMode = pickMode ?? (!origin ? 'origin' : !destination ? 'destination' : null)
      if (target === 'origin') {
        if (origin?.kind === 'gps') location.clear()
        setOrigin({ kind: 'point', label, ...p })
      } else if (target === 'destination') {
        setDestination({ label, ...p })
      }
      setPickMode(null)
      setResults(null)
    },
    [pickMode, origin, destination, location],
  )

  const onStateChange = useCallback((s: StateInfo) => {
    setState(s)
    setDestination(null)
    setResults(null)
    mapRef.current?.flyTo(s.center, s.zoom)
  }, [])

  const onSearch = useCallback(async () => {
    setSearching(true)
    setSearchError(null)
    try {
      // Solo se envían estado y tipos; jamás coordenadas del usuario.
      setResults(state.available ? await fetchRoutes(state.id, types) : [])
    } catch {
      setSearchError('No se pudieron consultar las rutas. Intenta de nuevo.')
    } finally {
      setSearching(false)
    }
  }, [state, types])

  const panel = (
    <SearchPanel
      state={state}
      onStateChange={onStateChange}
      origin={origin}
      onUseMyLocation={useMyLocation}
      onClearOrigin={clearOrigin}
      locationStatus={location.status}
      locationError={location.error}
      destination={destination}
      onDestinationChange={(d) => {
        setDestination(d)
        setResults(null)
        if (d) mapRef.current?.flyTo([d.lng, d.lat], 13)
      }}
      pickMode={pickMode}
      onPickMode={setPickMode}
      types={types}
      onToggleType={(t) => {
        setTypes((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]))
        setResults(null)
      }}
      onSearch={onSearch}
      searching={searching}
      results={results}
      searchError={searchError}
      backendReady={!!supabase}
    />
  )

  return (
    <div className="fixed inset-0 overflow-hidden bg-slate-100 dark:bg-slate-950">
      <MapView
        ref={mapRef}
        theme={theme}
        origin={origin}
        destination={destination}
        locationVersion={location.version}
        readLocation={location.read}
        onMapClick={onMapClick}
        picking={pickMode !== null}
      />

      {/* Capa de UI sobre el mapa */}
      <div className="pointer-events-none absolute inset-0">
        {isDesktop ? (
          <aside className="pointer-events-auto absolute top-4 bottom-4 left-4 z-20 flex w-[380px] flex-col overflow-hidden rounded-3xl bg-white/95 shadow-xl backdrop-blur dark:bg-slate-900/95">
            <header className="flex items-center gap-3 border-b border-slate-100 px-6 py-5 dark:border-slate-800">
              <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="h-9 w-9" />
              <div>
                <h1 className="text-lg font-bold leading-tight text-slate-900 dark:text-white">Rutas MX</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">Transporte público · {state.name}</p>
              </div>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{panel}</div>
          </aside>
        ) : (
          <BottomSheet title="¿A dónde vas?" collapse={pickMode !== null}>
            {panel}
          </BottomSheet>
        )}

        <div
          className="absolute top-4 right-4 z-10"
          style={{ top: 'max(1rem, env(safe-area-inset-top))' }}
        >
          <MapControls
            theme={theme}
            onToggleTheme={toggle}
            onZoomIn={() => mapRef.current?.zoomIn()}
            onZoomOut={() => mapRef.current?.zoomOut()}
            onLocate={useMyLocation}
            locationStatus={location.status}
          />
        </div>

        <div
          className={`absolute z-10 ${isDesktop ? 'bottom-4 left-[412px]' : 'top-4 left-4 right-20'}`}
          style={isDesktop ? undefined : { top: 'max(1rem, env(safe-area-inset-top))' }}
        >
          <PrivacyNotice active={location.hasLocation} />
        </div>

        {pickMode && (
          <div className={`absolute left-1/2 z-10 -translate-x-1/2 ${isDesktop ? 'top-4 ml-[198px]' : 'top-16'}`}>
            <div className="pointer-events-auto rounded-full bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-lg dark:bg-white dark:text-slate-900">
              Toca el mapa para fijar el {pickMode === 'origin' ? 'origen' : 'destino'} ·{' '}
              <button className="underline" onClick={() => setPickMode(null)}>
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
