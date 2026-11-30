import { useEffect, useMemo, useState } from 'react'
import { fetchNetwork, supabase, type Network, type RouteRow, type StopRow } from '../lib/supabase'

export interface TransitIndex extends Network {
  routeById: Map<number, RouteRow>
  stopById: Map<number, StopRow>
  /** Paradas de cada ruta en orden. */
  stopsOfRoute: Map<number, StopRow[]>
  /** Rutas que paran en cada parada. */
  routesAtStop: Map<number, RouteRow[]>
  /** Tarifas por tramo: clave `ruta:desde:hasta`. */
  fareMap: Map<string, number>
}

const EMPTY: Network = { routes: [], stops: [], routeStops: [], fares: [] }

export function useTransitNetwork(stateId: string, enabled: boolean) {
  const [data, setData] = useState<Network>(EMPTY)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setData(EMPTY)
    setError(null)
    if (!enabled || !supabase) return
    let cancelled = false
    setLoading(true)
    fetchNetwork(stateId)
      .then((n) => !cancelled && setData(n))
      .catch(() => !cancelled && setError('No se pudieron cargar las rutas. Revisa tu conexión.'))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [stateId, enabled])

  const index = useMemo<TransitIndex>(() => {
    const routeById = new Map(data.routes.map((r) => [r.id, r]))
    const stopById = new Map(data.stops.map((s) => [s.id, s]))
    const stopsOfRoute = new Map<number, StopRow[]>()
    const routesAtStop = new Map<number, RouteRow[]>()
    const sorted = [...data.routeStops].sort((a, b) => a.route_id - b.route_id || a.stop_sequence - b.stop_sequence)
    for (const rs of sorted) {
      const route = routeById.get(rs.route_id)
      const stop = stopById.get(rs.stop_id)
      if (!route || !stop) continue
      if (!stopsOfRoute.has(route.id)) stopsOfRoute.set(route.id, [])
      stopsOfRoute.get(route.id)!.push(stop)
      if (!routesAtStop.has(stop.id)) routesAtStop.set(stop.id, [])
      routesAtStop.get(stop.id)!.push(route)
    }
    const fareMap = new Map(data.fares.map((f) => [`${f.route_id}:${f.from_stop_id}:${f.to_stop_id}`, f.price_mxn]))
    return { ...data, routeById, stopById, stopsOfRoute, routesAtStop, fareMap }
  }, [data])

  return { network: index, loading, error, configured: !!supabase }
}
