import { useState } from 'react'
import { TRANSPORT_TYPES, type TransportType } from '../../data/catalog'
import { useAuthContext } from '../../hooks/useAuth'
import { submitContribution, type Contribution } from '../../lib/community'
import { distanceM, formatDistance } from '../../lib/geo'
import { STREET_ATTRIBUTION, simplifyPath } from '../../lib/streetRoutingService'
import type { StopRow } from '../../lib/supabase'
import { AuthBox } from './AuthBox'
import { ContributionList } from './ContributionList'

const input =
  'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-base text-slate-900 outline-none focus:border-teal-500 md:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
const label = 'flex flex-col gap-1 text-xs text-slate-500 dark:text-slate-400'

interface Props {
  stateId: string
  stateName: string
  stopById: Map<number, StopRow>
  draft: [number, number][]
  /** Trazado ya ajustado a las calles (o recto donde no se pudo). */
  snappedPath: [number, number][]
  snapToRoads: boolean
  onSnapToRoads: (v: boolean) => void
  snapPending: number
  snapStraightSegments: number
  drawing: boolean
  onStartDraw: () => void
  onUndo: () => void
  onClear: () => void
  onClose: () => void
  onPreview: (c: Contribution) => void
}

function pathLength(p: [number, number][]) {
  let d = 0
  for (let i = 1; i < p.length; i++) d += distanceM({ lng: p[i - 1][0], lat: p[i - 1][1] }, { lng: p[i][0], lat: p[i][1] })
  return d
}

