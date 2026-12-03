import { useCallback, useEffect, useState } from 'react'
import { TRANSPORT_TYPES } from '../../data/catalog'
import { useAuthContext } from '../../hooks/useAuth'
import {
  APPROVAL_VOTES,
  fetchContributions,
  fetchMyContributionVotes,
  photoUrl,
  voteContribution,
  type Contribution,
  type ContributionKind,
} from '../../lib/community'
import type { StopRow } from '../../lib/supabase'
import { VoteBar } from './VoteBar'

const money = (n: unknown) => Number(n).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })

export function summarize(c: Contribution, stopName: (id: unknown) => string): string {
  const p = c.payload as Record<string, unknown>
  switch (c.kind) {
    case 'schedule':
      return (
        'Horario: ' +
        [
          p.first_departure && `primera salida ${p.first_departure}`,
          p.last_departure && `última ${p.last_departure}`,
          p.frequency_minutes && `cada ${p.frequency_minutes} min`,
          p.trip_duration_minutes && `recorrido ${p.trip_duration_minutes} min`,
        ]
          .filter(Boolean)
          .join(' · ')
      )
    case 'fare':
      return `Tarifa: ${stopName(p.from_stop_id)} → ${stopName(p.to_stop_id)} ${money(p.price_mxn)}${p.both_directions === false ? '' : ' (y de regreso)'}`
    case 'stop_add':
      return `Nueva ${p.is_terminal ? 'base/paradero' : 'parada'}: “${p.name}”${p.after_stop_id ? ` después de ${stopName(p.after_stop_id)}` : ' al inicio'}`
    case 'stop_rename':
      return `Renombrar “${stopName(p.stop_id)}” a “${p.name}”`
    case 'photo':
      return 'Foto de la unidad'
    case 'features': {
      const v = (x: unknown) => (x === true ? 'sí' : x === false ? 'no' : 'sin dato')
      return (
        'Características: ' +
        [
          'allows_bulky_cargo' in p && `bultos/mandado ${v(p.allows_bulky_cargo)}`,
          'allows_pets' in p && `mascotas ${v(p.allows_pets)}`,
          'accessible' in p && `silla de ruedas/carriola ${v(p.accessible)}`,
        ]
          .filter(Boolean)
          .join(' · ')
      )
    }
    case 'new_route': {
      const t = TRANSPORT_TYPES.find((x) => x.id === p.transport_type)
      const n = Array.isArray(p.path) ? p.path.length : 0
      return `Ruta nueva: “${p.name}” (${t?.label ?? p.transport_type}) · ${p.origin_name} → ${p.destination_name} · ${n} puntos`
    }
  }
}

interface Props {
  routeId?: number
  stateId?: string
  kind?: ContributionKind
  stopById: Map<number, StopRow>
  reloadKey?: number
  title?: string
  onPreview?: (c: Contribution) => void
}

/** Propuestas pendientes con su votación. */
export function ContributionList({ routeId, stateId, kind, stopById, reloadKey, title = 'Propuestas pendientes de verificación', onPreview }: Props) {
  const { user } = useAuthContext()
  const [items, setItems] = useState<Contribution[] | null>(null)
  const [mine, setMine] = useState<Map<number, boolean>>(new Map())

  const load = useCallback(async () => {
    try {
      const list = await fetchContributions({ routeId, stateId, kind })
      setItems(list)
      setMine(user ? await fetchMyContributionVotes(list.map((c) => c.id), user.id) : new Map())
    } catch {
      setItems([])
    }
  }, [routeId, stateId, kind, user])

  useEffect(() => {
    load()
  }, [load, reloadKey])

  const stopName = (id: unknown) => stopById.get(Number(id))?.name ?? `parada ${id}`

  if (!items || items.length === 0) return null
  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">{title}</h3>
      <ul className="flex flex-col gap-2">
        {items.map((c) => {
          const own = !!user && c.author_id === user.id
          const img = c.kind === 'photo' ? photoUrl(String((c.payload as { storage_path?: string }).storage_path ?? '')) : null
          return (
            <li key={c.id} className="rounded-xl border border-dashed border-amber-300 bg-amber-50/50 p-3 dark:border-amber-800 dark:bg-amber-950/20">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                Pendiente · {c.yes_count}/{APPROVAL_VOTES} confirmaciones
              </p>
              <p className="mt-0.5 text-sm text-slate-800 dark:text-slate-100">{summarize(c, stopName)}</p>
              {c.note && <p className="mt-0.5 text-xs italic text-slate-500">“{c.note}”</p>}
              {img && <img src={img} alt="Foto propuesta de la unidad" className="mt-2 max-h-48 w-full rounded-lg object-cover" loading="lazy" />}
              {onPreview && (
                <button className="mt-1 text-xs font-medium text-teal-700 hover:underline dark:text-teal-400" onClick={() => onPreview(c)}>
                  Ver en el mapa
                </button>
              )}
              <div className="mt-2">
                <VoteBar
                  tally={{ yes: c.yes_count, no: c.no_count, mine: mine.get(c.id) ?? null }}
                  blocked={own ? 'Es tu aporte: otros usuarios deben confirmarlo.' : undefined}
                  onVote={async (v) => {
                    await voteContribution(c.id, user!.id, v)
                    await load()
                  }}
                />
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
