import type { StopRow } from './supabase'
import type { LngLat } from '../types'

/** Distancia en metros (haversine). Se calcula en el navegador: nada sale a la red. */
export function distanceM(a: LngLat, b: LngLat): number {
  const R = 6371008.8
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(b.lat - a.lat)
  const dLng = toRad(b.lng - a.lng)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

export function nearestStop(p: LngLat, stops: StopRow[]): { stop: StopRow; distance: number } | null {
  let best: { stop: StopRow; distance: number } | null = null
  for (const s of stops) {
    const d = distanceM(p, s)
    if (!best || d < best.distance) best = { stop: s, distance: d }
  }
  return best
}

export const formatDistance = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`)
