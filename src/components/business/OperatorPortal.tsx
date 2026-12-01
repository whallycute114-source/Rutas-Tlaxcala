import { useCallback, useEffect, useState } from 'react'
import { useAuthContext } from '../../hooks/useAuth'
import {
  createNotice,
  deleteNotice,
  fetchMyOperators,
  fetchMyRequests,
  fetchNotices,
  submitOperatorRequest,
  type MyOperator,
  type OfficialNotice,
  type OperatorRequest,
} from '../../lib/business'
import type { RouteRow } from '../../lib/supabase'
import { AuthBox } from '../community/AuthBox'
import { VerifiedBadge } from './VerifiedBadge'

const input =
  'w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-base text-slate-900 outline-none focus:border-teal-500 md:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
const label = 'flex flex-col gap-1 text-xs text-slate-500 dark:text-slate-400'

const STATUS: Record<OperatorRequest['status'], { text: string; tone: string }> = {
  pending: { text: 'En revisión', tone: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  approved: { text: 'Aprobada', tone: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' },
  rejected: { text: 'No aprobada', tone: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300' },
}

interface Props {
  stateId: string
  stateName: string
  routes: RouteRow[]
  onClose: () => void
}

/** "Soy Empresa Transportista": solicitar verificación y publicar avisos oficiales. */
export function OperatorPortal({ stateId, stateName, routes, onClose }: Props) {
  const { user } = useAuthContext()
  const [requests, setRequests] = useState<OperatorRequest[]>([])
  const [operators, setOperators] = useState<MyOperator[]>([])
  const [notices, setNotices] = useState<OfficialNotice[]>([])

  const load = useCallback(async () => {
    if (!user) return
    const [rq, ops] = await Promise.all([fetchMyRequests(), fetchMyOperators(user.id)])
    setRequests(rq)
    setOperators(ops)
    setNotices(await fetchNotices({ operatorIds: ops.map((o) => o.id) }))
  }, [user])

  useEffect(() => {
    load()
  }, [load])

  return (
    <article className="flex flex-col gap-4" aria-label="Portal para empresas de transporte">
      <header className="flex items-start gap-3">
        <button
          onClick={onClose}
          className="-ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Volver"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Portal para empresas · {stateName}</p>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Soy Empresa Transportista</h2>
        </div>
      </header>

      <section className="rounded-2xl bg-sky-50 p-3 text-sm text-slate-700 dark:bg-sky-950/40 dark:text-slate-200">
        <div className="mb-1.5"><VerifiedBadge /></div>
        Las líneas verificadas aparecen con esta insignia, se muestran primero en los resultados (cuando su tiempo de viaje es
        comparable) y pueden publicar <strong>avisos oficiales de servicio</strong> en sus rutas.
        <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
          El equipo revisa cada solicitud y puede contactarte para pedir comprobantes (concesión, tarjetón o permiso de ruta).
        </p>
      </section>

      <AuthBox reason="Inicia sesión con el correo de la empresa para solicitar la verificación." />

      {user && operators.length > 0 && (
        <NoticeComposer operators={operators} routes={routes} notices={notices} onChanged={load} />
      )}

      {user && requests.length > 0 && (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">Mis solicitudes</h3>
          <ul className="flex flex-col gap-2">
            {requests.map((r) => (
              <li key={r.id} className="rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-900 dark:text-white">{r.company_name}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS[r.status].tone}`}>{STATUS[r.status].text}</span>
                </div>
                <p className="text-xs text-slate-500">Enviada el {new Date(r.created_at).toLocaleDateString('es-MX', { dateStyle: 'medium' })}</p>
                {r.review_note && <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Nota del equipo: {r.review_note}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {user && <RequestForm stateId={stateId} routes={routes} email={user.email ?? ''} onSent={load} />}
    </article>
  )
}

function RequestForm({ stateId, routes, email, onSent }: { stateId: string; routes: RouteRow[]; email: string; onSent: () => void }) {
  const [company, setCompany] = useState('')
  const [contact, setContact] = useState('')
  const [phone, setPhone] = useState('')
  const [mail, setMail] = useState(email)
  const [selected, setSelected] = useState<number[]>([])
  const [other, setOther] = useState('')
  const [message, setMessage] = useState('')
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  return (
    <section className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700">
      <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">Solicitar verificación de mi línea</h3>
      <form
        className="flex flex-col gap-2.5"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!selected.length && !other.trim()) return setMsg({ ok: false, text: 'Indica al menos una ruta que opera tu empresa.' })
          setBusy(true)
          setMsg(null)
          try {
            await submitOperatorRequest({
              state_id: stateId,
              company_name: company.trim(),
              contact_name: contact.trim(),
              phone: phone.trim(),
              email: mail.trim(),
              route_ids: selected,
              other_routes: other,
              message,
              consent,
            })
            setMsg({ ok: true, text: '¡Solicitud enviada! El equipo la revisará y te contactará.' })
            setCompany('')
            setSelected([])
            setOther('')
            setMessage('')
            setConsent(false)
            onSent()
          } catch (err) {
            setMsg({ ok: false, text: (err as Error).message })
          } finally {
            setBusy(false)
          }
        }}
      >
        <label className={label}>Nombre de la empresa o línea<input required minLength={3} maxLength={120} className={input} value={company} onChange={(e) => setCompany(e.target.value)} placeholder="Ej. Autotransportes Tlaxcala-Apizaco" /></label>
        <label className={label}>Persona de contacto<input required minLength={3} maxLength={120} className={input} value={contact} onChange={(e) => setContact(e.target.value)} autoComplete="name" /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className={label}>Teléfono<input required type="tel" pattern="[0-9 +\(\)\-]{8,20}" title="Solo números, espacios, +, ( ) y guiones (8 a 20)" className={input} value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" /></label>
          <label className={label}>Correo<input required type="email" maxLength={160} className={input} value={mail} onChange={(e) => setMail(e.target.value)} autoComplete="email" /></label>
        </div>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-xs text-slate-500 dark:text-slate-400">Rutas que opera (de las que ya están en el mapa)</legend>
          <div className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-lg border border-slate-200 p-2 dark:border-slate-700">
            {routes.length === 0 && <span className="text-xs text-slate-500">No hay rutas cargadas en este estado.</span>}
            {routes.map((r) => (
              <label key={r.id} className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={selected.includes(r.id)}
                  onChange={(e) => setSelected(e.target.checked ? [...selected, r.id] : selected.filter((x) => x !== r.id))}
                />
                {r.name}
              </label>
            ))}
          </div>
        </fieldset>
        <label className={label}>Otras rutas que no aparecen<input maxLength={500} className={input} value={other} onChange={(e) => setOther(e.target.value)} placeholder="Ej. Tlaxcala - Tlaxco por Atlangatepec" /></label>
        <label className={label}>Mensaje (opcional)<textarea maxLength={1000} rows={2} className={input} value={message} onChange={(e) => setMessage(e.target.value)} /></label>
        <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
          <input type="checkbox" required checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
          Acepto que el equipo de Rutas MX use estos datos de contacto solo para verificar mi empresa. No se publican.
        </label>
        <button disabled={busy} className="rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60">
          {busy ? 'Enviando…' : 'Enviar solicitud de verificación'}
        </button>
      </form>
      {msg && <p className={`mt-2 text-xs ${msg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}`} role="status">{msg.text}</p>}
    </section>
  )
}

function NoticeComposer({ operators, routes, notices, onChanged }: { operators: MyOperator[]; routes: RouteRow[]; notices: OfficialNotice[]; onChanged: () => void }) {
  const [opId, setOpId] = useState(operators[0].id)
  const myRoutes = routes.filter((r) => r.operator_id === opId)
  const [routeId, setRouteId] = useState<number | ''>('')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [severity, setSeverity] = useState<'info' | 'warning'>('info')
  const [hours, setHours] = useState(24)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const routeName = (id: number | null) => (id == null ? 'Todas mis rutas' : (routes.find((r) => r.id === id)?.name ?? `Ruta ${id}`))

  return (
    <section className="rounded-2xl border border-sky-200 p-3 dark:border-sky-900">
      <h3 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
        Publicar aviso oficial de servicio <VerifiedBadge small />
      </h3>
      <form
        className="flex flex-col gap-2.5"
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setMsg(null)
          try {
            await createNotice({ operator_id: opId, route_id: routeId === '' ? null : routeId, title, body, severity, hours })
            setMsg({ ok: true, text: 'Aviso publicado: ya aparece en la tarjeta de la ruta.' })
            setTitle('')
            setBody('')
            onChanged()
          } catch (err) {
            setMsg({ ok: false, text: (err as Error).message })
          } finally {
            setBusy(false)
          }
        }}
      >
        {operators.length > 1 && (
          <label className={label}>Empresa
            <select className={input} value={opId} onChange={(e) => setOpId(Number(e.target.value))}>
              {operators.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
        )}
        <label className={label}>Ruta
          <select className={input} value={routeId} onChange={(e) => setRouteId(e.target.value === '' ? '' : Number(e.target.value))}>
            <option value="">Todas mis rutas</option>
            {myRoutes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <label className={label}>Título<input required minLength={3} maxLength={80} className={input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej. Horario especial por día festivo" /></label>
        <label className={label}>Detalle (opcional)<textarea maxLength={500} rows={2} className={input} value={body} onChange={(e) => setBody(e.target.value)} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className={label}>Tipo
            <select className={input} value={severity} onChange={(e) => setSeverity(e.target.value as 'info' | 'warning')}>
              <option value="info">Informativo</option>
              <option value="warning">Importante</option>
            </select>
          </label>
          <label className={label}>Vigencia
            <select className={input} value={hours} onChange={(e) => setHours(Number(e.target.value))}>
              <option value={6}>6 horas</option>
              <option value={24}>1 día</option>
              <option value={72}>3 días</option>
              <option value={168}>1 semana</option>
              <option value={720}>30 días</option>
            </select>
          </label>
        </div>
        <button disabled={busy} className="rounded-xl bg-sky-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60">
          {busy ? 'Publicando…' : 'Publicar aviso'}
        </button>
      </form>
      {msg && <p className={`mt-2 text-xs ${msg.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}`} role="status">{msg.text}</p>}

      {notices.length > 0 && (
        <ul className="mt-3 flex flex-col gap-1.5">
          {notices.map((n) => (
            <li key={n.id} className="flex items-start justify-between gap-2 rounded-lg bg-slate-100 px-3 py-2 text-xs dark:bg-slate-800">
              <span className="min-w-0">
                <strong className="text-slate-800 dark:text-slate-100">{n.title}</strong>
                <span className="block text-slate-500">
                  {routeName(n.route_id)} · hasta {new Date(n.ends_at).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}
                </span>
              </span>
              <button
                className="shrink-0 font-medium text-rose-600 hover:underline"
                onClick={async () => {
                  await deleteNotice(n.id).catch(() => {})
                  onChanged()
                }}
              >
                Quitar
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
