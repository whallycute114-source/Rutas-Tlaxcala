/**
 * RoutePlanner — motor de planificación de viajes.
 *
 * Busca opciones directas y con 1 transbordo entre un origen y un destino,
 * con precio por tramo (fare_segments) y tiempo total estimado.
 *
 * Privacidad: el planificador recibe las paradas candidatas ya calculadas.
 * Para la ubicación GPS se calculan en el navegador; nunca se envían a la red.
 */
import type { TransitIndex } from '../hooks/useTransitNetwork'
import type { LngLat } from '../types'
import { distanceM } from './geo'
import { serviceNow } from './routeInfo'
import type { RouteRow, StopRow } from './supabase'

// ---------------------------------------------------------------------------
// Supuestos de las estimaciones (documentados para el usuario)
// ---------------------------------------------------------------------------
export const PLANNER = {
  /** Radio para buscar paradas de abordaje y de descenso (m). */
  searchRadiusM: 2000,
  /** Distancia máxima para caminar entre paradas en un transbordo (m). */
  transferRadiusM: 300,
  /** Velocidad al caminar (m/min ≈ 4.5 km/h). */
  walkSpeed: 75,
  /** Factor de rodeo: la distancia por calles es mayor que en línea recta. */
  walkDetour: 1.25,
  /** Velocidad de la unidad si la ruta no tiene duración registrada (m/min ≈ 20 km/h). */
  fallbackRideSpeed: 333,
  /** Espera si la ruta no tiene frecuencia registrada (min). */
  defaultWaitMin: 10,
  /**
   * Las opciones de líneas oficiales verificadas suben al principio solo si no
   * tardan más de estos minutos extra que la más rápida (para no recomendar un
   * viaje claramente peor).
   */
  verifiedToleranceMin: 10,
  /** Máximo de opciones a mostrar. */
  maxOptions: 8,
  /** Distancia a partir de la cual se considera que el destino no está sobre la ruta (m). */
  onRouteM: 60,
}

export interface Candidate {
  stopId: number
  /** Distancia en línea recta (m). */
  distance: number
}

export interface RideLeg {
  route: RouteRow
  board: StopRow
  alight: StopRow
  waitMin: number
  rideMin: number
  /** null = tarifa no registrada para ese tramo. */
  price: number | null
  /** Trazado del tramo recorrido en la unidad [lng, lat]. */
  coords: [number, number][]
  outOfService: boolean
}

export interface TripOption {
  id: string
  legs: RideLeg[]
  /** Distancias estimadas caminando (m, ya con factor de rodeo). */
  walkToBoardM: number
  transferWalkM: number
  walkFromAlightM: number
  walkMin: number
  totalMin: number
  /** Suma de pasajes; null si algún tramo no tiene tarifa registrada. */
  totalPrice: number | null
  destinationOffRoute: boolean
  /** Todas las unidades del viaje son de líneas oficiales verificadas. */
  verified: boolean
}

// ---------------------------------------------------------------------------
// Geometría a lo largo de la ruta
// ---------------------------------------------------------------------------
interface RouteGeom {
  coords: [number, number][]
  cum: number[] // distancia acumulada (m) en cada vértice
  length: number
  stopM: Map<number, number> // posición (m) de cada parada sobre la línea
}

const geomCache = new WeakMap<TransitIndex, Map<number, RouteGeom>>()

function project(coords: [number, number][], cum: number[], p: LngLat): number {
  // Proyección equirectangular local (suficiente a escala de ciudad).
  const k = Math.cos((p.lat * Math.PI) / 180)
  let best = { d: Infinity, m: 0 }
  for (let i = 0; i < coords.length - 1; i++) {
    const [ax, ay] = coords[i]
    const [bx, by] = coords[i + 1]
    const dx = (bx - ax) * k
    const dy = by - ay
    const len2 = dx * dx + dy * dy
    const t = len2 ? Math.max(0, Math.min(1, ((p.lng - ax) * k * dx + (p.lat - ay) * dy) / len2)) : 0
    const qx = ax + (bx - ax) * t
    const qy = ay + (by - ay) * t
    const d = distanceM(p, { lng: qx, lat: qy })
    if (d < best.d) best = { d, m: cum[i] + (cum[i + 1] - cum[i]) * t }
  }
  return best.m
}

function geomFor(net: TransitIndex, route: RouteRow): RouteGeom {
  let cache = geomCache.get(net)
  if (!cache) geomCache.set(net, (cache = new Map()))
  const hit = cache.get(route.id)
  if (hit) return hit
  const stops = net.stopsOfRoute.get(route.id) ?? []
  const coords: [number, number][] =
    route.path_geojson?.coordinates?.length && route.path_geojson.coordinates.length >= 2
      ? (route.path_geojson.coordinates as [number, number][])
      : stops.map((s) => [s.lng, s.lat])
  const cum = [0]
  for (let i = 1; i < coords.length; i++)
    cum.push(cum[i - 1] + distanceM({ lng: coords[i - 1][0], lat: coords[i - 1][1] }, { lng: coords[i][0], lat: coords[i][1] }))
  const g: RouteGeom = { coords, cum, length: cum[cum.length - 1] ?? 0, stopM: new Map() }
  for (const s of stops) g.stopM.set(s.id, coords.length >= 2 ? project(coords, cum, s) : 0)
  cache.set(route.id, g)
  return g
}