/** "+ Aportar información": dibujar una ruta nueva y votar rutas propuestas. */
export function ContributePanel(p: Props) {
  const { user } = useAuthContext()
  const [name, setName] = useState('')
  const [type, setType] = useState<TransportType>('combi')
  const [originName, setOriginName] = useState('')
  const [destName, setDestName] = useState('')
  const [signboard, setSignboard] = useState('')
  const [colors, setColors] = useState<string[]>(['#ffffff', '#0f766e'])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [reload, setReload] = useState(0)

  return (
    <article className="flex flex-col gap-4" aria-label="Aportar información">
      <header className="flex items-start gap-3">
        <button
          onClick={p.onClose}
          className="-ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Volver"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Comunidad · {p.stateName}</p>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">+ Aportar información</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Todo entra como “pendiente de verificación” y se aplica cuando 5 personas distintas lo confirman.
          </p>
        </div>
      </header>

      <AuthBox />

      {user && (
        <section className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Dibujar una ruta nueva</h3>
          {!p.drawing && p.draft.length === 0 ? (
            <>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                Toca el mapa en la base, en las esquinas donde la unidad da vuelta y en el final del recorrido. Con “Seguir calles” activado,
                cada tramo se une solo por las avenidas reales.
              </p>
              <button onClick={p.onStartDraw} className="mt-2 w-full rounded-xl bg-teal-600 px-3 py-2.5 text-sm font-semibold text-white hover:bg-teal-700">
                Empezar a dibujar
              </button>
            </>
          ) : (
            <form
              className="mt-2 flex flex-col gap-2.5"
              onSubmit={async (e) => {
                e.preventDefault()
                if (p.draft.length < 2) return setMsg({ ok: false, text: 'Toca al menos 2 puntos en el mapa.' })
                if (p.snapPending > 0) return setMsg({ ok: false, text: 'Espera un momento: aún se están ajustando tramos a las calles.' })
                setBusy(true)
                setMsg(null)
                try {
                  await submitContribution({
                    state_id: p.stateId,
                    route_id: null,
                    kind: 'new_route',
                    note,
                    payload: {
                      name: name.trim(),
                      transport_type: type,
                      origin_name: originName.trim(),
                      destination_name: destName.trim(),
                      signboard_text: signboard.trim(),
                      livery_colors: colors.map((c) => c.toUpperCase()),
                      // Trazado por calles, simplificado a ≤ 480 puntos (el servidor acepta hasta 500).
                      path: simplifyPath(p.snappedPath).map(([x, y]) => [Number(x.toFixed(6)), Number(y.toFixed(6))]),
                    },
                  })
                  setMsg({ ok: true, text: '¡Gracias! Tu ruta quedó pendiente de verificación.' })
                  setName('')
                  setOriginName('')
                  setDestName('')
                  setSignboard('')
                  setNote('')
                  p.onClear()
                  setReload((n) => n + 1)
                } catch (err) {
                  setMsg({ ok: false, text: (err as Error).message })
                } finally {
                  setBusy(false)
                }
              }}
            >
              <div className="flex items-center justify-between rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <span>
                  {p.draft.length} puntos · {formatDistance(pathLength(p.snappedPath))}
                  {p.snapPending > 0 && ' · ajustando a calles…'}
                </span>
                <span className="flex gap-3">
                  {!p.drawing && (
                    <button type="button" className="font-medium text-teal-700 dark:text-teal-400" onClick={p.onStartDraw}>
                      Seguir dibujando
                    </button>
                  )}
                  <button type="button" className="font-medium text-slate-600 dark:text-slate-300" onClick={p.onUndo} disabled={!p.draft.length}>
                    Deshacer
                  </button>
                  <button type="button" className="font-medium text-rose-600" onClick={p.onClear}>
                    Borrar
                  </button>
                </span>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <input type="checkbox" checked={p.snapToRoads} onChange={(e) => p.onSnapToRoads(e.target.checked)} />
                Seguir calles automáticamente
              </label>
              {p.snapToRoads && p.snapStraightSegments > 0 && (
                <p className="-mt-1 text-[11px] text-amber-700 dark:text-amber-400">
                  {p.snapStraightSegments === 1 ? 'Un tramo quedó' : `${p.snapStraightSegments} tramos quedaron`} en línea recta porque el servicio de calles
                  no respondió a tiempo. Puedes deshacer y volver a tocar el punto.
                </p>
              )}
              {p.snapToRoads && <p className="-mt-1 text-[10px] text-slate-400">{STREET_ATTRIBUTION}</p>}
              <label className={label}>Nombre de la ruta<input required minLength={3} maxLength={120} className={input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Tlaxcala - Tlaxco" /></label>
              <label className={label}>Tipo de unidad
                <select className={input} value={type} onChange={(e) => setType(e.target.value as TransportType)}>
                  {TRANSPORT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.icon} {t.label}</option>)}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className={label}>Base de salida (1er punto)<input required minLength={2} maxLength={120} className={input} value={originName} onChange={(e) => setOriginName(e.target.value)} /></label>
                <label className={label}>Base final (último punto)<input required minLength={2} maxLength={120} className={input} value={destName} onChange={(e) => setDestName(e.target.value)} /></label>
              </div>
              <label className={label}>Letrero del parabrisas<input maxLength={60} className={input} value={signboard} onChange={(e) => setSignboard(e.target.value)} placeholder="Ej. TLAXCALA · TLAXCO" /></label>
              <div className={label}>
                Colores de la unidad (hasta 3)
                <div className="flex items-center gap-2">
                  {colors.map((c, i) => (
                    <input
                      key={i}
                      type="color"
                      value={c}
                      aria-label={`Color ${i + 1}`}
                      onChange={(e) => setColors(colors.map((x, j) => (j === i ? e.target.value : x)))}
                      className="h-9 w-12 cursor-pointer rounded border border-slate-200 bg-transparent dark:border-slate-700"
                    />
                  ))}
                  {colors.length < 3 && <button type="button" className="text-xs text-teal-700 dark:text-teal-400" onClick={() => setColors([...colors, '#facc15'])}>+ color</button>}
                  {colors.length > 1 && <button type="button" className="text-xs text-slate-500" onClick={() => setColors(colors.slice(0, -1))}>− quitar</button>}
                </div>
              </div>
              <label className={label}>Comentario (opcional)<input maxLength={500} className={input} value={note} onChange={(e) => setNote(e.target.value)} /></label>
              <button disabled={busy || p.draft.length < 2} className="rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60">
                {busy ? 'Enviando…' : 'Enviar ruta para verificación'}
              </button>
            </form>
          )}
          {msg && <p className={`mt-2 text-xs ${msg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}`} role="status">{msg.text}</p>}
        </section>
      )}

      <section className="rounded-2xl bg-slate-100 p-3 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        <strong className="text-slate-800 dark:text-slate-100">¿Corregir una ruta que ya existe?</strong> Toca su línea en el mapa y usa
        “+ Aportar información a esta ruta” en su tarjeta: horario, tarifas, paradas y foto.
      </section>

      <ContributionList stateId={p.stateId} kind="new_route" stopById={p.stopById} reloadKey={reload} title="Rutas nuevas propuestas" onPreview={p.onPreview} />
    </article>
  )
}
