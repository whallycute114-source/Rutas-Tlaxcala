import { useState } from 'react'
import { useAuthContext } from '../../hooks/useAuth'
import { OCCUPANCY, reportOccupancy, type OccupancyReport, type OccupancyStatus } from '../../lib/community'
import type { StopRow } from '../../lib/supabase'
import { AuthBox } from '../community/AuthBox'

export const minutesAgo = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  return m < 1 ? 'hace un momento' : `hace ${m} min`
}

/** Último reporte de ocupación en una línea (para listas). */
export function OccupancyBadge({ report, stopName }: { report?: OccupancyReport; stopName?: (id: number) => string | undefined }) {
  if (!report) return null
  const o = OCCUPANCY.find((x) => x.id === report.status)!
  const where = report.stop_id != null ? stopName?.(report.stop_id) : undefined
  return (
    <span className={`block text-xs font-medium ${o.tone}`}>
      {o.icon} {o.label}
      {where ? ` en ${where}` : ''} · {minutesAgo(report.created_at)}
    </span>
  )
}

/** "¿Cómo viene la unidad?": botones rápidos + últimos reportes. */
export function OccupancySection({
  routeId,
  stops,
  reports,
  onReported,
}: {
  routeId: number
  stops: StopRow[]
  reports: OccupancyReport[]
  onReported: () => void
}) {
  const { user } = useAuthContext()
  const [stopId, setStopId] = useState<number | ''>('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [askLogin, setAskLogin] = useState(false)
  const name = (id: number) => stops.find((s) => s.id === id)?.name

  const send = async (status: OccupancyStatus) => {
    if (!user) return setAskLogin(true)
    setBusy(true)
    setMsg(null)
    try {
      await reportOccupancy(routeId, status, stopId === '' ? null : stopId)
      setMsg({ ok: true, text: 'Gracias: ya lo ven quienes esperan esta ruta.' })
      onReported()
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">¿Cómo viene la unidad?</h3>
      {reports.length > 0 ? (
        <ul className="mt-1.5 flex flex-col gap-0.5">
          {reports.slice(0, 3).map((r) => (
            <li key={r.id}>
              <OccupancyBadge report={r} stopName={name} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Nadie ha reportado en los últimos 30 min.</p>
      )}

      <div className="mt-2.5 flex flex-col gap-2">
        <label className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          Estoy en
          <select
            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-base text-slate-900 md:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            value={stopId}
            onChange={(e) => setStopId(e.target.value === '' ? '' : Number(e.target.value))}
          >
            <option value="">(no indicar parada)</option>
            {stops.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-3 gap-1.5">
          {OCCUPANCY.map((o) => (
            <button
              key={o.id}
              disabled={busy}
              onClick={() => send(o.id)}
              className="rounded-xl border border-slate-200 px-1.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span className="block text-base" aria-hidden>{o.icon}</span>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      {askLogin && !user && <div className="mt-2"><AuthBox reason="Inicia sesión para avisar a los demás (evita reportes falsos)." /></div>}
      {msg && <p className={`mt-2 text-xs ${msg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}`} role="status">{msg.text}</p>}
    </section>
  )
}
