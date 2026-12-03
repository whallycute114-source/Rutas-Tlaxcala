/**
 * Aportes de la comunidad, votos de confianza y alertas.
 * Nada de esto envía la ubicación GPS del usuario: los aportes llevan puntos
 * que el usuario toca a propósito en el mapa, y las alertas van ligadas a la ruta.
 */
import { supabase } from './supabase'

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------
export type ContributionKind = 'new_route' | 'schedule' | 'fare' | 'stop_add' | 'stop_rename' | 'photo' | 'features'
export type ContributionStatus = 'pending' | 'approved' | 'rejected'

export interface Contribution {
  id: number
  author_id: string | null
  state_id: string
  route_id: number | null
  kind: ContributionKind
  payload: Record<string, unknown>
  note: string | null
  status: ContributionStatus
  yes_count: number
  no_count: number
  created_at: string
}

export type AlertType = 'not_operating' | 'accident_blockage' | 'heavy_traffic' | 'detour'

export interface RouteAlert {
  id: number
  route_id: number
  alert_type: AlertType
  note: string | null
  confirmations: number
  created_at: string
  expires_at: string
}

export const ALERT_TYPES: { id: AlertType; label: string; icon: string }[] = [
  { id: 'not_operating', label: 'No está laborando hoy', icon: '🚫' },
  { id: 'accident_blockage', label: 'Accidente / Bloqueo', icon: '⚠️' },
  { id: 'heavy_traffic', label: 'Tráfico pesado', icon: '🚦' },
  { id: 'detour', label: 'Desvío', icon: '↪️' },
]

export const APPROVAL_VOTES = 5
export const REJECTION_VOTES = 3

export type InfoTarget = 'route' | 'schedule' | 'fare' | 'photo'
export interface VoteTally {
  yes: number
  no: number
  mine: boolean | null
}

// ---------------------------------------------------------------------------
// Errores legibles
// ---------------------------------------------------------------------------
function readable(e: unknown): Error {
  const msg = (e as { message?: string })?.message ?? String(e)
  if (/row-level security/i.test(msg)) return new Error('No tienes permiso para esta acción (¿iniciaste sesión? ¿es tu propio aporte?).')
  if (/JWT|not authenticated/i.test(msg)) return new Error('Tu sesión expiró. Vuelve a iniciar sesión.')
  return new Error(msg)
}

function need() {
  if (!supabase) throw new Error('La base de datos no está conectada.')
  return supabase
}

// ---------------------------------------------------------------------------
// Fotos
// ---------------------------------------------------------------------------
/** URL pública de una foto: acepta URL completa o ruta dentro de unit-photos. */
export function photoUrl(pathOrUrl: string | null | undefined): string | null {
  if (!pathOrUrl) return null
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl
  if (!supabase) return null
  return supabase.storage.from('unit-photos').getPublicUrl(pathOrUrl).data.publicUrl
}

/** Sube una foto ya reducida a unit-photos/<usuario>/<uuid>.jpg y devuelve la ruta. */
export async function uploadUnitPhoto(blob: Blob, userId: string): Promise<string> {
  const sb = need()
  const path = `${userId}/${crypto.randomUUID()}.jpg`
  const { error } = await sb.storage.from('unit-photos').upload(path, blob, {
    contentType: 'image/jpeg',
    cacheControl: '31536000',
    upsert: false,
  })
  if (error) throw readable(error)
  return path
}

// ---------------------------------------------------------------------------
// Aportes
// ---------------------------------------------------------------------------
export async function submitContribution(input: {
  state_id: string
  route_id: number | null
  kind: ContributionKind
  payload: Record<string, unknown>
  note?: string
}): Promise<Contribution> {
  const sb = need()
  const { data, error } = await sb
    .from('route_contributions')
    .insert({ ...input, note: input.note?.trim() || null })
    .select()
    .single()
  if (error) throw readable(error)
  return data as Contribution
}

export async function fetchContributions(filter: { routeId?: number; stateId?: string; kind?: ContributionKind }): Promise<Contribution[]> {
  if (!supabase) return []
  let q = supabase
    .from('route_contributions')
    .select('id,author_id,state_id,route_id,kind,payload,note,status,yes_count,no_count,created_at')
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(50)
  if (filter.routeId != null) q = q.eq('route_id', filter.routeId)
  if (filter.stateId) q = q.eq('state_id', filter.stateId)
  if (filter.kind) q = q.eq('kind', filter.kind)
  const { data, error } = await q
  if (error) throw readable(error)
  return (data ?? []) as Contribution[]
}

export async function fetchMyContributionVotes(ids: number[], userId: string): Promise<Map<number, boolean>> {
  if (!supabase || !ids.length) return new Map()
  const { data } = await supabase
    .from('contribution_votes')
    .select('contribution_id,is_correct')
    .in('contribution_id', ids)
    .eq('user_id', userId)
  return new Map((data ?? []).map((v) => [v.contribution_id as number, v.is_correct as boolean]))
}

export async function voteContribution(id: number, userId: string, isCorrect: boolean) {
  const sb = need()
  const { error } = await sb
    .from('contribution_votes')
    .upsert({ contribution_id: id, user_id: userId, is_correct: isCorrect }, { onConflict: 'contribution_id,user_id' })
  if (error) throw readable(error)
}

// ---------------------------------------------------------------------------
// Votos sobre la información oficial
// ---------------------------------------------------------------------------
export const infoKey = (type: InfoTarget, key: string) => `${type}|${key}`

