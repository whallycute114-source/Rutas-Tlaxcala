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

export interface RouteRow {
  id: string
  state_id: string
  transport_type: TransportType
  name: string
  color: string | null
}

/**
 * Consulta rutas por estado y tipo. IMPORTANTE: aquí nunca se envían
 * coordenadas del usuario; el filtrado por cercanía se hace en el cliente.
 */
export async function fetchRoutes(stateId: string, types: TransportType[]): Promise<RouteRow[]> {
  if (!supabase) return []
  let q = supabase.from('routes').select('id,state_id,transport_type,name,color').eq('state_id', stateId)
  if (types.length) q = q.in('transport_type', types)
  const { data, error } = await q.order('name').limit(200)
  if (error) throw error
  return data ?? []
}
