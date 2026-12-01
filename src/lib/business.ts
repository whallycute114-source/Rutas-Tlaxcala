/**
 * Portal para empresas de transporte y anuncios de negocios locales.
 */
import { supabase } from './supabase'

export interface OperatorRequest {
  id: number
  company_name: string
  status: 'pending' | 'approved' | 'rejected'
  review_note: string | null
  created_at: string
}

export interface MyOperator {
  id: number
  name: string
  is_verified: boolean
}

export interface OfficialNotice {
  id: number
  operator_id: number
  route_id: number | null
  title: string
  body: string | null
  severity: 'info' | 'warning'
  starts_at: string
  ends_at: string
}

export interface AdBanner {
  id: number
  business_name: string
  image_url: string
  link_url: string | null
  alt_text: string
  weight: number
}

function need() {
  if (!supabase) throw new Error('La base de datos no está conectada.')
  return supabase
}

const readable = (e: { message?: string } | null) =>
  new Error(/row-level security/i.test(e?.message ?? '') ? 'No tienes permiso para esta acción.' : (e?.message ?? 'Error desconocido'))

// --- Solicitudes de verificación --------------------------------------------
export async function submitOperatorRequest(input: {
  state_id: string
  company_name: string
  contact_name: string
  phone: string
  email: string
  route_ids: number[]
  other_routes?: string
  message?: string
  consent: boolean
}) {
  const { error } = await need().from('operator_requests').insert({
    ...input,
    other_routes: input.other_routes?.trim() || null,
    message: input.message?.trim() || null,
  })
  if (error) throw readable(error)
}

export async function fetchMyRequests(): Promise<OperatorRequest[]> {
  if (!supabase) return []
  const { data } = await supabase
    .from('operator_requests')
    .select('id,company_name,status,review_note,created_at')
    .order('created_at', { ascending: false })
  return (data ?? []) as OperatorRequest[]
}

export async function fetchMyOperators(userId: string): Promise<MyOperator[]> {
  if (!supabase) return []
  const { data } = await supabase
    .from('operator_members')
    .select('operator_id, transport_operators(id,name,is_verified)')
    .eq('user_id', userId)
  return ((data ?? []) as unknown as { transport_operators: MyOperator | null }[])
    .map((m) => m.transport_operators)
    .filter((o): o is MyOperator => !!o && o.is_verified)
}

// --- Avisos oficiales ----------------------------------------------------------
export async function fetchNotices(filter: { operatorIds: number[] }): Promise<OfficialNotice[]> {
  if (!supabase || !filter.operatorIds.length) return []
  const { data } = await supabase
    .from('operator_notices')
    .select('id,operator_id,route_id,title,body,severity,starts_at,ends_at')
    .in('operator_id', filter.operatorIds)
    .gt('ends_at', new Date().toISOString())
    .order('starts_at', { ascending: false })
  return (data ?? []) as OfficialNotice[]
}

export async function createNotice(n: {
  operator_id: number
  route_id: number | null
  title: string
  body?: string
  severity: 'info' | 'warning'
  hours: number
}) {
  const ends = new Date(Date.now() + n.hours * 3600_000).toISOString()
  const { error } = await need().from('operator_notices').insert({
    operator_id: n.operator_id,
    route_id: n.route_id,
    title: n.title.trim(),
    body: n.body?.trim() || null,
    severity: n.severity,
    ends_at: ends,
  })
  if (error) throw readable(error)
}

export async function deleteNotice(id: number) {
  const { error } = await need().from('operator_notices').delete().eq('id', id)
  if (error) throw readable(error)
}

// --- Banners -----------------------------------------------------------------------
const bannerCache = new Map<string, Promise<AdBanner[]>>()

/** Banners activos del estado (y los de todo el país). Se piden una vez por sesión. */
export function fetchBanners(stateId: string): Promise<AdBanner[]> {
  if (!supabase) return Promise.resolve([])
  const hit = bannerCache.get(stateId)
  if (hit) return hit
  const p = Promise.resolve(
    supabase
      .from('ad_banners')
      .select('id,business_name,image_url,link_url,alt_text,weight')
      .or(`state_id.is.null,state_id.eq.${stateId}`)
      .limit(50),
  ).then(({ data }) => (data ?? []) as AdBanner[], () => [] as AdBanner[])
  bannerCache.set(stateId, p)
  return p
}

/** Elige un banner al azar según su peso. */
export function pickBanner(list: AdBanner[]): AdBanner | null {
  const total = list.reduce((s, b) => s + b.weight, 0)
  let r = Math.random() * total
  for (const b of list) if ((r -= b.weight) < 0) return b
  return list[0] ?? null
}