export async function fetchInfoVotes(targets: { type: InfoTarget; key: string }[], userId: string | null): Promise<Map<string, VoteTally>> {
  const out = new Map<string, VoteTally>()
  if (!supabase || !targets.length) return out
  const keys = [...new Set(targets.map((t) => t.key))]
  const types = [...new Set(targets.map((t) => t.type))]
  const [counts, mine] = await Promise.all([
    supabase.from('info_vote_counts').select('target_type,target_key,yes_count,no_count').in('target_type', types).in('target_key', keys),
    userId
      ? supabase.from('info_votes').select('target_type,target_key,is_correct').eq('user_id', userId).in('target_type', types).in('target_key', keys)
      : Promise.resolve({ data: [] as { target_type: string; target_key: string; is_correct: boolean }[] }),
  ])
  for (const t of targets) out.set(infoKey(t.type, t.key), { yes: 0, no: 0, mine: null })
  for (const c of counts.data ?? []) {
    const k = infoKey(c.target_type as InfoTarget, c.target_key as string)
    const prev = out.get(k)
    if (prev) out.set(k, { ...prev, yes: Number(c.yes_count), no: Number(c.no_count) })
  }
  for (const m of mine.data ?? []) {
    const k = infoKey(m.target_type as InfoTarget, m.target_key as string)
    const prev = out.get(k)
    if (prev) out.set(k, { ...prev, mine: m.is_correct as boolean })
  }
  return out
}

export async function voteInfo(type: InfoTarget, key: string, userId: string, isCorrect: boolean) {
  const sb = need()
  const { error } = await sb
    .from('info_votes')
    .upsert({ target_type: type, target_key: key, user_id: userId, is_correct: isCorrect }, { onConflict: 'target_type,target_key,user_id' })
  if (error) throw readable(error)
}

// ---------------------------------------------------------------------------
// Alertas
// ---------------------------------------------------------------------------
export async function fetchActiveAlerts(routeIds: number[]): Promise<RouteAlert[]> {
  if (!supabase || !routeIds.length) return []
  const { data, error } = await supabase
    .from('route_alerts')
    .select('id,route_id,alert_type,note,confirmations,created_at,expires_at')
    .in('route_id', routeIds)
    .gt('expires_at', new Date().toISOString())
  if (error) throw readable(error)
  return (data ?? []) as RouteAlert[]
}

/** Reporta un percance; si ya hay uno igual activo, lo confirma. */
export async function reportAlert(routeId: number, type: AlertType, note?: string): Promise<'created' | 'confirmed'> {
  const sb = need()
  const { error } = await sb.from('route_alerts').insert({ route_id: routeId, alert_type: type, note: note?.trim() || null })
  if (!error) return 'created'
  const m = /ALERT_EXISTS:(\d+)/.exec(error.message)
  if (m) {
    await confirmAlert(Number(m[1]))
    return 'confirmed'
  }
  throw readable(error)
}

export async function confirmAlert(alertId: number): Promise<number> {
  const sb = need()
  const { data, error } = await sb.rpc('confirm_route_alert', { p_alert_id: alertId })
  if (error) throw readable(error)
  return data as number
}

// ---------------------------------------------------------------------------
// Reputación
// ---------------------------------------------------------------------------
export async function fetchMyReputation(userId: string): Promise<{ trust_score: number; approved_count: number } | null> {
  if (!supabase) return null
  const { data } = await supabase.from('user_reputation').select('trust_score,approved_count').eq('user_id', userId).maybeSingle()
  return data ?? null
}

// ---------------------------------------------------------------------------
// Ocupación ("Va llena / Hay lugar / Acaba de salir de base")
// ---------------------------------------------------------------------------
export type OccupancyStatus = 'full' | 'space' | 'departed'

export interface OccupancyReport {
  id: number
  route_id: number
  stop_id: number | null
  status: OccupancyStatus
  created_at: string
}

export const OCCUPANCY: { id: OccupancyStatus; label: string; short: string; icon: string; tone: string }[] = [
  { id: 'full', label: 'Pasó llena', short: 'llena', icon: '🔴', tone: 'text-rose-700 dark:text-rose-300' },
  { id: 'space', label: 'Pasó con lugar', short: 'con lugar', icon: '🟢', tone: 'text-emerald-700 dark:text-emerald-300' },
  { id: 'departed', label: 'Acaba de salir de base', short: 'salió de base', icon: '🚏', tone: 'text-sky-700 dark:text-sky-300' },
]

/** Los reportes valen 30 minutos. */
export const OCCUPANCY_TTL_MIN = 30

export async function fetchOccupancy(routeIds: number[]): Promise<OccupancyReport[]> {
  if (!supabase || !routeIds.length) return []
  const since = new Date(Date.now() - OCCUPANCY_TTL_MIN * 60_000).toISOString()
  const { data, error } = await supabase
    .from('route_occupancy_reports')
    .select('id,route_id,stop_id,status,created_at')
    .in('route_id', routeIds)
    .gt('created_at', since)
    .order('created_at', { ascending: false })
    .limit(500)
  if (error) return [] // p. ej. migración 005 sin ejecutar
  return (data ?? []) as OccupancyReport[]
}

export async function reportOccupancy(routeId: number, status: OccupancyStatus, stopId: number | null) {
  const sb = need()
  const { error } = await sb.from('route_occupancy_reports').insert({ route_id: routeId, status, stop_id: stopId })
  if (error) throw readable(error)
}
