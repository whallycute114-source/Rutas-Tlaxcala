import { useState } from 'react'
import { useAuthContext } from '../../hooks/useAuth'
import { ALERT_TYPES, confirmAlert, reportAlert, type AlertType, type RouteAlert } from '../../lib/community'
import { AuthBox } from './AuthBox'

const ago = (iso: string) => {
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  return min < 1 ? 'hace un momento' : min < 60 ? `hace ${min} min` : `hace ${Math.floor(min / 60)} h ${min % 60} min`
}

/** Percances activos de una ruta y botón para reportar. */
export function AlertsSection({ routeId, alerts, onChanged }: { routeId: number; alerts: RouteAlert[]; onChanged?: () => void }) {
  const { user } = useAuthContext()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const run = async (fn: () => Promise<string>) => {
    setBusy(true)
    setMsg(null)
    try {
      setMsg({ ok: true, text: await fn() })
      onChanged?.()
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="flex flex-col gap-2">
      {alerts.map((a) => {
        const t = ALERT_TYPES.find((x) => x.id === a.alert_type)
        return (
          <div key={a.id} className="rounded-xl border border-rose-200 bg-rose-50 p-3 dark:border-rose-900 dark:bg-rose-950/40" role="alert">
            <p className="text-sm font-semibold text-rose-800 dark:text-rose-200">
              {t?.icon} {t?.label}
            </p>
            {a.note && <p className="text-xs text-rose-700 dark:text-rose-300">“{a.note}”</p>}
            <p className="mt-0.5 text-[11px] text-rose-700/80 dark:text-rose-300/80">
              Reportado {ago(a.created_at)} · {a.confirmations} {a.confirmations === 1 ? 'persona' : 'personas'} · se borra en{' '}
              {Math.max(1, Math.round((new Date(a.expires_at).getTime() - Date.now()) / 60000))} min si nadie lo confirma
            </p>
            {user && (
              <button
                disabled={busy}
                className="mt-1.5 rounded-full border border-rose-300 px-2.5 py-1 text-xs font-medium text-rose-800 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:text-rose-200 dark:hover:bg-rose-900"
                onClick={() => run(async () => `Gracias. Ahora lo confirman ${await confirmAlert(a.id)} personas.`)}
              >
                El problema sigue
              </button>
            )}
          </div>
        )
      })}

      <button
        onClick={() => {
          setOpen(!open)
          setMsg(null)
        }}
        className="rounded-xl border border-rose-300 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300 dark:hover:bg-rose-950/40"
      >
        ⚠️ Reportar percance en esta ruta
      </button>
      {open &&
        (!user ? (
          <AuthBox reason="Inicia sesión para reportar percances." />
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {ALERT_TYPES.map((t) => (
              <button
                key={t.id}
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const r = await reportAlert(routeId, t.id as AlertType)
                    setOpen(false)
                    return r === 'created'
                      ? 'Reporte enviado: ya aparece en el mapa de todos. Se borra en 2 horas si nadie lo confirma.'
                      : 'Alguien ya lo había reportado: sumamos tu confirmación.'
                  })
                }
                className="rounded-xl border border-slate-200 px-2 py-2.5 text-left text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span className="mr-1">{t.icon}</span>
                {t.label}
              </button>
            ))}
          </div>
        ))}
      {msg && <p className={`text-xs ${msg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}`} role="status">{msg.text}</p>}
    </section>
  )
}
