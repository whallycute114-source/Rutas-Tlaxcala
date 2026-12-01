import { useCallback, useEffect, useRef, useState } from 'react'
import type { Coords } from './useEphemeralLocation'
import { distanceM } from '../lib/geo'

export const ALARM_RADIUS_M = 300

export interface AlarmTarget {
  name: string
  lat: number
  lng: number
}

type Watch = (onFix: (c: Coords) => void, onError?: (msg: string) => void) => () => void

/**
 * "Avísame antes de bajar": vigila la distancia a la parada de descenso y,
 * a ≤ 300 m, hace sonar y vibrar el celular.
 * - La ubicación llega cifrada en memoria (useEphemeralLocation.watch); aquí
 *   solo se usa al instante para calcular la distancia y se descarta.
 * - No se guarda el recorrido. Al detener la alarma se detiene el GPS.
 * - Mantiene la pantalla encendida (Wake Lock) mientras está activa, porque con
 *   la pantalla apagada el navegador deja de dar la ubicación.
 */
export function useArrivalAlarm(watch: Watch) {
  const [target, setTarget] = useState<AlarmTarget | null>(null)
  const [distance, setDistance] = useState<number | null>(null)
  const [accuracy, setAccuracy] = useState<number | null>(null)
  const [triggered, setTriggered] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [wakeLockOk, setWakeLockOk] = useState<boolean | null>(null)

  const stopWatch = useRef<(() => void) | null>(null)
  const audio = useRef<AudioContext | null>(null)
  const wakeLock = useRef<WakeLockSentinel | null>(null)
  const repeat = useRef<number | null>(null)
  const triggeredRef = useRef(false)

  const beep = useCallback(() => {
    const ctx = audio.current
    if (ctx) {
      const now = ctx.currentTime
      for (let i = 0; i < 3; i++) {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'square'
        osc.frequency.value = i === 2 ? 1320 : 990
        gain.gain.setValueAtTime(0.0001, now + i * 0.35)
        gain.gain.exponentialRampToValueAtTime(0.35, now + i * 0.35 + 0.02)
        gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.35 + 0.28)
        osc.connect(gain).connect(ctx.destination)
        osc.start(now + i * 0.35)
        osc.stop(now + i * 0.35 + 0.3)
      }
    }
    // iPhone (Safari) no permite vibrar desde la web: ahí solo suena.
    if ('vibrate' in navigator) navigator.vibrate([400, 150, 400, 150, 800])
  }, [])

  const releaseWakeLock = () => {
    wakeLock.current?.release().catch(() => {})
    wakeLock.current = null
  }

  const stop = useCallback(() => {
    stopWatch.current?.()
    stopWatch.current = null
    if (repeat.current != null) clearInterval(repeat.current)
    repeat.current = null
    releaseWakeLock()
    audio.current?.close().catch(() => {})
    audio.current = null
    if ('vibrate' in navigator) navigator.vibrate(0)
    triggeredRef.current = false
    setTarget(null)
    setDistance(null)
    setAccuracy(null)
    setTriggered(false)
    setError(null)
  }, [])

  const requestWakeLock = useCallback(async () => {
    try {
      if ('wakeLock' in navigator) {
        wakeLock.current = await navigator.wakeLock.request('screen')
        setWakeLockOk(true)
      } else setWakeLockOk(false)
    } catch {
      setWakeLockOk(false)
    }
  }, [])

  /** Debe llamarse desde un toque del usuario (los navegadores lo exigen para el sonido). */
  const start = useCallback(
    (t: AlarmTarget) => {
      stop()
      setTarget(t)
      // Desbloquear el audio con el gesto del usuario.
      try {
        const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        audio.current = new Ctx()
        audio.current.resume().catch(() => {})
      } catch {
        audio.current = null
      }
      requestWakeLock()
      stopWatch.current = watch(
        (c) => {
          const d = distanceM(c, t) // solo una distancia; la coordenada no se guarda
          setDistance(Math.round(d / 10) * 10)
          setAccuracy(Math.round(c.accuracy))
          setError(null)
          if (d <= ALARM_RADIUS_M && !triggeredRef.current) {
            triggeredRef.current = true
            setTriggered(true)
            beep()
            repeat.current = window.setInterval(beep, 8000)
          }
        },
        (msg) => setError(msg),
      )
    },
    [watch, beep, stop, requestWakeLock],
  )

  // El Wake Lock se pierde al cambiar de pestaña: se vuelve a pedir al regresar.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === 'visible' && target && !wakeLock.current) requestWakeLock()
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [target, requestWakeLock])

  useEffect(() => () => stop(), [stop])

  return { target, distance, accuracy, triggered, error, wakeLockOk, active: !!target, start, stop }
}