function pointAt(g: RouteGeom, m: number): [number, number] {
  for (let i = 0; i < g.coords.length - 1; i++) {
    if (m <= g.cum[i + 1] || i === g.coords.length - 2) {
      const seg = g.cum[i + 1] - g.cum[i]
      const t = seg ? Math.max(0, Math.min(1, (m - g.cum[i]) / seg)) : 0
      const [ax, ay] = g.coords[i]
      const [bx, by] = g.coords[i + 1]
      return [ax + (bx - ax) * t, ay + (by - ay) * t]
    }
  }
  return g.coords[0]
}

/** Trazado de la ruta entre dos posiciones (en el sentido del viaje). */
function slice(g: RouteGeom, m1: number, m2: number): [number, number][] {
  const [lo, hi] = m1 <= m2 ? [m1, m2] : [m2, m1]
  const out: [number, number][] = [pointAt(g, lo)]
  for (let i = 0; i < g.coords.length; i++) if (g.cum[i] > lo && g.cum[i] < hi) out.push(g.coords[i])
  out.push(pointAt(g, hi))
  return m1 <= m2 ? out : out.reverse()
}

// ---------------------------------------------------------------------------
// Tramos y tiempos
// ---------------------------------------------------------------------------
const walkM = (straight: number) => straight * PLANNER.walkDetour
const walkMin = (m: number) => m / PLANNER.walkSpeed

function fareKey(routeId: number, from: number, to: number) {
  return `${routeId}:${from}:${to}`
}

function makeLeg(net: TransitIndex, route: RouteRow, board: StopRow, alight: StopRow, fares: Map<string, number>): RideLeg {
  const g = geomFor(net, route)
  const m1 = g.stopM.get(board.id) ?? 0
  const m2 = g.stopM.get(alight.id) ?? 0
  const dist = Math.abs(m2 - m1)
  const rideMin =
    route.trip_duration_minutes && g.length > 0
      ? (route.trip_duration_minutes * dist) / g.length
      : dist / PLANNER.fallbackRideSpeed
  return {
    route,
    board,
    alight,
    waitMin: route.frequency_minutes ? route.frequency_minutes / 2 : PLANNER.defaultWaitMin,
    rideMin,
    price: fares.get(fareKey(route.id, board.id, alight.id)) ?? null,
    coords: slice(g, m1, m2),
    outOfService: serviceNow(route) !== 'running',
  }
}

// ---------------------------------------------------------------------------
// Planificador
// ---------------------------------------------------------------------------
export interface PlanInput {
  net: TransitIndex
  fares: Map<string, number>
  originCandidates: Candidate[]
  destinationCandidates: Candidate[]
  types: string[]
}

