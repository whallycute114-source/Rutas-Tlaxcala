import { useEffect, useMemo, useState } from 'react'
import { TRANSPORT_TYPES } from '../data/catalog'
import { fetchFares, type FareRow, type RouteRow, type StopRow } from '../lib/supabase'
import { SERVICE_LABEL, STATUS_LABEL, hhmm, lastArrival, lineColor, serviceNow } from '../lib/routeInfo'
import { VehicleIllustration } from './VehicleIllustration'
import { photoUrl, type RouteAlert } from '../lib/community'
import type { LngLat } from '../types'
import { VoteBar, useInfoVotes } from './community/VoteBar'
import { RouteContribute } from './community/RouteContribute'
import { ContributionList } from './community/ContributionList'
import { AlertsSection } from './community/AlertsSection'
import { VerifiedBadge } from './business/VerifiedBadge'
import { OfficialNotices } from './business/OfficialNotices'
import { AdSlot } from './business/AdSlot'
import { MarketDayNotice, RouteFeatures, marketTodayAlong } from './route/RouteFeatures'
import { OccupancySection } from './route/OccupancySection'
import { VerificationBadge } from './route/VerificationBadge'
import type { OccupancyReport } from '../lib/community'
import { fetchNotices, type OfficialNotice } from '../lib/business'

interface Props {
  route: RouteRow
  stops: StopRow[]
  onClose: () => void
  onStopClick: (stopId: number) => void
  /** Paradas sugeridas para la calculadora (desde la búsqueda). */
  initialFromId?: number
  initialToId?: number
  alerts: RouteAlert[]
  onAlertsChanged?: () => void
  occupancy: OccupancyReport[]
  onOccupancyReported: () => void
  stopById: Map<number, StopRow>
  onRequestStopPoint: () => void
  stopPoint: LngLat | null
}

const statusTone: Record<RouteRow['status'], string> = {
  active: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  delayed: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  suspended: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300',
}

const select =
  'w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-base text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 md:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'

