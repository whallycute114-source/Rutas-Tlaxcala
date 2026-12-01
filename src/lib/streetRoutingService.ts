/**
 * streetRoutingService — trazados por calles reales con OSRM y respaldo
 * automático a línea recta.
 *
 * - `foot`: caminata desde la parada de descenso hasta el destino.
 * - `driving`: "snap-to-road" al dibujar rutas nuevas de combis.
 *
 * Servidores (configurables con variables de entorno):
 *   VITE_OSRM_DRIVING_URL  (por defecto el demo oficial router.project-osrm.org)
 *   VITE_OSRM_FOOT_URL     (por defecto routing.openstreetmap.de/routed-foot de
 *                           FOSSGIS: el demo oficial solo calcula rutas en coche)
 * Ambos son servidores públicos de demostración: máximo ~1 petición por
 * segundo y sin garantía de servicio. Por eso hay caché, fila de espera y
 * tiempo límite con respaldo a línea recta.
 *
 * Privacidad: solo se envían puntos que el usuario eligió (paradas, destino o
 * puntos tocados al dibujar). NUNCA la ubicación GPS.
 */
import { distanceM } from './geo'

export type StreetProfile = 'foot' | 'driving'
export type LngLatTuple = [number, number]

export interface StreetRoute {
  coords: LngLatTuple[]
  distanceM: number
  /** 'osrm' = por calles reales; 'fallback' = línea recta (servicio lento o sin respuesta). */
  source: 'osrm' | 'fallback'
}

const env = import.meta.env as Record<string, string | undefined>
const BASE: Record<StreetProfile, string> = {
  driving: (env.VITE_OSRM_DRIVING_URL || 'https://router.project-osrm.org/route/v1/driving').replace(/\/$/, ''),
  foot: (env.VITE_OSRM_FOOT_URL || 'https://routing.openstreetmap.de/routed-foot/route/v1/foot').replace(/\/$/, ''),
}

/** Tiempo máximo de espera antes de usar la línea recta. */
export const STREET_TIMEOUT_MS = 4000
/** Separación mínima entre peticiones (política de uso de los servidores demo). */
const MIN_GAP_MS = 1100
/** Para descartar respuestas absurdas (p. ej. un rodeo enorme por una calle cerrada). */
const MAX_DETOUR = 4

const cache = new Map<string, Promise<StreetRoute>>()
let queue: Promise<unknown> = Promise.resolve()
let lastRequestAt = 0

const r6 = (n: number) => Math.round(n * 1e6) / 1e6
const keyOf = (profile: StreetProfile, pts: LngLatTuple[]) => `${profile}:${pts.map(([x, y]) => `${r6(x)},${r6(y)}`).join(';')}`

function straight(pts: LngLatTuple[]): StreetRoute {
  let d = 0
  for (let i = 1; i < pts.length; i++) d += distanceM({ lng: pts[i - 1][0], lat: pts[i - 1][1] }, { lng: pts[i][0], lat: pts[i][1] })
  return { coords: pts, distanceM: d, source: 'fallback' }
}

/** Ejecuta las peticiones de una en una, respetando la separación mínima. */
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastRequestAt + MIN_GAP_MS - Date.now()
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    lastRequestAt = Date.now()
    return fn()
  })
  queue = run.catch(() => {})
  return run
}

