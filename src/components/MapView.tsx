import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import {
  Map as MLMap,
  Marker,
  setWorkerUrl,
  type GeoJSONSource,
  type LngLatBoundsLike,
  type MapMouseEvent,
} from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre v6 carga su worker como archivo aparte: Vite lo copia y nos da la URL final (respeta la ruta base).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { Theme } from '../hooks/useTheme'
import type { Coords } from '../hooks/useEphemeralLocation'
import type { TransitIndex } from '../hooks/useTransitNetwork'
import type { Destination, LngLat, Origin } from '../types'
import { lineColor } from '../lib/routeInfo'
import { addStopIcons } from '../lib/mapIcons'

setWorkerUrl(workerUrl)

// Estilos vectoriales gratuitos (sin API key) de CARTO sobre datos de OpenStreetMap.
const STYLES: Record<Theme, string> = {
  light: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
}

export const TLAXCALA: { center: [number, number]; zoom: number } = {
  center: [-98.2375, 19.3181],
  zoom: 11,
}

const L = {
  casing: 'routes-casing',
  line: 'routes-line',
  highlight: 'routes-highlight',
  stops: 'stops-symbol',
  planRideCasing: 'plan-ride-casing',
  planRide: 'plan-ride',
  planWalk: 'plan-walk',
  draftLine: 'draft-line',
  draftPoints: 'draft-points',
}

const EMPTY_FC: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] }


/** Viaje elegido para dibujar en el mapa. */
export interface PlanDrawing {
  /** Tramos en unidad (línea sólida con el color de la ruta). */
  rides: { coords: [number, number][]; color: string }[]
  /** Tramos a pie (línea punteada). 'origin' se resuelve aquí: si es GPS se descifra solo para dibujar. */
  walks: { from: [number, number] | 'origin'; to: [number, number]; coords?: [number, number][] }[]
  /** Letrero en la parada de bajada. */
  sign: { at: [number, number]; text: string }
}

/** Percance para mostrar en el mapa. */
export interface AlertMarker {
  id: number
  routeId: number
  at: [number, number]
  icon: string
  label: string
}

export interface MapHandle {
  zoomIn(): void
  zoomOut(): void
  flyTo(center: [number, number], zoom?: number): void
  fitRoute(routeId: number): void
}

interface Props {
  theme: Theme
  origin: Origin
  destination: Destination
  /** Cambia cuando hay una nueva ubicación cifrada. */
  locationVersion: number
  /** Descifra la ubicación bajo demanda (no se guarda en estado de React). */
  readLocation: () => Promise<Coords | null>
  network: TransitIndex
  selectedRouteId: number | null
  selectedStopId: number | null
  /** Clic en zona vacía del mapa. */
  onMapClick: (p: LngLat) => void
  onRouteClick: (routeId: number) => void
  onStopClick: (stopId: number) => void
  picking: boolean
  plan: PlanDrawing | null
  /** Ruta que el usuario está dibujando (o una propuesta en vista previa):
   *  `line` = trazado (ya ajustado a las calles), `points` = puntos tocados. */
  draft: { line: [number, number][]; points: [number, number][] } | null
  alerts: AlertMarker[]
}

function dot(className: string, title: string) {
  const el = document.createElement('div')
  el.className = className
  el.title = title
  return el
}