export function RouteCard({ route, stops, onClose, onStopClick, initialFromId, initialToId, alerts, onAlertsChanged, occupancy, onOccupancyReported, stopById, onRequestStopPoint, stopPoint }: Props) {
  const type = TRANSPORT_TYPES.find((t) => t.id === route.transport_type)
  const [photoFailed, setPhotoFailed] = useState(false)
  const [fares, setFares] = useState<FareRow[] | null>(null)
  const [faresError, setFaresError] = useState(false)
  const [fromId, setFromId] = useState<number | ''>(initialFromId ?? stops[0]?.id ?? '')
  const [toId, setToId] = useState<number | ''>(initialToId ?? stops[stops.length - 1]?.id ?? '')

  useEffect(() => {
    setPhotoFailed(false)
    setFares(null)
    setFaresError(false)
    setFromId(initialFromId ?? stops[0]?.id ?? '')
    setToId(initialToId ?? stops[stops.length - 1]?.id ?? '')
    let cancelled = false
    fetchFares(route.id)
      .then((f) => !cancelled && setFares(f))
      .catch(() => !cancelled && setFaresError(true))
    return () => {
      cancelled = true
    }
  }, [route.id, stops, initialFromId, initialToId])

  const price = useMemo(() => {
    if (!fares || fromId === '' || toId === '' || fromId === toId) return null
    return fares.find((f) => f.from_stop_id === fromId && f.to_stop_id === toId)?.price_mxn ?? undefined
  }, [fares, fromId, toId])

  const now = serviceNow(route)
  const arrival = lastArrival(route)
  const color = lineColor(route.livery_colors)
  const photoSrc = photoUrl(route.vehicle_image_url)
  const showPhoto = !!photoSrc && !photoFailed
  const fareKey = `${route.id}:${fromId}:${toId}`
  const votes = useInfoVotes([
    { type: 'route', key: String(route.id) },
    { type: 'schedule', key: String(route.id) },
    { type: 'photo', key: String(route.id) },
    { type: 'fare', key: fareKey },
  ])
  // Abre un formulario de corrección tras "Reportar error".
  const [openForm, setOpenForm] = useState<{ form: 'schedule' | 'fare' | 'photo' | null; n: number }>({ form: null, n: 0 })
  const correct = (form: 'schedule' | 'fare' | 'photo') => setOpenForm((o) => ({ form, n: o.n + 1 }))
  const [reload, setReload] = useState(0)

  // Avisos oficiales de la empresa (para esta ruta o para todas sus rutas).
  const [notices, setNotices] = useState<OfficialNotice[]>([])
  useEffect(() => {
    setNotices([])
    if (!route.operator_verified || route.operator_id == null) return
    let cancelled = false
    fetchNotices({ operatorIds: [route.operator_id] }).then(
      (list) => !cancelled && setNotices(list.filter((n) => n.route_id == null || n.route_id === route.id)),
    )
    return () => {
      cancelled = true
    }
  }, [route.id, route.operator_id, route.operator_verified])

  return (
    <article className="flex flex-col gap-4" aria-label={`Ruta ${route.name}`}>
      <header className="flex items-start gap-3">
        <button
          onClick={onClose}
          className="-ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Volver"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: color }} />
            {type?.icon} {type?.label}
          </p>
          <h2 className="text-lg font-bold leading-snug text-slate-900 dark:text-white">{route.name}</h2>
          {route.operator_name && (
            <p className="mt-0.5 flex flex-wrap items-center gap-1 text-sm text-slate-600 dark:text-slate-300">
              {route.operator_name}
              {route.operator_verified && <VerifiedBadge />}
            </p>
          )}
          {route.operator_slogan && <p className="text-xs italic text-slate-500 dark:text-slate-400">“{route.operator_slogan}”</p>}
        </div>
      </header>

      <OfficialNotices notices={notices} />

      {route.is_sample_data && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
          Datos de ejemplo sin verificar: horarios, tarifas y colores pueden no ser reales.
        </p>
      )}

      {route.verification_status && route.verification_status !== 'verified' && (
        <div className="flex flex-col gap-1 rounded-xl bg-amber-50 px-3 py-2 dark:bg-amber-950/40">
          <VerificationBadge route={route} />
          <p className="text-xs text-amber-900 dark:text-amber-200">
            {route.verification_status === 'unverified'
              ? 'Esta ruta viene de la captura comunitaria. Si la conoces, confírmala abajo: con 5 confirmaciones queda verificada.'
              : 'Varios usuarios reportaron errores: no se usa en el planificador hasta que se corrija o la confirmen más personas.'}
          </p>
          {route.source_note && <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">{route.source_note}</p>}
        </div>
      )}

      <VoteBar label="¿Esta ruta existe y pasa por aquí?" tally={votes.get('route', String(route.id))} onVote={(v) => votes.vote('route', String(route.id), v)} />

      {/* Unidad */}
      <figure className="overflow-hidden rounded-2xl bg-gradient-to-b from-sky-50 to-slate-100 dark:from-slate-800 dark:to-slate-900">
        {showPhoto ? (
          <img
            src={photoSrc!}
            alt={`Foto de la unidad de la ruta ${route.name}`}
            className="aspect-[4/3] w-full object-cover"
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setPhotoFailed(true)}
          />
        ) : (
          <VehicleIllustration
            colors={route.livery_colors}
            signboard={route.signboard_text}
            type={route.transport_type}
            className="mx-auto h-44 w-auto py-3"
          />
        )}
        <figcaption className="px-3 pb-2 text-center text-[11px] text-slate-500 dark:text-slate-400">
          {showPhoto ? 'Foto de la unidad' : 'Ilustración con la cromática de la unidad (aún sin foto aprobada)'}
        </figcaption>
      </figure>
      {showPhoto ? (
        <VoteBar label="¿Es la foto correcta?" tally={votes.get('photo', String(route.id))} onVote={(v) => votes.vote('photo', String(route.id), v)} onReportError={() => correct('photo')} />
      ) : (
        <button onClick={() => correct('photo')} className="-mt-2 self-start text-xs font-medium text-teal-700 hover:underline dark:text-teal-400">
          📷 Subir foto real de esta unidad
        </button>
      )}

      {/* Estado */}
      <div className="flex flex-wrap gap-2">
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusTone[route.status]}`}>{STATUS_LABEL[route.status]}</span>
        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          {SERVICE_LABEL[now]}
        </span>
      </div>

      <RouteFeatures route={route} />
      <MarketDayNotice towns={marketTodayAlong(stops)} />

      {/* Percances en tiempo real */}
      <AlertsSection routeId={route.id} alerts={alerts} onChanged={onAlertsChanged} />

      <OccupancySection routeId={route.id} stops={stops} reports={occupancy} onReported={onOccupancyReported} />

      {/* Horarios */}
      <dl className="grid grid-cols-3 gap-2 text-center">
        {[
          ['Primera salida', hhmm(route.first_departure)],
          ['Última salida', hhmm(route.last_departure)],
          ['Pasa cada', route.frequency_minutes ? `${route.frequency_minutes} min` : '—'],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl bg-slate-100 px-2 py-2.5 dark:bg-slate-800">
            <dt className="text-[11px] text-slate-500 dark:text-slate-400">{k}</dt>
            <dd className="text-base font-bold text-slate-900 dark:text-white">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="-mt-2 text-xs text-slate-500 dark:text-slate-400">
        {route.trip_duration_minutes
          ? `Recorrido completo ≈ ${route.trip_duration_minutes} min${arrival ? ` · la última corrida llega ≈ ${arrival}` : ''}.`
          : 'Duración del recorrido no registrada.'}{' '}
        Horario de referencia; puede variar.
      </p>
      <VoteBar label="¿Horario correcto?" tally={votes.get('schedule', String(route.id))} onVote={(v) => votes.vote('schedule', String(route.id), v)} onReportError={() => correct('schedule')} />

      {/* Calculadora de pasaje */}
      <section className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700">
        <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">¿Cuánto me cuesta?</h3>
        {stops.length < 2 ? (
          <p className="text-sm text-slate-500">Esta ruta aún no tiene paradas registradas.</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-slate-500 dark:text-slate-400">
                Subo en
                <select className={`${select} mt-1`} value={fromId} onChange={(e) => setFromId(Number(e.target.value))}>
                  {stops.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs text-slate-500 dark:text-slate-400">
                Bajo en
                <select className={`${select} mt-1`} value={toId} onChange={(e) => setToId(Number(e.target.value))}>
                  {stops.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mt-3 flex items-baseline justify-between rounded-xl bg-teal-50 px-3 py-2.5 dark:bg-teal-950/50" aria-live="polite">
              <span className="text-sm text-teal-900 dark:text-teal-200">Pasaje</span>
              <span className="text-xl font-bold text-teal-900 dark:text-teal-100">
                {faresError
                  ? 'No disponible'
                  : fares === null
                    ? '…'
                    : fromId === toId
                      ? 'Elige paradas distintas'
                      : price != null
                        ? price.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })
                        : 'Tarifa no registrada'}
              </span>
            </div>
            {price != null && fromId !== toId && (
              <div className="mt-2">
                <VoteBar label="¿Tarifa correcta?" tally={votes.get('fare', fareKey)} onVote={(v) => votes.vote('fare', fareKey, v)} onReportError={() => correct('fare')} />
              </div>
            )}
          </>
        )}
      </section>

      {/* Paradas */}
      <section>
        <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">Paradas ({stops.length})</h3>
        <ol className="relative ml-2 border-l-2 pl-4" style={{ borderColor: color }}>
          {stops.map((s) => (
            <li key={s.id} className="relative py-1.5">
              <span
                className={`absolute top-1/2 -left-[23px] -translate-y-1/2 border-2 border-white dark:border-slate-900 ${
                  s.is_terminal ? 'h-3.5 w-3.5 rounded-[4px] bg-slate-900 dark:bg-teal-400' : 'h-3 w-3 rounded-full bg-white ring-2 ring-slate-900 dark:ring-slate-200'
                }`}
              />
              <button className="text-left text-sm text-slate-800 hover:underline dark:text-slate-200" onClick={() => onStopClick(s.id)}>
                {s.name}
                {s.is_terminal && <span className="ml-1.5 text-[11px] font-semibold text-slate-500">PARADERO</span>}
              </button>
            </li>
          ))}
        </ol>
      </section>

      <ContributionList routeId={route.id} stopById={stopById} reloadKey={reload} />
      <RouteContribute
        key={route.id}
        route={route}
        stops={stops}
        openForm={openForm}
        onRequestStopPoint={onRequestStopPoint}
        stopPoint={stopPoint}
        onSubmitted={() => setReload((n) => n + 1)}
      />
      {/* Publicidad: solo aquí, al final del panel de la ruta. */}
      <AdSlot stateId={route.state_id} placement={String(route.id)} />
    </article>
  )
}