async function fetchOsrm(profile: StreetProfile, pts: LngLatTuple[], timeoutMs: number): Promise<StreetRoute> {
  const fallback = straight(pts)
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const path = pts.map(([x, y]) => `${r6(x)},${r6(y)}`).join(';')
    const url = `${BASE[profile]}/${path}?overview=full&geometries=geojson&steps=false&alternatives=false`
    const res = await fetch(url, { signal: ctrl.signal, referrerPolicy: 'no-referrer', credentials: 'omit' })
    if (!res.ok) return fallback
    const data = (await res.json()) as {
      code?: string
      routes?: { distance?: number; geometry?: { type?: string; coordinates?: LngLatTuple[] } }[]
    }
    const route = data.routes?.[0]
    const coords = route?.geometry?.coordinates
    if (data.code !== 'Ok' || !route || typeof route.distance !== 'number' || !Array.isArray(coords) || coords.length < 2) return fallback
    if (fallback.distanceM > 30 && route.distance > fallback.distanceM * MAX_DETOUR) return fallback
    return { coords, distanceM: route.distance, source: 'osrm' }
  } catch {
    return fallback // tiempo agotado, sin red o respuesta inválida
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Trazado por calles entre 2 o más puntos [lng, lat].
 * Nunca falla: si OSRM no responde a tiempo devuelve la línea recta.
 */
export function routeAlongStreets(
  profile: StreetProfile,
  pts: LngLatTuple[],
  { timeoutMs = STREET_TIMEOUT_MS }: { timeoutMs?: number } = {},
): Promise<StreetRoute> {
  if (pts.length < 2) return Promise.resolve(straight(pts))
  const key = keyOf(profile, pts)
  const hit = cache.get(key)
  if (hit) return hit
  const p = enqueue(() => fetchOsrm(profile, pts, timeoutMs))
  cache.set(key, p)
  // Un respaldo no se guarda para siempre: se reintenta la próxima vez.
  p.then((r) => r.source === 'fallback' && cache.delete(key))
  return p
}

/** Caminata desde la parada de descenso hasta el destino final. */
export const walkingRoute = (from: LngLatTuple, to: LngLatTuple) => routeAlongStreets('foot', [from, to])

/** Tramo de calle entre dos puntos tocados al dibujar una ruta de combi. */
export const drivingSegment = (from: LngLatTuple, to: LngLatTuple) => routeAlongStreets('driving', [from, to])

/** Aviso de atribución obligatorio para los datos de OpenStreetMap / OSRM. */
export const STREET_ATTRIBUTION = 'Trazado por calles: OSRM con datos de © OpenStreetMap'

// ---------------------------------------------------------------------------
// Simplificación (Douglas–Peucker) para no exceder 500 puntos al enviar rutas
// ---------------------------------------------------------------------------
function perpDistance(p: LngLatTuple, a: LngLatTuple, b: LngLatTuple): number {
  const k = Math.cos((p[1] * Math.PI) / 180)
  const [px, py] = [p[0] * k, p[1]]
  const [ax, ay] = [a[0] * k, a[1]]
  const [bx, by] = [b[0] * k, b[1]]
  const dx = bx - ax
  const dy = by - ay
  const len2 = dx * dx + dy * dy
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy)) * 111_320 // grados → metros aprox.
}

function douglasPeucker(pts: LngLatTuple[], tolM: number): LngLatTuple[] {
  if (pts.length <= 2) return pts
  const keep = new Uint8Array(pts.length)
  keep[0] = keep[pts.length - 1] = 1
  const stack: [number, number][] = [[0, pts.length - 1]]
  while (stack.length) {
    const [s, e] = stack.pop()!
    let maxD = 0
    let idx = -1
    for (let i = s + 1; i < e; i++) {
      const d = perpDistance(pts[i], pts[s], pts[e])
      if (d > maxD) (maxD = d), (idx = i)
    }
    if (idx > 0 && maxD > tolM) {
      keep[idx] = 1
      stack.push([s, idx], [idx, e])
    }
  }
  return pts.filter((_, i) => keep[i])
}

/** Reduce el trazado a ≤ maxPoints con la menor tolerancia posible (empieza en 3 m). */
export function simplifyPath(pts: LngLatTuple[], maxPoints = 480): LngLatTuple[] {
  let tol = 3
  let out = douglasPeucker(pts, tol)
  while (out.length > maxPoints && tol < 500) {
    tol *= 1.6
    out = douglasPeucker(pts, tol)
  }
  return out
}
