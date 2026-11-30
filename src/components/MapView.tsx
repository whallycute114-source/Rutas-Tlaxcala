import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { Map as MLMap, Marker, setWorkerUrl, type MapMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre v6 carga su worker como archivo aparte: Vite lo copia y nos da la URL final (respeta la ruta base).
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { Theme } from '../hooks/useTheme'
import type { Coords } from '../hooks/useEphemeralLocation'
import type { Destination, LngLat, Origin } from '../types'

// Estilos vectoriales gratuitos (sin API key) de CARTO sobre datos de OpenStreetMap.
const STYLES: Record<Theme, string> = {
  light: 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json',
  dark: 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
}

setWorkerUrl(workerUrl)

export const TLAXCALA: { center: [number, number]; zoom: number } = {
  center: [-98.2375, 19.3181],
  zoom: 11,
}

export interface MapHandle {
  zoomIn(): void
  zoomOut(): void
  flyTo(center: [number, number], zoom?: number): void
}

interface Props {
  theme: Theme
  origin: Origin
  destination: Destination
  /** Cambia cuando hay una nueva ubicación cifrada. */
  locationVersion: number
  /** Descifra la ubicación bajo demanda (no se guarda en estado de React). */
  readLocation: () => Promise<Coords | null>
  onMapClick: (p: LngLat) => void
  picking: boolean
}

function dot(className: string, title: string) {
  const el = document.createElement('div')
  el.className = className
  el.title = title
  return el
}

export const MapView = forwardRef<MapHandle, Props>(function MapView(
  { theme, origin, destination, locationVersion, readLocation, onMapClick, picking },
  ref,
) {
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)
  const userMarker = useRef<Marker | null>(null)
  const originMarker = useRef<Marker | null>(null)
  const destMarker = useRef<Marker | null>(null)
  const clickRef = useRef(onMapClick)
  clickRef.current = onMapClick
  const themeRef = useRef(theme)

  useImperativeHandle(ref, () => ({
    zoomIn: () => map.current?.zoomIn(),
    zoomOut: () => map.current?.zoomOut(),
    flyTo: (center, zoom) => map.current?.flyTo({ center, zoom: zoom ?? map.current.getZoom(), essential: true }),
  }))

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
    m.on('click', (e: MapMouseEvent) => clickRef.current({ lng: e.lngLat.lng, lat: e.lngLat.lat }))
    map.current = m
    return () => {
      m.remove()
      map.current = null
    }
  }, [])

  // Modo claro / oscuro.
  useEffect(() => {
    if (themeRef.current === theme) return
    themeRef.current = theme
    map.current?.setStyle(STYLES[theme])
  }, [theme])

  useEffect(() => {
    const canvas = map.current?.getCanvas()
    if (canvas) canvas.style.cursor = picking ? 'crosshair' : ''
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
      } else {
        userMarker.current.setLngLat([c.lng, c.lat])
      }
      if (origin?.kind === 'gps') map.current.flyTo({ center: [c.lng, c.lat], zoom: Math.max(map.current.getZoom(), 14) })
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

  return <div ref={container} className="absolute inset-0" aria-label="Mapa" role="region" />
})
