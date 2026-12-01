import { useEffect, useState } from 'react'
import { useAuthContext } from '../../hooks/useAuth'
import { shrinkPhoto } from '../../lib/image'
import { submitContribution, uploadUnitPhoto, type ContributionKind } from '../../lib/community'
import type { RouteRow, StopRow } from '../../lib/supabase'
import type { LngLat } from '../../types'
import { AuthBox } from './AuthBox'
import { FEATURES, type FeatureKey } from '../route/RouteFeatures'

type Form = 'schedule' | 'fare' | 'stop_add' | 'stop_rename' | 'photo' | 'features' | null

const input =
  'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-base text-slate-900 outline-none focus:border-teal-500 md:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
const label = 'flex flex-col gap-1 text-xs text-slate-500 dark:text-slate-400'

interface Props {
  route: RouteRow
  stops: StopRow[]
  /** Formulario a abrir directamente (p. ej. tras "Reportar error" en la tarifa). */
  openForm?: { form: Form; n: number }
  /** Pide al mapa que el usuario toque la ubicación de la nueva parada. */
  onRequestStopPoint: () => void
  stopPoint: LngLat | null
  onSubmitted: () => void
}

/** Formularios para corregir una ruta. Todo entra como "pendiente de verificación". */
export function RouteContribute({ route, stops, openForm, onRequestStopPoint, stopPoint, onSubmitted }: Props) {
  const { user } = useAuthContext()
  const [form, setForm] = useState<Form>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [note, setNote] = useState('')

  // Campos
  const [first, setFirst] = useState(route.first_departure?.slice(0, 5) ?? '')
  const [last, setLast] = useState(route.last_departure?.slice(0, 5) ?? '')
  const [freq, setFreq] = useState(route.frequency_minutes?.toString() ?? '')
  const [dur, setDur] = useState(route.trip_duration_minutes?.toString() ?? '')
  const [fromId, setFromId] = useState<number>(stops[0]?.id ?? 0)
  const [toId, setToId] = useState<number>(stops[stops.length - 1]?.id ?? 0)
  const [price, setPrice] = useState('')
  const [both, setBoth] = useState(true)
  const [stopName, setStopName] = useState('')
  const [afterId, setAfterId] = useState<number | ''>(stops[0]?.id ?? '')
  const [isTerminal, setIsTerminal] = useState(false)
  const [renameId, setRenameId] = useState<number>(stops[0]?.id ?? 0)
  const tri = (v: boolean | null | undefined) => (v === true ? 'yes' : v === false ? 'no' : '')
  const [feat, setFeat] = useState<Record<FeatureKey, string>>({
    allows_bulky_cargo: tri(route.allows_bulky_cargo),
    allows_pets: tri(route.allows_pets),
    accessible: tri(route.accessible),
  })
  const [photo, setPhoto] = useState<{ blob: Blob; url: string; kb: number; origKb: number } | null>(null)

  useEffect(() => {
    if (openForm?.form) setForm(openForm.form)
  }, [openForm])

  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo])

  const send = async (kind: ContributionKind, payload: Record<string, unknown>) => {
    setBusy(true)
    setMsg(null)
    try {
      await submitContribution({ state_id: route.state_id, route_id: route.id, kind, payload, note })
      setMsg({ ok: true, text: '¡Gracias! Tu aporte quedó pendiente de verificación: se aplica cuando 5 personas lo confirmen.' })
      setForm(null)
      setNote('')
      setPhoto(null)
      onSubmitted()
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message })
    } finally {
      setBusy(false)
    }
  }

  const options: { id: Exclude<Form, null>; label: string }[] = [
    { id: 'schedule', label: 'Horario' },
    { id: 'fare', label: 'Tarifa' },
    { id: 'stop_add', label: 'Agregar parada' },
    { id: 'stop_rename', label: 'Corregir nombre de parada' },
    { id: 'photo', label: 'Subir foto de la unidad' },
    { id: 'features', label: 'Bultos, mascotas, accesibilidad' },
  ]

  return (
    <section className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700">
      <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">+ Aportar información a esta ruta</h3>
      {!user ? (
        <AuthBox reason="Inicia sesión para corregir horarios, tarifas o paradas y subir fotos." />
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5">
            {options.map((o) => (
              <button
                key={o.id}
                onClick={() => {
                  setForm(form === o.id ? null : o.id)
                  setMsg(null)
                }}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                  form === o.id
                    ? 'border-teal-600 bg-teal-600 text-white'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>

          {form && (
            <form
              className="mt-3 flex flex-col gap-2.5"
              onSubmit={async (e) => {
                e.preventDefault()
                if (form === 'schedule') {
                  const p: Record<string, unknown> = {}
                  if (first) p.first_departure = first
                  if (last) p.last_departure = last
                  if (freq) p.frequency_minutes = Number(freq)
                  if (dur) p.trip_duration_minutes = Number(dur)
                  await send('schedule', p)
                } else if (form === 'fare') {
                  await send('fare', { from_stop_id: fromId, to_stop_id: toId, price_mxn: Number(price), both_directions: both })
                } else if (form === 'stop_add') {
                  if (!stopPoint) return setMsg({ ok: false, text: 'Toca en el mapa dónde está la parada.' })
                  await send('stop_add', {
                    name: stopName.trim(),
                    lng: stopPoint.lng,
                    lat: stopPoint.lat,
                    is_terminal: isTerminal,
                    after_stop_id: afterId === '' ? null : afterId,
                  })
                } else if (form === 'stop_rename') {
                  await send('stop_rename', { stop_id: renameId, name: stopName.trim() })
                } else if (form === 'features') {
                  const p: Record<string, boolean | null> = {}
                  for (const f of FEATURES) {
                    const now = tri(route[f.key])
                    if (feat[f.key] !== now) p[f.key] = feat[f.key] === '' ? null : feat[f.key] === 'yes'
                  }
                  if (!Object.keys(p).length) return setMsg({ ok: false, text: 'No cambiaste nada.' })
                  await send('features', p)
                } else if (form === 'photo') {
                  if (!photo || !user) return setMsg({ ok: false, text: 'Elige una foto.' })
                  setBusy(true)
                  try {
                    const path = await uploadUnitPhoto(photo.blob, user.id)
                    await send('photo', { storage_path: path })
                  } catch (err) {
                    setMsg({ ok: false, text: (err as Error).message })
                    setBusy(false)
                  }
                }
              }}
            >
              {form === 'schedule' && (
                <div className="grid grid-cols-2 gap-2">
                  <label className={label}>Primera salida<input type="time" className={input} value={first} onChange={(e) => setFirst(e.target.value)} /></label>
                  <label className={label}>Última salida<input type="time" className={input} value={last} onChange={(e) => setLast(e.target.value)} /></label>
                  <label className={label}>Pasa cada (min)<input type="number" min={1} max={240} className={input} value={freq} onChange={(e) => setFreq(e.target.value)} /></label>
                  <label className={label}>Recorrido completo (min)<input type="number" min={1} max={600} className={input} value={dur} onChange={(e) => setDur(e.target.value)} /></label>
                </div>
              )}

              {form === 'fare' && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <label className={label}>Subo en
                      <select className={input} value={fromId} onChange={(e) => setFromId(Number(e.target.value))}>
                        {stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </label>
                    <label className={label}>Bajo en
                      <select className={input} value={toId} onChange={(e) => setToId(Number(e.target.value))}>
                        {stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </label>
                  </div>
                  <label className={label}>Precio (MXN)<input type="number" step="0.5" min={0} max={1000} required className={input} value={price} onChange={(e) => setPrice(e.target.value)} /></label>
                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input type="checkbox" checked={both} onChange={(e) => setBoth(e.target.checked)} /> Cuesta lo mismo de regreso
                  </label>
                </>
              )}

              {form === 'stop_add' && (
                <>
                  <label className={label}>Nombre de la parada<input required minLength={2} maxLength={120} className={input} value={stopName} onChange={(e) => setStopName(e.target.value)} placeholder="Ej. Frente al mercado" /></label>
                  <label className={label}>Va después de
                    <select className={input} value={afterId} onChange={(e) => setAfterId(e.target.value === '' ? '' : Number(e.target.value))}>
                      <option value="">(al inicio de la ruta)</option>
                      {stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input type="checkbox" checked={isTerminal} onChange={(e) => setIsTerminal(e.target.checked)} /> Es base / paradero principal
                  </label>
                  <button type="button" onClick={onRequestStopPoint} className="rounded-lg border border-dashed border-teal-600 px-3 py-2 text-sm text-teal-700 dark:text-teal-400">
                    {stopPoint ? `Ubicación: ${stopPoint.lat.toFixed(5)}, ${stopPoint.lng.toFixed(5)} (tocar para cambiar)` : 'Tocar en el mapa dónde está la parada'}
                  </button>
                </>
              )}

              {form === 'stop_rename' && (
                <>
                  <label className={label}>Parada
                    <select className={input} value={renameId} onChange={(e) => setRenameId(Number(e.target.value))}>
                      {stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                  <label className={label}>Nombre correcto<input required minLength={2} maxLength={120} className={input} value={stopName} onChange={(e) => setStopName(e.target.value)} /></label>
                </>
              )}

              {form === 'features' && (
                <div className="flex flex-col gap-2">
                  {FEATURES.map((f) => (
                    <label key={f.key} className="flex items-center justify-between gap-2 text-sm text-slate-700 dark:text-slate-200">
                      <span>{f.icon} {f.label}</span>
                      <select
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-base md:text-sm dark:border-slate-700 dark:bg-slate-800"
                        value={feat[f.key]}
                        onChange={(e) => setFeat({ ...feat, [f.key]: e.target.value })}
                      >
                        <option value="">Sin dato</option>
                        <option value="yes">Sí</option>
                        <option value="no">No</option>
                      </select>
                    </label>
                  ))}
                </div>
              )}

              {form === 'photo' && (
                <>
                  <label className={label}>
                    Foto de la unidad (de frente, con el letrero visible)
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      className="text-sm"
                      onChange={async (e) => {
                        const f = e.target.files?.[0]
                        if (!f) return
                        setMsg(null)
                        try {
                          const blob = await shrinkPhoto(f)
                          setPhoto({ blob, url: URL.createObjectURL(blob), kb: Math.round(blob.size / 1024), origKb: Math.round(f.size / 1024) })
                        } catch (err) {
                          setMsg({ ok: false, text: (err as Error).message })
                        }
                      }}
                    />
                  </label>
                  {photo && (
                    <figure>
                      <img src={photo.url} alt="Vista previa" className="max-h-48 w-full rounded-lg object-cover" />
                      <figcaption className="mt-1 text-[11px] text-slate-500">
                        Reducida de {photo.origKb.toLocaleString('es-MX')} KB a {photo.kb.toLocaleString('es-MX')} KB · sin datos de ubicación de la cámara
                      </figcaption>
                    </figure>
                  )}
                </>
              )}

              <label className={label}>Comentario (opcional)<input maxLength={500} className={input} value={note} onChange={(e) => setNote(e.target.value)} placeholder="¿Cómo lo sabes? Ej. Lo tomo diario" /></label>
              <button disabled={busy} className="rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60">
                {busy ? 'Enviando…' : 'Enviar para verificación'}
              </button>
            </form>
          )}
        </>
      )}
      {msg && <p className={`mt-2 text-xs ${msg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}`} role="status">{msg.text}</p>}
    </section>
  )
}
