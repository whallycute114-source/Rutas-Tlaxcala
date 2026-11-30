import type { TransportType } from '../data/catalog'
import type { TransitIndex } from '../hooks/useTransitNetwork'
import type { LngLat } from '../types'
import { nearestStop } from './geo'
import type { RouteRow, StopRow } from './supabase'

export interface RouteMatch {
  route: RouteRow
  board: StopRow
  alight: StopRow
  walkToBoard: number
  walkFromAlight: number
}

/**
 * Rutas directas (sin transbordo) que pasan cerca del origen y del destino.
 * Todo se calcula en el navegador con la red ya descargada: la ubicación del
 * usuario nunca sale del dispositivo.
 */
export function findDirectRoutes(
  net: TransitIndex,
  origin: LngLat,
  destination: LngLat,
  types: TransportType[],
  maxWalkM = 1500,
): RouteMatch[] {
  const out: RouteMatch[] = []
  for (const route of net.routes) {
    if (route.status === 'suspended') continue
    if (types.length && !types.includes(route.transport_type)) continue
    const stops = net.stopsOfRoute.get(route.id) ?? []
    if (stops.length < 2) continue
    const b = nearestStop(origin, stops)
    const a = nearestStop(destination, stops)
    if (!a || !b || a.stop.id === b.stop.id) continue
    if (b.distance > maxWalkM || a.distance > maxWalkM) continue
    out.push({ route, board: b.stop, alight: a.stop, walkToBoard: b.distance, walkFromAlight: a.distance })
  }
  return out.sort(
    (x, y) =>
      x.walkToBoard + x.walkFromAlight - (y.walkToBoard + y.walkFromAlight) ||
      y.route.operator_priority - x.route.operator_priority,
  )
}
