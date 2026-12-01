import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { MapView, type AlertMarker, type MapHandle, type PlanDrawing } from './components/MapView'
import { ContributePanel } from './components/community/ContributePanel'
import { OperatorPortal } from './components/business/OperatorPortal'
import { MapControls } from './components/MapControls'
import { PrivacyNotice } from './components/PrivacyNotice'
import { SearchPanel } from './components/SearchPanel'
import { BottomSheet } from './components/BottomSheet'
import { RouteCard } from './components/RouteCard'
import { StopDetails } from './components/StopDetails'
import { TripDetail } from './components/TripViews'
import { DEFAULT_STATE, type StateInfo, type TransportType } from './data/catalog'
import { useEphemeralLocation } from './hooks/useEphemeralLocation'
import { useTheme } from './hooks/useTheme'
import { useMediaQuery } from './hooks/useMediaQuery'
import { useTransitNetwork } from './hooks/useTransitNetwork'
import { AuthContext, useAuth } from './hooks/useAuth'
import { useRouteAlerts } from './hooks/useRouteAlerts'
import { useSnappedPath } from './hooks/useSnappedPath'
import { useArrivalAlarm } from './hooks/useArrivalAlarm'
import { useOccupancy } from './hooks/useOccupancy'
import { ArrivalAlarmBanner } from './components/ArrivalAlarmBanner'
import { walkingRoute, type StreetRoute } from './lib/streetRoutingService'
import { ALERT_TYPES } from './lib/community'
import { PLANNER, alightSign, localCandidates, planTrips, type Candidate, type TripOption } from './lib/planner'
import { nearestStopsRemote } from './lib/supabase'
import { lineColor } from './lib/routeInfo'
import type { Destination, LngLat, Origin, PickMode } from './types'

type Detail =
  | { kind: 'route'; id: number; fromId?: number; toId?: number }
  | { kind: 'stop'; id: number }
  | { kind: 'trip'; index: number }
  | { kind: 'contribute' }
  | { kind: 'operator' }
  | null

