import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * useEphemeralLocation
 * --------------------
 * Ubicación GPS efímera y cifrada SOLO en memoria RAM.
 *
 * Reglas (no romper):
 *  - La ubicación NUNCA se escribe en localStorage, sessionStorage, IndexedDB,
 *    cookies, URL, ni se envía a ningún servidor/base de datos.
 *  - Se cifra con AES-GCM 256 usando una llave de sesión generada con Web Crypto
 *    y marcada como NO extraíble (no se puede exportar ni serializar).
 *  - Al salir/cerrar la página (beforeunload, pagehide) o desmontar el hook se
 *    sobrescriben con ceros los bytes cifrados y se descartan llave y datos.
 *
 * Limitación honesta: mientras la ubicación se usa (p. ej. para dibujar el
 * marcador en el mapa) existe en claro de forma momentánea en memoria. El
 * cifrado reduce la exposición (volcados, extensiones que inspeccionan estado
 * de React, fugas accidentales por logs/serialización), pero no protege contra
 * código malicioso ejecutándose en la misma página.
 */

export type LocationStatus = 'idle' | 'requesting' | 'ready' | 'denied' | 'unavailable' | 'error'

export interface Coords {
  lat: number
  lng: number
  accuracy: number
}

interface Sealed {
  iv: Uint8Array<ArrayBuffer>
  data: ArrayBuffer
}

const supported = () =>
  typeof window !== 'undefined' &&
  'geolocation' in navigator &&
  !!window.crypto?.subtle &&
  window.isSecureContext

export function useEphemeralLocation() {
  const keyRef = useRef<CryptoKey | null>(null)
  const watchIdRef = useRef<number | null>(null)
  const sealedRef = useRef<Sealed | null>(null)
  const [status, setStatus] = useState<LocationStatus>(supported() ? 'idle' : 'unavailable')
  const [error, setError] = useState<string | null>(null)
  // Contador que cambia cada vez que hay una nueva ubicación cifrada.
  // Permite a los componentes reaccionar sin exponer las coordenadas en el estado de React.
  const [version, setVersion] = useState(0)

  /** Destruye llave y coordenadas cifradas (y detiene el seguimiento si estaba activo). */
  const wipe = useCallback(() => {
    if (watchIdRef.current != null) {
      navigator.geolocation.clearWatch(watchIdRef.current)
      watchIdRef.current = null
    }
    const sealed = sealedRef.current
    if (sealed) {
      sealed.iv.fill(0)
      try {
        new Uint8Array(sealed.data).fill(0)
      } catch {
        /* buffer ya liberado */
      }
    }
    sealedRef.current = null
    keyRef.current = null
  }, [])

  const clear = useCallback(() => {
    wipe()
    setVersion((v) => v + 1)
    setStatus(supported() ? 'idle' : 'unavailable')
    setError(null)
  }, [wipe])

  const seal = useCallback(async (c: Coords) => {
    if (!keyRef.current) {
      keyRef.current = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false, // no extraíble
        ['encrypt', 'decrypt'],
      )
    }
    const plain = new Float64Array([c.lat, c.lng, c.accuracy])
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, keyRef.current, plain)
    plain.fill(0)
    // Sobrescribe el cifrado anterior antes de reemplazarlo.
    const prev = sealedRef.current
    if (prev) {
      prev.iv.fill(0)
      new Uint8Array(prev.data).fill(0)
    }
    sealedRef.current = { iv, data }
  }, [])

  /** Pide la ubicación al navegador, la cifra y descarta la copia en claro. */
  const request = useCallback((): Promise<boolean> => {
    if (!supported()) {
      setStatus('unavailable')
      setError('Tu navegador no permite ubicación segura (se requiere HTTPS).')
      return Promise.resolve(false)
    }
    setStatus('requesting')
    setError(null)
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          try {
            await seal({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracy: pos.coords.accuracy,
            })
            setStatus('ready')
            setVersion((v) => v + 1)
            resolve(true)
          } catch {
            wipe()
            setStatus('error')
            setError('No se pudo proteger tu ubicación.')
            resolve(false)
          }
        },
        (err) => {
          wipe()
          if (err.code === err.PERMISSION_DENIED) {
            setStatus('denied')
            setError('Permiso de ubicación denegado.')
          } else {
            setStatus('error')
            setError('No se pudo obtener tu ubicación.')
          }
          resolve(false)
        },
        // maximumAge 0: no reutilizar posiciones cacheadas por el navegador.
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
      )
    })
  }, [seal, wipe])

  /**
   * Descifra bajo demanda. Úsalo de forma puntual y no guardes el resultado en
   * estado global, storage ni lo envíes a la red.
   */
  const read = useCallback(async (): Promise<Coords | null> => {
    const key = keyRef.current
    const sealed = sealedRef.current
    if (!key || !sealed) return null
    try {
      const buf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv }, key, sealed.data)
      const arr = new Float64Array(buf)
      const out = { lat: arr[0], lng: arr[1], accuracy: arr[2] }
      arr.fill(0)
      return out
    } catch {
      return null
    }
  }, [])

  /**
   * Seguimiento continuo (para la alarma de bajada). Cada lectura se cifra
   * reemplazando a la anterior; `onFix` recibe la coordenada en claro solo para
   * calcular algo al momento (p. ej. una distancia) y NO debe guardarla.
   * No se conserva ningún historial del recorrido. Devuelve la función para detener.
   */
  const watch = useCallback(
    (onFix: (c: Coords) => void, onError?: (msg: string) => void): (() => void) => {
      if (!supported()) {
        onError?.('Tu navegador no permite ubicación segura (se requiere HTTPS).')
        return () => {}
      }
      if (watchIdRef.current != null) navigator.geolocation.clearWatch(watchIdRef.current)
      const id = navigator.geolocation.watchPosition(
        async (pos) => {
          const c: Coords = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }
          try {
            await seal(c)
            setStatus('ready')
            setVersion((v) => v + 1)
            onFix(c)
          } catch {
            onError?.('No se pudo proteger tu ubicación.')
          }
        },
        (err) => onError?.(err.code === err.PERMISSION_DENIED ? 'Permiso de ubicación denegado.' : 'Se perdió la señal de GPS. Seguimos intentando…'),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
      )
      watchIdRef.current = id
      return () => {
        navigator.geolocation.clearWatch(id)
        if (watchIdRef.current === id) watchIdRef.current = null
      }
    },
    [seal],
  )

  // Borrado al salir/cerrar la página y al desmontar.
  useEffect(() => {
    const onLeave = () => wipe()
    window.addEventListener('beforeunload', onLeave)
    window.addEventListener('pagehide', onLeave)
    return () => {
      window.removeEventListener('beforeunload', onLeave)
      window.removeEventListener('pagehide', onLeave)
      wipe()
    }
  }, [wipe])

  // Si la página se restaura desde el bfcache tras un pagehide, la ubicación ya no existe:
  // se refleja en la UI para que el usuario la vuelva a pedir.
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) clear()
    }
    window.addEventListener('pageshow', onShow)
    return () => window.removeEventListener('pageshow', onShow)
  }, [clear])

  return { status, error, version, hasLocation: status === 'ready', request, read, clear, watch }
}
