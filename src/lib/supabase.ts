import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { TransportType } from '../data/catalog'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** null si las variables no están configuradas (la app sigue funcionando sin datos). */
export const supabase: SupabaseClient | null =
  url && anonKey
    ? createClient(url, anonKey, {
        // La sesión (solo para aportar, votar y reportar) se guarda en el navegador.
        // La ubicación del usuario NUNCA se guarda ni se envía.
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
      })
    : null

export type RouteStatus = 'active' | 'suspended' | 'delayed'

/** Fila de la vista `routes_public` (migraciones 001 y 002). */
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
  trip_duration_minutes: number | null
  livery_colors: string[]
  signboard_text: string | null
  /** Solo llega si la foto está aprobada. */
  vehicle_image_url: string | null
  is_sample_data: boolean
  path_geojson: GeoJSON.LineString | null
  operator_id: number | null
  operator_name: string | null
  operator_verified: boolean | null
  operator_slogan: string | null
  operator_priority: number
  /** Indicadores de la unidad (null = sin dato). Requieren la migración 005. */
  allows_bulky_cargo?: boolean | null
  allows_pets?: boolean | null
  accessible?: boolean | null
  /** 'unverified' = importada de la captura comunitaria; 'disputed' = varios usuarios reportaron errores. Requiere la migración 006. */
  verification_status?: 'verified' | 'unverified' | 'disputed'
  source_note?: string | null
}

/** Fila de la vista `stops_public`. */
export interface StopRow {
  id: number
  code: string
  name: string
  is_terminal: boolean
  reference: string | null
  lat: number
  lng: number
  state_id: string | null
  municipality: string | null
  /** Días de plaza del municipio (0 = domingo … 6 = sábado). Requiere la migración 005. */
  market_days?: number[] | null
}

export interface RouteStopRow {
  route_id: number
  stop_sequence: number
  stop_id: number
}

export interface FareRow {
  from_stop_id: number
  to_stop_id: number
  price_mxn: number
}

export interface FareSegmentRow extends FareRow {
  route_id: number
}

export interface Network {
  routes: RouteRow[]
  stops: StopRow[]
  routeStops: RouteStopRow[]
  fares: FareSegmentRow[]
}

const ROUTE_COLUMNS =
  'id,code,state_id,name,transport_type,status,frequency_minutes,first_departure,last_departure,' +
  'trip_duration_minutes,livery_colors,signboard_text,vehicle_image_url,is_sample_data,path_geojson,' +
  'operator_id,operator_name,operator_verified,operator_slogan,operator_priority'

/**
 * Descarga la red de un estado (rutas, paradas y orden de paradas).
 * IMPORTANTE: nunca se envían coordenadas del usuario; la búsqueda por
 * cercanía se calcula en el navegador.
 */
export async function fetchNetwork(stateId: string): Promise<Network> {
  if (!supabase) return { routes: [], stops: [], routeStops: [], fares: [] }

  const sb = supabase
  // Columnas según las migraciones ejecutadas: 2 = 005 y 006, 1 = solo 005, 0 = ninguna.
  const EXTRA = ['', ',allows_bulky_cargo,allows_pets,accessible', ',allows_bulky_cargo,allows_pets,accessible,verification_status,source_note']
  const load = (level: number) =>
    Promise.all([
      sb
        .from('routes_public')
        .select(ROUTE_COLUMNS + EXTRA[level])
        .eq('state_id', stateId)
        .order('operator_priority', { ascending: false })
        .order('name')
        .limit(1000),
      sb
        .from('stops_public')
        .select('id,code,name,is_terminal,reference,lat,lng,state_id,municipality' + (level > 0 ? ',market_days' : ''))
        .eq('state_id', stateId)
        .limit(5000),
    ])
  // Si alguna migración aún no se ejecuta, sus columnas no existen: se piden las de antes.
  let [routesRes, stopsRes] = await load(2)
  if (routesRes.error || stopsRes.error) [routesRes, stopsRes] = await load(1)
  if (routesRes.error || stopsRes.error) [routesRes, stopsRes] = await load(0)
  if (routesRes.error) throw routesRes.error
  if (stopsRes.error) throw stopsRes.error

  const routes = (routesRes.data ?? []) as unknown as RouteRow[]
  let routeStops: RouteStopRow[] = []
  let fares: FareSegmentRow[] = []
  if (routes.length) {
    const ids = routes.map((r) => r.id)
    const [rs, fs] = await Promise.all([
      supabase
        .from('route_stops')
        .select('route_id,stop_sequence,stop_id')
        .in('route_id', ids)
        .order('route_id')
        .order('stop_sequence')
        .limit(10000),
      supabase.from('fare_segments').select('route_id,from_stop_id,to_stop_id,price_mxn').in('route_id', ids).limit(20000),
    ])
    if (rs.error) throw rs.error
    if (fs.error) throw fs.error
    routeStops = rs.data ?? []
    fares = (fs.data ?? []).map((f) => ({ ...f, price_mxn: Number(f.price_mxn) }))
  }
  return { routes, stops: (stopsRes.data ?? []) as unknown as StopRow[], routeStops, fares }
}

export async function fetchFares(routeId: number): Promise<FareRow[]> {
  if (!supabase) return []
  const { data, error } = await supabase
    .from('fare_segments')
    .select('from_stop_id,to_stop_id,price_mxn')
    .eq('route_id', routeId)
  if (error) throw error
  return (data ?? []).map((f) => ({ ...f, price_mxn: Number(f.price_mxn) }))
}

/**
 * Paradas cercanas calculadas en el servidor (PostGIS).
 * ⚠️ Envía el punto a Supabase: úsala SOLO con puntos elegidos en el mapa o
 * destinos, nunca con la ubicación GPS del usuario.
 */
export async function nearestStopsRemote(
  lat: number,
  lng: number,
  radiusM: number,
): Promise<{ stopId: number; distance: number }[] | null> {
  if (!supabase || !navigator.onLine) return null // sin conexión: el planificador calcula en el navegador
  const { data, error } = await supabase.rpc('find_nearest_stops', {
    target_lat: lat,
    target_lng: lng,
    radius_meters: radiusM,
    max_results: 100,
  })
  if (error) return null
  return ((data ?? []) as { stop_id: number; distance_m: number }[]).map((r) => ({
    stopId: r.stop_id,
    distance: r.distance_m,
  }))
}
