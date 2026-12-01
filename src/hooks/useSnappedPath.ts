import { useEffect, useMemo, useState } from 'react'
import { drivingSegment, type LngLatTuple, type StreetRoute } from '../lib/streetRoutingService'

const pairKey = (a: LngLatTuple, b: LngLatTuple) => `${a[0]},${a[1]}>${b[0]},${b[1]}`

/**
 * Snap-to-road: une cada par de puntos tocados con el tramo de calle real
 * (perfil `driving` de OSRM). Mientras llega la respuesta, o si el servicio no
 * responde, ese tramo se muestra en línea recta.
 */
export function useSnappedPath(anchors: LngLatTuple[], enabled: boolean) {
  const [segments, setSegments] = useState<Map<string, StreetRoute>>(new Map())
  const [pending, setPending] = useState(0)

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    for (let i = 1; i < anchors.length; i++) {
      const a = anchors[i - 1]
      const b = anchors[i]
      const k = pairKey(a, b)
      if (segments.has(k)) continue
      setPending((n) => n + 1)
      drivingSegment(a, b)
        .then((r) => !cancelled && setSegments((m) => new Map(m).set(k, r)))
        .finally(() => setPending((n) => Math.max(0, n - 1)))
    }
    return () => {
      cancelled = true
    }
    // `segments` se consulta solo para no repetir peticiones ya resueltas.
  }, [anchors, enabled])

  return useMemo(() => {
    if (anchors.length < 2) return { path: anchors, pending: 0, straightSegments: 0, snappedSegments: 0 }
    const path: LngLatTuple[] = [anchors[0]]
    let straightSegments = 0
    let snappedSegments = 0
    for (let i = 1; i < anchors.length; i++) {
      const seg = enabled ? segments.get(pairKey(anchors[i - 1], anchors[i])) : undefined
      if (seg?.source === 'osrm') {
        snappedSegments++
        path.push(...seg.coords.slice(1))
      } else {
        if (enabled && seg) straightSegments++
        path.push(anchors[i])
      }
    }
    return { path, pending: enabled ? pending : 0, straightSegments, snappedSegments }
  }, [anchors, segments, enabled, pending])
}
