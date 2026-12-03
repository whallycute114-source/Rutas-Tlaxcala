import { useState } from 'react'
import { TRANSPORT_TYPES } from '../data/catalog'
import { formatDistance } from '../lib/geo'
import { PLANNER, alightSign, finalWalkInfo, formatMin, type RideLeg, type TripOption } from '../lib/planner'
import { STREET_ATTRIBUTION, type StreetRoute } from '../lib/streetRoutingService'
import { lineColor } from '../lib/routeInfo'
import type { RouteRow } from '../lib/supabase'
import { VehicleIllustration } from './VehicleIllustration'
import { photoUrl } from '../lib/community'
import { VerifiedBadge } from './business/VerifiedBadge'
import { RouteFeatures } from './route/RouteFeatures'
import { VerificationBadge } from './route/VerificationBadge'

const money = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })

function priceText(o: TripOption) {
  if (o.totalPrice != null) return money(o.totalPrice)
  const known = o.legs.filter((l) => l.price != null)
  return known.length ? `${money(known.reduce((s, l) => s + (l.price ?? 0), 0))} + ?` : 'Tarifa no registrada'
}

/** Foto aprobada de la unidad o ilustración con su cromática. */
export function UnitThumb({ route, className = 'h-14 w-14' }: { route: RouteRow; className?: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-xl bg-gradient-to-b from-sky-50 to-slate-100 dark:from-slate-800 dark:to-slate-900 ${className}`}>
      {photoUrl(route.vehicle_image_url) && !failed ? (
        <img
          src={photoUrl(route.vehicle_image_url)!}
          alt=""
          className="h-full w-full object-cover"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <VehicleIllustration colors={route.livery_colors} signboard={route.signboard_text} type={route.transport_type} className="h-full w-full p-0.5" />
      )}
    </span>
  )
}

function Swatches({ colors }: { colors: string[] }) {
  return (
    <span className="inline-flex overflow-hidden rounded-full ring-1 ring-slate-300 dark:ring-slate-600" aria-label="Colores de la unidad">
      {colors.slice(0, 3).map((c) => (
        <span key={c} className="h-2.5 w-3" style={{ background: c }} />
      ))}
    </span>
  )
}

/** Tarjeta compacta de una opción de viaje (en la lista de resultados). */
export function TripOptionCard({ option, onSelect, best }: { option: TripOption; onSelect: () => void; best?: boolean }) {
  const first = option.legs[0]
  const last = option.legs[option.legs.length - 1]
  return (
    <button
      onClick={onSelect}
      className="flex w-full flex-col gap-2.5 rounded-2xl border border-slate-200 p-3 text-left transition hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
    >
      <span className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
          {option.legs.length === 1 ? 'Directo' : '1 transbordo'}
          {best && <span className="rounded-full bg-teal-100 px-1.5 py-0.5 text-[10px] text-teal-800 dark:bg-teal-950 dark:text-teal-300">MÁS RÁPIDA</span>}
          {option.verified && <VerifiedBadge small />}
        </span>
        <span className="text-right">
          <span className="block text-base font-bold text-slate-900 dark:text-white">{formatMin(option.totalMin)}</span>
          <span className="block text-sm font-semibold text-teal-700 dark:text-teal-400">{priceText(option)}</span>
        </span>
      </span>
      <span className="flex items-center gap-2">
        {option.legs.map((l, i) => (
          <span key={i} className="flex items-center gap-2">
            {i > 0 && <span className="text-slate-400" aria-hidden>›</span>}
            <UnitThumb route={l.route} className="h-12 w-12" />
          </span>
        ))}
        <span className="min-w-0 flex-1 text-xs text-slate-600 dark:text-slate-300">
          {option.legs.map((l) => (
            <span key={l.route.id} className="flex items-center gap-1.5 truncate font-semibold text-slate-800 dark:text-slate-100">
              <Swatches colors={l.route.livery_colors} />
              <span className="truncate">{l.route.name}</span>
              <RouteFeatures route={l.route} compact />
              <VerificationBadge route={l.route} small />
            </span>
          ))}
        </span>
      </span>
      <span className="text-xs text-slate-600 dark:text-slate-300">
        Aborda en <strong>{first.board.name}</strong> · baja en <strong>{last.alight.name}</strong>
      </span>
      {option.legs.some((l) => l.outOfService) && (
        <span className="text-xs text-amber-700 dark:text-amber-400">Alguna unidad no tiene salidas en este momento</span>
      )}
    </button>
  )
}

function LegStep({ leg, index }: { leg: RideLeg; index: number }) {
  const t = TRANSPORT_TYPES.find((x) => x.id === leg.route.transport_type)
  const color = lineColor(leg.route.livery_colors)
  return (
    <li className="relative pb-4 pl-8">
      <span className="absolute top-1 bottom-0 left-[11px] w-1 rounded-full" style={{ background: color }} />
      <span className="absolute top-0 left-0 grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold text-white" style={{ background: color }}>
        {index + 1}
      </span>
      <div className="flex gap-3">
        <UnitThumb route={leg.route} className="h-16 w-16" />
        <div className="min-w-0 text-sm text-slate-700 dark:text-slate-200">
          <p className="font-semibold text-slate-900 dark:text-white">
            Aborda {t?.label.toLowerCase()} “{leg.route.name}”
          </p>
          <p>
            en <strong>{leg.board.name}</strong> y baja en <strong>{leg.alight.name}</strong>
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Espera ≈ {formatMin(leg.waitMin)} · viaje ≈ {formatMin(leg.rideMin)} ·{' '}
            {leg.price != null ? <strong className="text-slate-700 dark:text-slate-200">{money(leg.price)}</strong> : 'tarifa no registrada'}
          </p>
          {leg.route.signboard_text && <p className="mt-0.5 text-xs text-slate-500">Letrero: “{leg.route.signboard_text}”</p>}
          {leg.outOfService && <p className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">Sin salidas en este momento según su horario</p>}
          {leg.route.is_sample_data && <p className="mt-0.5 text-[11px] text-amber-700 dark:text-amber-400">Datos de ejemplo</p>}
        </div>
      </div>
    </li>
  )
}

function WalkStep({ text }: { text: string }) {
  return (
    <li className="relative pb-4 pl-8 text-sm text-slate-600 dark:text-slate-300">
      <span className="absolute top-1 bottom-0 left-[12px] border-l-2 border-dashed border-slate-400" />
      <span className="absolute top-0 left-0 grid h-6 w-6 place-items-center rounded-full bg-slate-200 text-xs dark:bg-slate-700" aria-hidden>
        🚶
      </span>
      {text}
    </li>
  )
}

const walk = (m: number) => `${formatDistance(m)} (${Math.max(1, Math.round(m / PLANNER.walkSpeed))} min)`

/** Detalle de la opción elegida, paso a paso. */
export function TripDetail({
  option,
  originLabel,
  onClose,
  onRouteClick,
  realWalk,
  realWalkLoading,
  onStartAlarm,
  alarmStopName,
}: {
  option: TripOption
  originLabel: string
  onClose: () => void
  onRouteClick: (id: number) => void
  /** Caminata final por calles (OSRM); null mientras carga o si no aplica. */
  realWalk?: StreetRoute | null
  realWalkLoading?: boolean
  onStartAlarm?: (target: { name: string; lat: number; lng: number }) => void
  alarmStopName?: string | null
}) {
  const [a, b] = option.legs
  const fw = finalWalkInfo(option, realWalk)
  // El total se corrige con la caminata real cuando llega.
  const totalMin = option.totalMin - option.walkFromAlightM / PLANNER.walkSpeed + fw.minutes
  return (
    <article className="flex flex-col gap-4" aria-label="Detalle del viaje">
      <header className="flex items-start gap-3">
        <button
          onClick={onClose}
          className="-ml-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          aria-label="Volver a las opciones"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <div className="flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            {option.legs.length === 1 ? 'Viaje directo' : 'Viaje con 1 transbordo'}
          </p>
          <div className="mt-1 flex items-baseline gap-4">
            <span className="text-2xl font-bold text-slate-900 dark:text-white">{formatMin(totalMin)}</span>
            <span className="text-xl font-bold text-teal-700 dark:text-teal-400">{priceText(option)}</span>
          </div>
        </div>
      </header>

      {/* Letrero principal */}
      <p className="rounded-2xl bg-slate-900 px-4 py-3 text-sm font-semibold text-white dark:bg-teal-500 dark:text-slate-950" role="status">
        {alightSign(option, realWalk)}
      </p>

      <ol>
        <WalkStep text={`Desde ${originLabel.toLowerCase()}, camina ${walk(option.walkToBoardM)} hasta ${a.board.name}.`} />
        <LegStep leg={a} index={0} />
        {b && (
          <WalkStep
            text={
              option.transferWalkM < 15
                ? `Transbordo en ${a.alight.name}.`
                : `Transbordo: camina ${walk(option.transferWalkM)} de ${a.alight.name} a ${b.board.name}.`
            }
          />
        )}
        {b && <LegStep leg={b} index={1} />}
        <WalkStep
          text={
            option.walkFromAlightM < 30
              ? `Llegaste: tu destino está junto a ${option.legs[option.legs.length - 1].alight.name}.`
              : `Camina ${walk(fw.meters)} hasta tu destino${option.destinationOffRoute ? ' (no hay rutas que lleguen justo ahí)' : ''}. ${
                  realWalkLoading ? 'Calculando el camino por calles…' : fw.byStreets ? 'Camino por calles reales.' : 'Distancia aproximada (en línea recta).'
                }`
          }
        />
      </ol>

      {/* Alarma de bajada */}
      {onStartAlarm && (
        <section className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">⏰ Avísame antes de bajar</h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Suena y vibra a 300 m de tu parada. Usa tu ubicación cifrada en memoria y no guarda tu recorrido. Mantén la app abierta.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {option.legs.map((l, i) => (
              <button
                key={l.alight.id + '-' + i}
                onClick={() => onStartAlarm({ name: l.alight.name, lat: l.alight.lat, lng: l.alight.lng })}
                className={`rounded-xl px-3 py-2 text-sm font-semibold ${
                  alarmStopName === l.alight.name
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-900 text-white hover:bg-slate-800 dark:bg-teal-500 dark:text-slate-950'
                }`}
              >
                {alarmStopName === l.alight.name ? '✓ ' : ''}
                {option.legs.length > 1 ? `${i === 0 ? 'Transbordo' : 'Bajada'}: ${l.alight.name}` : `Avísame en ${l.alight.name}`}
              </button>
            ))}
          </div>
        </section>
      )}

      <ShareTrip option={option} totalMin={totalMin} finalWalkMin={fw.minutes} />

      <div className="flex flex-wrap gap-2">
        {option.legs.map((l) => (
          <button
            key={l.route.id}
            onClick={() => onRouteClick(l.route.id)}
            className="rounded-full border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Ver tarjeta de “{l.route.name}”
          </button>
        ))}
      </div>

      <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
        Tiempos estimados: caminata a {PLANNER.walkSpeed} m/min con {Math.round((PLANNER.walkDetour - 1) * 100)}% extra por calles, espera de la mitad
        de la frecuencia y trayecto proporcional a la duración de la ruta.{' '}
        {fw.byStreets
          ? `La caminata final sigue calles reales (${STREET_ATTRIBUTION}); la caminata inicial se dibuja en línea recta para no enviar tu ubicación.`
          : 'El camino a pie se dibuja en línea recta: sigue las calles.'}
      </p>
    </article>
  )
}

/** Mensaje para un familiar: sin coordenadas ni enlaces de rastreo. */
export function tripMessage(option: TripOption, totalMin: number, finalWalkMin: number, now = new Date()): string {
  const alightAt = new Date(now.getTime() + Math.max(0, totalMin - finalWalkMin) * 60_000)
  const hora = alightAt.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Mexico_City' })
  const [a, b] = option.legs
  const last = option.legs[option.legs.length - 1]
  return b
    ? `Tomé la ruta ${a.route.name} en ${a.board.name}, transbordo en ${a.alight.name} a la ruta ${b.route.name} y bajo en ${last.alight.name} aprox. a las ${hora}.`
    : `Tomé la ruta ${a.route.name} en ${a.board.name}, bajo en ${last.alight.name} aprox. a las ${hora}.`
}

function ShareTrip({ option, totalMin, finalWalkMin }: { option: TripOption; totalMin: number; finalWalkMin: number }) {
  const [copied, setCopied] = useState(false)
  const msg = tripMessage(option, totalMin, finalWalkMin)
  return (
    <section className="rounded-2xl border border-slate-200 p-3 dark:border-slate-700">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Avisar a un familiar</h3>
      <p className="mt-1 rounded-lg bg-slate-100 px-3 py-2 text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-200">{msg}</p>
      <div className="mt-2 flex gap-2">
        <a
          href={`https://wa.me/?text=${encodeURIComponent(msg)}`}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          className="flex-1 rounded-xl bg-[#25D366] px-3 py-2 text-center text-sm font-semibold text-[#063] hover:brightness-95"
        >
          Compartir por WhatsApp
        </a>
        <button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(msg)
              setCopied(true)
              setTimeout(() => setCopied(false), 2000)
            } catch {
              /* sin permiso de portapapeles */
            }
          }}
          className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
        >
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Solo texto: no incluye tu ubicación ni enlaces de rastreo.</p>
    </section>
  )
}
