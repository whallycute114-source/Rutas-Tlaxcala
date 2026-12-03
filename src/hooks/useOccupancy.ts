import { useEffect, useMemo, useState } from 'react'
import { OCCUPANCY_TTL_MIN, fetchOccupancy, type OccupancyReport } from '../lib/community'
import { supabase } from '../lib/supabase'

/** Reportes de ocupación de los últimos 30 min, en tiempo real. */
export function useOccupancy(routeIds: number[]) {
  const [reports, setReports] = useState<Map<number, OccupancyReport>>(new Map())
  const [now, setNow] = useState(() => Date.now())
  const [reload, setReload] = useState(0)
  const key = routeIds.join(',')

  useEffect(() => {
    if (!supabase || !routeIds.length) {
      setReports(new Map())
      return
    }
    let cancelled = false
    fetchOccupancy(routeIds).then((list) => !cancelled && setReports(new Map(list.map((r) => [r.id, r]))))
    return () => {
      cancelled = true
    }
  }, [key, reload])

  useEffect(() => {
    if (!supabase || !routeIds.length) return
    const ids = new Set(routeIds)
    const channel = supabase
      .channel(`occupancy-${key}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'route_occupancy_reports' }, (payload) => {
        const r = payload.new as OccupancyReport
        if (ids.has(r.route_id)) setReports((cur) => new Map(cur).set(r.id, r))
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

  const byRoute = useMemo(() => {
    const limit = now - OCCUPANCY_TTL_MIN * 60_000
    const m = new Map<number, OccupancyReport[]>()
    for (const r of reports.values()) {
      if (new Date(r.created_at).getTime() < limit) continue
      if (!m.has(r.route_id)) m.set(r.route_id, [])
      m.get(r.route_id)!.push(r)
    }
    for (const list of m.values()) list.sort((a, b) => b.created_at.localeCompare(a.created_at))
    return m
  }, [reports, now])

  return { byRoute, refresh: () => setReload((n) => n + 1) }
}