export default function App() {
  const { theme, toggle } = useTheme()
  const isDesktop = useMediaQuery('(min-width: 768px)')
  const location = useEphemeralLocation()
  const mapRef = useRef<MapHandle>(null)

  const [state, setState] = useState<StateInfo>(DEFAULT_STATE)
  const { network, loading: networkLoading, error: networkError, offlineSince, configured } = useTransitNetwork(state.id, state.available)
  const alarm = useArrivalAlarm(location.watch)
  const [origin, setOrigin] = useState<Origin>(null)
  const [destination, setDestination] = useState<Destination>(null)
  const [pickMode, setPickMode] = useState<PickMode>(null)
  const [types, setTypes] = useState<TransportType[]>([])
  const [trips, setTrips] = useState<TripOption[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [detail, setDetail] = useState<Detail>(null)
  // Cambia cada vez que se abre un detalle, para desplegar el menú en celular.
  const [expandSignal, setExpandSignal] = useState(0)

  // Comunidad
  const auth = useAuth()
  const routeIds = useMemo(() => network.routes.map((r) => r.id), [network.routes])
  const { byRoute: alertsByRoute, refresh: refreshAlerts } = useRouteAlerts(routeIds)
  const { byRoute: occupancyByRoute, refresh: refreshOccupancy } = useOccupancy(routeIds)
  const [drawing, setDrawing] = useState(false)
  const [draft, setDraft] = useState<[number, number][]>([])
  // Snap-to-road: los puntos tocados se unen siguiendo las calles (OSRM driving).
  const [snapToRoads, setSnapToRoads] = useState(true)
  const snapped = useSnappedPath(draft, snapToRoads)
  const [preview, setPreview] = useState<[number, number][] | null>(null)
  const [stopPoint, setStopPoint] = useState<LngLat | null>(null)

  const openContribute = useCallback(() => {
    setDetail({ kind: 'contribute' })
    setExpandSignal((n) => n + 1)
  }, [])

  // Íconos de percance: sobre el punto medio de la ruta, separados si hay varios.
  const alertMarkers = useMemo<AlertMarker[]>(() => {
    const out: AlertMarker[] = []
    for (const [routeId, list] of alertsByRoute) {
      const coords = network.routeById.get(routeId)?.path_geojson?.coordinates as [number, number][] | undefined
      if (!coords?.length) continue
      const [lng, lat] = coords[Math.floor((coords.length - 1) / 2)]
      const mid: [number, number] =
        coords.length === 2 ? [(coords[0][0] + coords[1][0]) / 2, (coords[0][1] + coords[1][1]) / 2] : [lng, lat]
      list.forEach((a, i) => {
        const t = ALERT_TYPES.find((x) => x.id === a.alert_type)
        out.push({ id: a.id, routeId, at: [mid[0] + i * 0.004, mid[1]], icon: t?.icon ?? '⚠️', label: t?.label ?? 'Percance' })
      })
    }
    return out
  }, [alertsByRoute, network.routeById])

  const openRoute = useCallback((id: number, fromId?: number, toId?: number) => {
    setDetail({ kind: 'route', id, fromId, toId })
    setExpandSignal((n) => n + 1)
    mapRef.current?.fitRoute(id)
  }, [])

  const openStop = useCallback(
    (id: number) => {
      setDetail({ kind: 'stop', id })
      setExpandSignal((n) => n + 1)
      const s = network.stopById.get(id)
      if (s) mapRef.current?.flyTo([s.lng, s.lat], 14)
    },
    [network],
  )

  const useMyLocation = useCallback(async () => {
    const ok = await location.request()
    if (ok) {
      setOrigin({ kind: 'gps' })
      setPickMode(null)
    }
  }, [location])

  const clearOrigin = useCallback(() => {
    if (origin?.kind === 'gps') {
      alarm.stop()
      location.clear()
    }
    setOrigin(null)
    setTrips(null)
  }, [origin, location, alarm])

  const onMapClick = useCallback(
    (p: LngLat) => {
      // Dibujando una ruta nueva: cada toque agrega un punto.
      if (drawing) {
        setDraft((d) => (d.length >= 500 ? d : [...d, [p.lng, p.lat]]))
        return
      }
      // Ubicación de una parada propuesta.
      if (pickMode === 'stop') {
        setStopPoint(p)
        setPickMode(null)
        setExpandSignal((n) => n + 1)
        return
      }
      // Con un detalle abierto, tocar una zona vacía solo lo cierra.
      if (!pickMode && detail) {
        setDetail(null)
        return
      }
      const label = `Punto en el mapa (${p.lat.toFixed(4)}, ${p.lng.toFixed(4)})`
      const target: PickMode = pickMode ?? (!origin ? 'origin' : !destination ? 'destination' : null)
      if (target === 'origin') {
        if (origin?.kind === 'gps') location.clear()
        setOrigin({ kind: 'point', label, ...p })
      } else if (target === 'destination') {
        setDestination({ label, ...p })
      }
      setPickMode(null)
      setTrips(null)
    },
    [pickMode, origin, destination, location, detail, drawing],
  )

  const onStateChange = useCallback((s: StateInfo) => {
    setState(s)
    setDestination(null)
    setTrips(null)
    setDetail(null)
    mapRef.current?.flyTo(s.center, s.zoom)
  }, [])

  /**
   * RoutePlanner: paradas cercanas al origen y al destino → opciones directas y
   * con 1 transbordo. El destino y un punto tocado en el mapa se consultan con
   * find_nearest_stops (servidor). La ubicación GPS NUNCA se envía: sus paradas
   * cercanas se calculan en el navegador con la red ya descargada.
   */
  const onSearch = useCallback(async () => {
    if (!origin || !destination) return
    setSearching(true)
    setDetail(null)
    try {
      const R = PLANNER.searchRadiusM
      const inNetwork = (cs: Candidate[]) => cs.filter((c) => network.stopById.has(c.stopId))
      let originCandidates: Candidate[] = []
      if (origin.kind === 'gps') {
        const c = await location.read()
        if (c) originCandidates = localCandidates(network, c, R)
      } else {
        originCandidates =
          (await nearestStopsRemote(origin.lat, origin.lng, R)) ?? localCandidates(network, origin, R)
      }
      const destinationCandidates =
        (await nearestStopsRemote(destination.lat, destination.lng, R)) ?? localCandidates(network, destination, R)
      setTrips(
        planTrips({
          net: network,
          fares: network.fareMap,
          originCandidates: inNetwork(originCandidates),
          destinationCandidates: inNetwork(destinationCandidates),
          types,
        }),
      )
    } finally {
      setSearching(false)
    }
  }, [origin, destination, location, network, types])

  const selectedTrip = detail?.kind === 'trip' ? trips?.[detail.index] : undefined

  // Dibujo del viaje elegido (sin coordenadas GPS: el mapa resuelve 'origin' por su cuenta).
  // Caminata final (parada de descenso → destino) por calles reales con OSRM `foot`.
  // Solo se envían la parada y el destino elegidos, nunca la ubicación GPS.
  const [finalWalk, setFinalWalk] = useState<{ tripId: string; route: StreetRoute | null } | null>(null)
  useEffect(() => {
    if (!selectedTrip || !destination) return
    const last = selectedTrip.legs[selectedTrip.legs.length - 1]
    const tripId = selectedTrip.id
    if (selectedTrip.walkFromAlightM < 30) return setFinalWalk({ tripId, route: null })
    let cancelled = false
    setFinalWalk({ tripId, route: null })
    walkingRoute([last.alight.lng, last.alight.lat], [destination.lng, destination.lat]).then(
      (r) => !cancelled && setFinalWalk({ tripId, route: r }),
    )
    return () => {
      cancelled = true
    }
  }, [selectedTrip, destination])
  const realWalk = finalWalk && selectedTrip && finalWalk.tripId === selectedTrip.id ? finalWalk.route : null

  const plan = useMemo<PlanDrawing | null>(() => {
    if (!selectedTrip || !destination) return null
    const legs = selectedTrip.legs
    const first = legs[0]
    const last = legs[legs.length - 1]
    const walks: PlanDrawing['walks'] = [{ from: 'origin', to: [first.board.lng, first.board.lat] }]
    if (legs.length === 2 && legs[0].alight.id !== legs[1].board.id)
      walks.push({ from: [legs[0].alight.lng, legs[0].alight.lat], to: [legs[1].board.lng, legs[1].board.lat] })
    walks.push({
      from: [last.alight.lng, last.alight.lat],
      to: [destination.lng, destination.lat],
      coords: realWalk?.source === 'osrm' ? realWalk.coords : undefined,
    })
    return {
      rides: legs.map((l) => ({ coords: l.coords, color: lineColor(l.route.livery_colors) })),
      walks,
      sign: { at: [last.alight.lng, last.alight.lat], text: alightSign(selectedTrip, realWalk) },
    }
  }, [selectedTrip, destination, realWalk])

  const openTrip = useCallback((index: number) => {
    setDetail({ kind: 'trip', index })
    setExpandSignal((n) => n + 1)
  }, [])

  const route = detail?.kind === 'route' ? network.routeById.get(detail.id) : undefined
  const stop = detail?.kind === 'stop' ? network.stopById.get(detail.id) : undefined

  let panel: React.ReactNode
  let sheetTitle = '¿A dónde vas?'
  if (detail?.kind === 'operator') {
    sheetTitle = 'Soy Empresa Transportista'
    panel = <OperatorPortal stateId={state.id} stateName={state.name} routes={network.routes} onClose={() => setDetail(null)} />
  } else if (detail?.kind === 'contribute') {
    sheetTitle = 'Aportar información'
    panel = (
      <ContributePanel
        stateId={state.id}
        stateName={state.name}
        stopById={network.stopById}
        draft={draft}
        snappedPath={snapped.path}
        snapToRoads={snapToRoads}
        onSnapToRoads={setSnapToRoads}
        snapPending={snapped.pending}
        snapStraightSegments={snapped.straightSegments}
        drawing={drawing}
        onStartDraw={() => {
          setDrawing(true)
          setPreview(null)
        }}
        onUndo={() => setDraft((d) => d.slice(0, -1))}
        onClear={() => {
          setDraft([])
          setDrawing(false)
        }}
        onClose={() => {
          setDetail(null)
          setDrawing(false)
          setPreview(null)
        }}
        onPreview={(c) => {
          const path = (c.payload as { path?: [number, number][] }).path
          if (path?.length) {
            setPreview(path)
            const xs = path.map((q) => q[0])
            const ys = path.map((q) => q[1])
            mapRef.current?.flyTo([(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2], 12)
          }
        }}
      />
    )
  } else if (selectedTrip) {
    sheetTitle = 'Tu viaje'
    panel = (
      <TripDetail
        option={selectedTrip}
        onStartAlarm={alarm.start}
        alarmStopName={alarm.target?.name ?? null}
        realWalk={realWalk}
        realWalkLoading={!!finalWalk && finalWalk.tripId === selectedTrip.id && !finalWalk.route && selectedTrip.walkFromAlightM >= 30}
        originLabel={origin?.kind === 'gps' ? 'Tu ubicación' : 'El punto de origen'}
        onClose={() => setDetail(null)}
        onRouteClick={(id) => openRoute(id)}
      />
    )
  } else if (route && detail?.kind === 'route') {
    sheetTitle = route.name
    panel = (
      <RouteCard
        route={route}
        stops={network.stopsOfRoute.get(route.id) ?? []}
        initialFromId={detail.fromId}
        initialToId={detail.toId}
        onClose={() => setDetail(null)}
        onStopClick={openStop}
        alerts={alertsByRoute.get(route.id) ?? []}
        onAlertsChanged={refreshAlerts}
        occupancy={occupancyByRoute.get(route.id) ?? []}
        onOccupancyReported={refreshOccupancy}
        stopById={network.stopById}
        stopPoint={stopPoint}
        onRequestStopPoint={() => {
          setStopPoint(null)
          setPickMode('stop')
        }}
      />
    )
  } else if (stop) {
    sheetTitle = stop.name
    panel = (
      <StopDetails
        stop={stop}
        routes={network.routesAtStop.get(stop.id) ?? []}
        stopsOfRoute={network.stopsOfRoute}
        onClose={() => setDetail(null)}
        onRouteClick={(id) => openRoute(id)}
        occupancyByRoute={occupancyByRoute}
        stopById={network.stopById}
      />
    )
  } else {
    panel = (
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
          setTrips(null)
          if (d) mapRef.current?.flyTo([d.lng, d.lat], 13)
        }}
        pickMode={pickMode}
        onPickMode={setPickMode}
        types={types}
        onToggleType={(t) => {
          setTypes((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]))
          setTrips(null)
        }}
        onSearch={onSearch}
        searching={searching}
        trips={trips}
        onSelectTrip={openTrip}
        onOpenOperatorPortal={() => {
          setDetail({ kind: 'operator' })
          setExpandSignal((n) => n + 1)
        }}
        backendReady={configured}
        networkLoading={networkLoading}
        networkError={networkError}
        offlineSince={offlineSince}
      />
    )
  }

  return (
    <AuthContext.Provider value={auth}>
    <div className="fixed inset-0 overflow-hidden bg-slate-100 dark:bg-slate-950">
      <MapView
        ref={mapRef}
        theme={theme}
        origin={origin}
        destination={destination}
        locationVersion={location.version}
        readLocation={location.read}
        network={network}
        selectedRouteId={detail?.kind === 'route' ? detail.id : null}
        selectedStopId={detail?.kind === 'stop' ? detail.id : null}
        onMapClick={onMapClick}
        onRouteClick={(id) => openRoute(id)}
        onStopClick={openStop}
        picking={pickMode !== null || drawing}
        plan={plan}
        draft={drawing || draft.length ? { line: snapped.path, points: draft } : preview ? { line: preview, points: [preview[0], preview[preview.length - 1]] } : null}
        alerts={alertMarkers}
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
          <BottomSheet title={sheetTitle} collapse={pickMode !== null || drawing} expandSignal={expandSignal} hideTitle={!!detail}>
            {panel}
          </BottomSheet>
        )}

        <div className="absolute top-4 right-4 z-10" style={{ top: 'max(1rem, env(safe-area-inset-top))' }}>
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

        {alarm.target && (
          <div
            className={`absolute z-30 flex justify-center px-4 ${isDesktop ? 'top-4 right-20 left-[412px]' : 'top-16 right-0 left-0'}`}
          >
            <ArrivalAlarmBanner
              target={alarm.target}
              distance={alarm.distance}
              accuracy={alarm.accuracy}
              triggered={alarm.triggered}
              error={alarm.error}
              wakeLockOk={alarm.wakeLockOk}
              onStop={alarm.stop}
            />
          </div>
        )}

        {drawing && (
          <div className={`absolute left-1/2 z-10 -translate-x-1/2 ${isDesktop ? 'top-4 ml-[198px]' : 'top-16'}`}>
            <div className="pointer-events-auto flex items-center gap-3 whitespace-nowrap rounded-full bg-orange-600 px-4 py-2 text-sm font-medium text-white shadow-lg">
              <span>
                Toca el mapa para trazar · {draft.length} puntos{snapped.pending > 0 ? ' · ajustando a calles…' : ''}
              </span>
              <button className="underline disabled:opacity-50" disabled={!draft.length} onClick={() => setDraft((d) => d.slice(0, -1))}>
                Deshacer
              </button>
              <button
                className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-orange-700"
                onClick={() => {
                  setDrawing(false)
                  setExpandSignal((n) => n + 1)
                }}
              >
                Listo
              </button>
            </div>
          </div>
        )}

        {!detail && configured && (
          <button
            onClick={openContribute}
            className={`pointer-events-auto absolute z-10 rounded-full bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-lg hover:bg-teal-700 ${
              isDesktop ? 'right-4 bottom-4' : 'right-4'
            }`}
            style={isDesktop ? undefined : { bottom: 'calc(160px + env(safe-area-inset-bottom))' }}
          >
            + Aportar información
          </button>
        )}

        {pickMode && (
          <div className={`absolute left-1/2 z-10 -translate-x-1/2 ${isDesktop ? 'top-4 ml-[198px]' : 'top-16'}`}>
            <div className="pointer-events-auto rounded-full bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-lg dark:bg-white dark:text-slate-900">
              {pickMode === 'stop'
                ? 'Toca el mapa donde está la parada'
                : `Toca el mapa para fijar el ${pickMode === 'origin' ? 'origen' : 'destino'}`}{' '}
              ·{' '}
              <button className="underline" onClick={() => setPickMode(null)}>
                Cancelar
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
    </AuthContext.Provider>
  )
}