export function planTrips({ net, fares, originCandidates, destinationCandidates, types }: PlanInput): TripOption[] {
  // Las rutas suspendidas o "en duda" (varios reportes de error) no se recomiendan.
  const usable = (r: RouteRow) =>
    r.status !== 'suspended' && r.verification_status !== 'disputed' && (!types.length || types.includes(r.transport_type))
  const oDist = new Map(originCandidates.map((c) => [c.stopId, c.distance]))
  const dDist = new Map(destinationCandidates.map((c) => [c.stopId, c.distance]))
  const nearestDest = Math.min(...destinationCandidates.map((c) => c.distance), Infinity)
  const destinationOffRoute = nearestDest > PLANNER.onRouteM

  const options: TripOption[] = []

  const finish = (legs: RideLeg[], oStraight: number, tStraight: number, dStraight: number): TripOption => {
    const wo = walkM(oStraight)
    const wt = walkM(tStraight)
    const wd = walkM(dStraight)
    const wMin = walkMin(wo + wt + wd)
    const total = wMin + legs.reduce((s, l) => s + l.waitMin + l.rideMin, 0)
    const prices = legs.map((l) => l.price)
    return {
      id: legs.map((l) => `${l.route.id}:${l.board.id}-${l.alight.id}`).join('|'),
      legs,
      walkToBoardM: wo,
      transferWalkM: wt,
      walkFromAlightM: wd,
      walkMin: wMin,
      totalMin: Math.round(total),
      totalPrice: prices.every((p) => p != null) ? prices.reduce((s, p) => s + (p as number), 0) : null,
      destinationOffRoute,
      verified: legs.every((l) => !!l.route.operator_verified),
    }
  }

  const routes = net.routes.filter(usable)

  // --- Directas: la mejor combinación abordaje/descenso por ruta.
  const bestDirect = new Map<number, TripOption>()
  for (const route of routes) {
    const stops = net.stopsOfRoute.get(route.id) ?? []
    for (const b of stops) {
      const ob = oDist.get(b.id)
      if (ob == null) continue
      for (const a of stops) {
        const da = dDist.get(a.id)
        if (da == null || a.id === b.id) continue
        const opt = finish([makeLeg(net, route, b, a, fares)], ob, 0, da)
        const prev = bestDirect.get(route.id)
        if (!prev || opt.totalMin < prev.totalMin) bestDirect.set(route.id, opt)
      }
    }
  }
  options.push(...bestDirect.values())

  // --- Con 1 transbordo.
  // Paradas cercanas entre sí (≤ transferRadiusM), solo para paradas que tienen rutas.
  const stopsWithRoutes = net.stops.filter((s) => (net.routesAtStop.get(s.id)?.length ?? 0) > 0)
  const near = new Map<number, { stop: StopRow; d: number }[]>()
  for (const s of stopsWithRoutes) {
    const list: { stop: StopRow; d: number }[] = []
    for (const t of stopsWithRoutes) {
      const d = s.id === t.id ? 0 : distanceM(s, t)
      if (d <= PLANNER.transferRadiusM) list.push({ stop: t, d })
    }
    near.set(s.id, list)
  }

  const bestTransfer = new Map<string, TripOption>()
  for (const A of routes) {
    const stopsA = net.stopsOfRoute.get(A.id) ?? []
    for (const b of stopsA) {
      const ob = oDist.get(b.id)
      if (ob == null) continue
      for (const t1 of stopsA) {
        if (t1.id === b.id) continue
        for (const { stop: t2, d: td } of near.get(t1.id) ?? []) {
          for (const B of net.routesAtStop.get(t2.id) ?? []) {
            if (B.id === A.id || !usable(B)) continue
            for (const a of net.stopsOfRoute.get(B.id) ?? []) {
              const da = dDist.get(a.id)
              if (da == null || a.id === t2.id) continue
              const opt = finish([makeLeg(net, A, b, t1, fares), makeLeg(net, B, t2, a, fares)], ob, td, da)
              const key = `${A.id}>${B.id}`
              const prev = bestTransfer.get(key)
              if (!prev || opt.totalMin < prev.totalMin) bestTransfer.set(key, opt)
            }
          }
        }
      }
    }
  }
  // Un transbordo solo vale la pena si es más rápido que la mejor directa.
  const fastestDirect = Math.min(...[...bestDirect.values()].map((o) => o.totalMin), Infinity)
  for (const o of bestTransfer.values()) if (o.totalMin < fastestDirect) options.push(o)

  // Orden: primero las verificadas que estén cerca de la más rápida; luego por tiempo.
  const fastest = Math.min(...options.map((o) => o.totalMin), Infinity)
  const boosted = (o: TripOption) => (o.verified && o.totalMin <= fastest + PLANNER.verifiedToleranceMin ? 0 : 1)
  return options
    .sort((x, y) => boosted(x) - boosted(y) || x.totalMin - y.totalMin || x.legs.length - y.legs.length)
    .slice(0, PLANNER.maxOptions)
}

/** Candidatas calculadas en el navegador (usado para el GPS y como respaldo sin conexión). */
export function localCandidates(net: TransitIndex, p: LngLat, radius = PLANNER.searchRadiusM): Candidate[] {
  return net.stops
    .map((s) => ({ stopId: s.id, distance: distanceM(p, s) }))
    .filter((c) => c.distance <= radius)
    .sort((a, b) => a.distance - b.distance)
}

/** Caminata final: real (OSRM por calles) si está disponible; si no, la estimación. */
export function finalWalkInfo(o: TripOption, real?: { distanceM: number; source: 'osrm' | 'fallback' } | null) {
  const byStreets = real?.source === 'osrm'
  const meters = byStreets ? real!.distanceM : o.walkFromAlightM
  return { meters, minutes: walkMin(meters), byStreets }
}

/** Letrero del último tramo. */
export function alightSign(o: TripOption, real?: { distanceM: number; source: 'osrm' | 'fallback' } | null): string {
  const last = o.legs[o.legs.length - 1]
  const { meters, minutes } = finalWalkInfo(o, real)
  const m = Math.round(meters / 10) * 10
  if (m < 30) return `Baja en ${last.alight.name}: tu destino está ahí mismo`
  const min = Math.max(1, Math.round(minutes))
  return `Baja en ${last.alight.name} y camina ${m.toLocaleString('es-MX')} metros (${min} min) hasta tu destino`
}

export const formatMin = (min: number) =>
  min < 60 ? `${Math.round(min)} min` : `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')} min`
