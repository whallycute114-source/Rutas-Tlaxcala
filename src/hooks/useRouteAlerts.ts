import { useEffect, useMemo, useState } from 'react'
import { fetchActiveAlerts, type RouteAlert } from '../lib/community'
import { supabase } from '../lib/supabase'

/**
 * Alertas activas de las rutas cargadas, en tiempo real (Supabase Realtime).
 * Las vencidas se ocultan solas aunque el servidor tarde en borrarlas.
 */
export function useRouteAlerts(routeIds: number[]) {
  const [alerts, setAlerts] = useState<Map<number, RouteAlert>>(new Map())
  const [now, setNow] = useState(() => Date.now())
  const key = routeIds.join(',')
  const [reload, setReload] = useState(0)

  // Carga inicial (y recarga tras un reporte propio, sin esperar al tiempo real).
  useEffect(() => {
    if (!supabase || !routeIds.length) return
    let cancelled = false
    fetchActiveAlerts(routeIds)
      .then((list) => !cancelled && setAlerts(new Map(list.map((a) => [a.id, a]))))
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [key, reload])

  useEffect(() => {
    if (!supabase || !routeIds.length) {
      setAlerts(new Map())
      return
    }
    const ids = new Set(routeIds)

    const channel = supabase
      .channel(`route-alerts-${key}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'route_alerts' }, (payload) => {
        setAlerts((cur) => {
          const next = new Map(cur)
          if (payload.eventType === 'DELETE') {
            next.delete((payload.old as { id: number }).id)
          } else {
            const a = payload.new as RouteAlert
            if (ids.has(a.route_id)) next.set(a.id, a)
          }
          return next
        })
      })
      .subscribe()

    return () => {
      supabase?.removeChannel(channel)
    }
  }, [key])

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(t)
  }, [])

  const active = useMemo(
    () => [...alerts.values()].filter((a) => new Date(a.expires_at).getTime() > now),
    [alerts, now],
  )
  const byRoute = useMemo(() => {
    const m = new Map<number, RouteAlert[]>()
    for (const a of active) {
      if (!m.has(a.route_id)) m.set(a.route_id, [])
      m.get(a.route_id)!.push(a)
    }
    return m
  }, [active])

  const refresh = () => setReload((n) => n + 1)

  return { alerts: active, byRoute, refresh }
}
