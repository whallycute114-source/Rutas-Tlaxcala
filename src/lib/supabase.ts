import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { TransportType } from '../data/catalog'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** null si las variables no están configuradas (la app sigue funcionando sin datos). */
export const supabase: SupabaseClient | null =
  url && anonKey
    ? createClient(url, anonKey, {
        // Sin sesión de usuario: no se guarda nada en localStorage.
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null

export type RouteStatus = 'active' | 'suspended' | 'delayed'

/** Fila de la vista `routes_public` (ver supabase/migrations/001_esquema_transporte.sql). */
export interface RouteRow {
  id: number
  code: string
  state_id: string
  name: string
  transport_type: TransportType
  status: RouteStatus
  frequency_minutes: number | null
  first_departure: string | null
  last_departure: string | null
  livery_colors: string[]
  signboard_text: string | null
  vehicle_image_url: string | null
  is_sample_data: boolean
  operator_name: string | null
  operator_verified: boolean | null
  operator_priority: number
}

const COLUMNS =
  'id,code,state_id,name,transport_type,status,frequency_minutes,first_departure,last_departure,' +
  'livery_colors,signboard_text,vehicle_image_url,is_sample_data,operator_name,operator_verified,operator_priority'

/**
 * Consulta rutas por estado y tipo. IMPORTANTE: aquí nunca se envían
 * coordenadas del usuario; el filtrado por cercanía se hace en el cliente.
 */
export async function fetchRoutes(stateId: string, types: TransportType[]): Promise<RouteRow[]> {
  if (!supabase) return []
  let q = supabase.from('routes_public').select(COLUMNS).eq('state_id', stateId)
  if (types.length) q = q.in('transport_type', types)
  const { data, error } = await q
    .order('operator_priority', { ascending: false })
    .order('name')
    .limit(200)
  if (error) throw error
  return (data ?? []) as unknown as RouteRow[]
}