export const MapView = forwardRef<MapHandle, Props>(function MapView(props, ref) {
  const { theme, origin, destination, locationVersion, readLocation, network, selectedRouteId, selectedStopId, picking, plan, draft, alerts } = props
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)
  const userMarker = useRef<Marker | null>(null)
  const originMarker = useRef<Marker | null>(null)
  const destMarker = useRef<Marker | null>(null)
  const signMarker = useRef<Marker | null>(null)
  const alertMarkers = useRef<Map<number, Marker>>(new Map())
  // GeoJSON del viaje ya resuelto (puede incluir la ubicación GPS descifrada; vive solo en el mapa).
  const planFC = useRef<{ rides: GeoJSON.FeatureCollection; walks: GeoJSON.FeatureCollection }>({ rides: EMPTY_FC, walks: EMPTY_FC })
  const themeRef = useRef(theme)
  const cb = useRef(props)
  cb.current = props

  // GeoJSON de rutas (no suspendidas) y paradas.
  const routesFC = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: network.routes
        .filter((r) => r.status !== 'suspended' && r.path_geojson)
        .map((r) => ({
          type: 'Feature',
          id: r.id,
          geometry: r.path_geojson!,
          properties: { id: r.id, color: lineColor(r.livery_colors), delayed: r.status === 'delayed' },
        })),
    }),
    [network.routes],
  )
  const stopsFC = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: network.stops.map((s) => ({
        type: 'Feature',
        id: s.id,
        geometry: { type: 'Point', coordinates: [s.lng, s.lat] },
        properties: { id: s.id, is_terminal: s.is_terminal, name: s.name },
      })),
    }),
    [network.stops],
  )
  const draftFC = useMemo<GeoJSON.FeatureCollection>(
    () => ({
      type: 'FeatureCollection',
      features: !draft?.points.length
        ? []
        : [
            ...(draft.line.length > 1
              ? [{ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates: draft.line }, properties: {} }]
              : []),
            ...draft.points.map((c, i) => ({
              type: 'Feature' as const,
              geometry: { type: 'Point' as const, coordinates: c },
              properties: { end: i === 0 || i === draft.points.length - 1 },
            })),
          ],
    }),
    [draft],
  )
  const dataRef = useRef({ routesFC, stopsFC, selectedRouteId, selectedStopId, draftFC })
  dataRef.current = { routesFC, stopsFC, selectedRouteId, selectedStopId, draftFC }

  useImperativeHandle(ref, () => ({
    zoomIn: () => map.current?.zoomIn(),
    zoomOut: () => map.current?.zoomOut(),
    flyTo: (center, zoom) => {
      const m = map.current
      if (!m) return
      // En celular, dejar el punto por encima del menú inferior.
      const desktop = window.innerWidth >= 768
      m.flyTo({
        center,
        zoom: zoom ?? m.getZoom(),
        essential: true,
        padding: desktop ? { left: 410, top: 0, right: 0, bottom: 0 } : { top: 0, left: 0, right: 0, bottom: window.innerHeight * 0.5 },
      })
    },
    fitRoute: (routeId) => {
      const coords = cb.current.network.routeById.get(routeId)?.path_geojson?.coordinates
      if (!map.current || !coords?.length) return
      let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity]
      for (const [x, y] of coords) {
        minX = Math.min(minX, x)
        minY = Math.min(minY, y)
        maxX = Math.max(maxX, x)
        maxY = Math.max(maxY, y)
      }
      const desktop = window.innerWidth >= 768
      map.current.fitBounds([[minX, minY], [maxX, maxY]] as LngLatBoundsLike, {
        padding: desktop
          ? { top: 60, bottom: 60, left: 440, right: 80 }
          : { top: 70, bottom: window.innerHeight * 0.58, left: 40, right: 70 },
        maxZoom: 15,
        duration: 800,
      })
    },
  }))

  const lineOpacity = (sel: number | null, planning = !!cb.current.plan) =>
    (planning ? 0.15 : sel == null ? 0.9 : ['case', ['==', ['get', 'id'], sel], 1, 0.25]) as never
  // "zoom" solo puede ir en el interpolate de primer nivel; la selección se multiplica dentro.
  const stopSize = (sel: number | null) => {
    const k = ['case', ['==', ['get', 'id'], sel ?? -1], 1.35, 1]
    return ['interpolate', ['linear'], ['zoom'], 9, ['*', 0.6, k], 13, k, 16, ['*', 1.2, k]] as never
  }

  /** Agrega fuentes, íconos y capas (también después de cambiar de tema). */
  function ensureLayers(m: MLMap) {
    const d = dataRef.current
    addStopIcons(m, themeRef.current)
    if (!m.getSource('routes')) m.addSource('routes', { type: 'geojson', data: d.routesFC })
    if (!m.getSource('stops')) m.addSource('stops', { type: 'geojson', data: d.stopsFC })
    if (!m.getLayer(L.casing))
      m.addLayer({
        id: L.casing,
        type: 'line',
        source: 'routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': themeRef.current === 'dark' ? '#0b1220' : '#ffffff',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5, 15, 10],
          'line-opacity': 0.9,
        },
      })
    if (!m.getLayer(L.line))
      m.addLayer({
        id: L.line,
        type: 'line',
        source: 'routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 15, 6],
          'line-opacity': lineOpacity(d.selectedRouteId),
          // Rutas con retraso: línea punteada.
          'line-dasharray': ['case', ['get', 'delayed'], ['literal', [2, 1.5]], ['literal', [1, 0]]] as never,
        },
      })
    if (!m.getLayer(L.highlight))
      m.addLayer({
        id: L.highlight,
        type: 'line',
        source: 'routes',
        filter: ['==', ['get', 'id'], d.selectedRouteId ?? -1],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 7, 15, 12],
        },
      })
    if (!m.getSource('plan-rides')) m.addSource('plan-rides', { type: 'geojson', data: planFC.current.rides })
    if (!m.getSource('plan-walks')) m.addSource('plan-walks', { type: 'geojson', data: planFC.current.walks })
    if (!m.getLayer(L.planWalk))
      m.addLayer({
        id: L.planWalk,
        type: 'line',
        source: 'plan-walks',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': themeRef.current === 'dark' ? '#e2e8f0' : '#334155',
          'line-width': ['interpolate', ['linear'], ['zoom'], 10, 3, 16, 5],
          'line-dasharray': [0.1, 2],
        },
      })
    if (!m.getLayer(L.planRideCasing))
      m.addLayer({
        id: L.planRideCasing,
        type: 'line',
        source: 'plan-rides',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 8, 16, 14] },
      })
    if (!m.getLayer(L.planRide))
      m.addLayer({
        id: L.planRide,
        type: 'line',
        source: 'plan-rides',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 5, 16, 9] },
      })
    if (!m.getLayer(L.stops))
      m.addLayer({
        id: L.stops,
        type: 'symbol',
        source: 'stops',
        layout: {
          'icon-image': ['case', ['get', 'is_terminal'], 'stop-terminal', 'stop-regular'],
          'icon-size': stopSize(d.selectedStopId),
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
          'symbol-sort-key': ['case', ['get', 'is_terminal'], 2, 1],
        },
      })
    if (!m.getSource('draft')) m.addSource('draft', { type: 'geojson', data: d.draftFC })
    if (!m.getLayer(L.draftLine))
      m.addLayer({
        id: L.draftLine,
        type: 'line',
        source: 'draft',
        filter: ['==', ['geometry-type'], 'LineString'],
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#f97316', 'line-width': 4, 'line-dasharray': [2, 1] },
      })
    if (!m.getLayer(L.draftPoints))
      m.addLayer({
        id: L.draftPoints,
        type: 'circle',
        source: 'draft',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: {
          'circle-radius': ['case', ['get', 'end'], 7, 4.5],
          'circle-color': '#ffffff',
          'circle-stroke-color': '#f97316',
          'circle-stroke-width': 3,
        },
      })
  }

  // Crear mapa una sola vez.
  useEffect(() => {
    if (!container.current) return
    const m = new MLMap({
      container: container.current,
      style: STYLES[themeRef.current],
      center: TLAXCALA.center,
      zoom: TLAXCALA.zoom,
      attributionControl: { compact: true },
    })
    m.on('style.load', () => ensureLayers(m))

    const hitBox = (e: MapMouseEvent): [[number, number], [number, number]] => [
      [e.point.x - 10, e.point.y - 10],
      [e.point.x + 10, e.point.y + 10],
    ]
    const layersReady = () => !!m.getLayer(L.stops) && !!m.getLayer(L.line)

    m.on('click', (e: MapMouseEvent) => {
      const p = cb.current
      if (!p.picking && layersReady()) {
        const stop = m.queryRenderedFeatures(hitBox(e), { layers: [L.stops] })[0]
        if (stop) return p.onStopClick(Number(stop.properties.id))
        const route = m.queryRenderedFeatures(hitBox(e), { layers: [L.highlight, L.line] })[0]
        if (route) return p.onRouteClick(Number(route.properties.id))
      }
      p.onMapClick({ lng: e.lngLat.lng, lat: e.lngLat.lat })
    })
    m.on('mousemove', (e: MapMouseEvent) => {
      if (cb.current.picking || !layersReady()) return
      const hit = m.queryRenderedFeatures(hitBox(e), { layers: [L.stops, L.line] }).length > 0
      m.getCanvas().style.cursor = hit ? 'pointer' : ''
    })

    map.current = m
    // Solo en desarrollo: acceso para pruebas automatizadas.
    if (import.meta.env.DEV) (window as unknown as { __map?: MLMap }).__map = m
    return () => {
      m.remove()
      map.current = null
    }
  }, [])

  // Modo claro / oscuro (style.load vuelve a agregar capas e íconos).
  useEffect(() => {
    if (themeRef.current === theme) return
    themeRef.current = theme
    map.current?.setStyle(STYLES[theme])
  }, [theme])

  // Datos nuevos.
  useEffect(() => {
    ;(map.current?.getSource('routes') as GeoJSONSource | undefined)?.setData(routesFC)
  }, [routesFC])
  useEffect(() => {
    ;(map.current?.getSource('stops') as GeoJSONSource | undefined)?.setData(stopsFC)
  }, [stopsFC])

  useEffect(() => {
    ;(map.current?.getSource('draft') as GeoJSONSource | undefined)?.setData(draftFC)
  }, [draftFC])

  // Percances en tiempo real: un ícono por alerta sobre su ruta.
  useEffect(() => {
    const m = map.current
    if (!m) return
    const current = alertMarkers.current
    const keep = new Set(alerts.map((a) => a.id))
    for (const [id, mk] of current) if (!keep.has(id)) (mk.remove(), current.delete(id))
    for (const a of alerts) {
      const existing = current.get(a.id)
      if (existing) {
        existing.setLngLat(a.at)
        continue
      }
      const el = document.createElement('button')
      el.className = 'alert-pin'
      el.type = 'button'
      el.textContent = a.icon
      el.title = a.label
      el.setAttribute('aria-label', `Percance: ${a.label}`)
      el.addEventListener('click', (ev) => {
        ev.stopPropagation()
        cb.current.onRouteClick(a.routeId)
      })
      current.set(a.id, new Marker({ element: el }).setLngLat(a.at).addTo(m))
    }
  }, [alerts])
  useEffect(() => () => alertMarkers.current.forEach((mk) => mk.remove()), [])

  // Resaltar ruta seleccionada.
  useEffect(() => {
    const m = map.current
    if (!m?.getLayer(L.line)) return
    m.setFilter(L.highlight, ['==', ['get', 'id'], selectedRouteId ?? -1])
    m.setPaintProperty(L.line, 'line-opacity', lineOpacity(selectedRouteId, !!plan))
  }, [selectedRouteId, plan])

  // Dibujar el viaje elegido.
  useEffect(() => {
    let cancelled = false
    signMarker.current?.remove()
    signMarker.current = null
    ;(async () => {
      let rides = EMPTY_FC
      let walks = EMPTY_FC
      const pts: [number, number][] = []
      if (plan) {
        // El punto de partida se resuelve aquí; la ubicación GPS se descifra solo para dibujar.
        let originPt: [number, number] | null = null
        const o = cb.current.origin
        if (o?.kind === 'point') originPt = [o.lng, o.lat]
        else if (o?.kind === 'gps') {
          const c = await readLocation()
          if (c) originPt = [c.lng, c.lat]
        }
        if (cancelled) return
        rides = {
          type: 'FeatureCollection',
          features: plan.rides.map((r) => ({
            type: 'Feature',
            geometry: { type: 'LineString', coordinates: r.coords },
            properties: { color: r.color },
          })),
        }
        walks = {
          type: 'FeatureCollection',
          features: plan.walks.flatMap((w) => {
            const from = w.from === 'origin' ? originPt : w.from
            // Trazado por calles si ya llegó de OSRM; si no, línea recta.
            const coordinates = w.coords && w.coords.length > 1 ? w.coords : from ? [from, w.to] : null
            return coordinates ? [{ type: 'Feature' as const, geometry: { type: 'LineString' as const, coordinates }, properties: {} }] : []
          }),
        }
        for (const r of plan.rides) pts.push(...r.coords)
        for (const f of walks.features) pts.push(...((f.geometry as GeoJSON.LineString).coordinates as [number, number][]))
      }
      planFC.current = { rides, walks }
      const m = map.current
      if (!m) return
      ;(m.getSource('plan-rides') as GeoJSONSource | undefined)?.setData(rides)
      ;(m.getSource('plan-walks') as GeoJSONSource | undefined)?.setData(walks)
      if (!plan) return
      const el = document.createElement('div')
      el.className = 'plan-sign'
      el.textContent = plan.sign.text
      signMarker.current = new Marker({ element: el, anchor: 'bottom', offset: [0, -14] }).setLngLat(plan.sign.at).addTo(m)
      if (pts.length) {
        const xs = pts.map((p) => p[0])
        const ys = pts.map((p) => p[1])
        const desktop = window.innerWidth >= 768
        m.fitBounds(
          [
            [Math.min(...xs), Math.min(...ys)],
            [Math.max(...xs), Math.max(...ys)],
          ],
          {
            padding: desktop
              ? { top: 140, bottom: 70, left: 460, right: 110 }
              : { top: 150, bottom: window.innerHeight * 0.58, left: 50, right: 80 },
            maxZoom: 16,
            duration: 800,
          },
        )
      }
    })()
    return () => {
      cancelled = true
    }
  }, [plan, readLocation])

  useEffect(() => () => void signMarker.current?.remove(), [])

  // Parada seleccionada: ícono más grande.
  useEffect(() => {
    const m = map.current
    if (!m?.getLayer(L.stops)) return
    m.setLayoutProperty(L.stops, 'icon-size', stopSize(selectedStopId))
  }, [selectedStopId])

  useEffect(() => {
    const m = map.current
    if (!m) return
    m.getCanvas().style.cursor = picking ? 'crosshair' : ''
    // Al dibujar o elegir un punto, dos toques seguidos son dos puntos, no un acercamiento.
    if (picking) m.doubleClickZoom.disable()
    else m.doubleClickZoom.enable()
  }, [picking])

  // Marcador de "Tu ubicación": se descifra solo para colocarlo y no se guarda en React.
  useEffect(() => {
    let cancelled = false
    readLocation().then((c) => {
      if (cancelled || !map.current) return
      if (!c) {
        userMarker.current?.remove()
        userMarker.current = null
        return
      }
      if (!userMarker.current) {
        userMarker.current = new Marker({ element: dot('user-dot', 'Tu ubicación') })
          .setLngLat([c.lng, c.lat])
          .addTo(map.current)
        // Solo al aparecer el marcador: durante el seguimiento no se mueve el mapa en cada lectura.
        if (cb.current.origin?.kind === 'gps')
          map.current.flyTo({ center: [c.lng, c.lat], zoom: Math.max(map.current.getZoom(), 14) })
      } else {
        userMarker.current.setLngLat([c.lng, c.lat])
      }
    })
    return () => {
      cancelled = true
    }
  }, [locationVersion, readLocation])

  // Al desmontar también se elimina el marcador del usuario.
  useEffect(() => () => void userMarker.current?.remove(), [])

  useEffect(() => {
    originMarker.current?.remove()
    originMarker.current = null
    if (origin?.kind === 'point' && map.current) {
      originMarker.current = new Marker({ element: dot('pin pin-origin', 'Origen') })
        .setLngLat([origin.lng, origin.lat])
        .addTo(map.current)
    }
  }, [origin])

  useEffect(() => {
    destMarker.current?.remove()
    destMarker.current = null
    if (destination && map.current) {
      destMarker.current = new Marker({ element: dot('pin pin-dest', 'Destino') })
        .setLngLat([destination.lng, destination.lat])
        .addTo(map.current)
    }
  }, [destination])

  // Posición en línea: maplibre-gl.css pone `.maplibregl-map { position: relative }`, que
  // gana a las utilidades de Tailwind v4 (van en @layer) y dejaba el mapa con altura 0.
  return <div ref={container} style={{ position: 'absolute', inset: 0 }} aria-label="Mapa" role="region" />
})
