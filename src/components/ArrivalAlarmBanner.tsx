import { formatDistance } from '../lib/geo'
import { ALARM_RADIUS_M, type AlarmTarget } from '../hooks/useArrivalAlarm'

interface Props {
  target: AlarmTarget
  distance: number | null
  accuracy: number | null
  triggered: boolean
  error: string | null
  wakeLockOk: boolean | null
  onStop: () => void
}

/** Aviso fijo arriba mientras la alarma de bajada está activa. */
export function ArrivalAlarmBanner({ target, distance, accuracy, triggered, error, wakeLockOk, onStop }: Props) {
  return (
    <div
      role={triggered ? 'alert' : 'status'}
      aria-live="assertive"
      className={`pointer-events-auto w-full max-w-md rounded-2xl px-4 py-3 shadow-xl ${
        triggered ? 'animate-pulse bg-rose-600 text-white' : 'bg-slate-900 text-white dark:bg-slate-800'
      }`}
    >
      {triggered ? (
        <>
          <p className="text-lg font-bold leading-tight">🔔 ¡Prepárate para bajar!</p>
          <p className="text-sm">
            Estás a {distance != null ? formatDistance(distance) : `menos de ${ALARM_RADIUS_M} m`} de <strong>{target.name}</strong>.
          </p>
        </>
      ) : (
        <>
          <p className="text-sm font-semibold">⏰ Te aviso al llegar a {target.name}</p>
          <p className="text-xs text-slate-300">
            {distance != null ? `Faltan ${formatDistance(distance)}` : 'Buscando señal de GPS…'}
            {accuracy != null && accuracy > 150 ? ` · precisión baja (±${accuracy} m)` : ''} · sonará a {ALARM_RADIUS_M} m
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            🔒 Ubicación cifrada en memoria; no se guarda tu recorrido.
            {wakeLockOk === false && ' Deja la pantalla encendida y la app abierta para que funcione.'}
            {wakeLockOk === true && ' La pantalla se mantendrá encendida.'}
          </p>
        </>
      )}
      {error && <p className="mt-1 text-xs text-amber-300">{error}</p>}
      <button
        onClick={onStop}
        className={`mt-2 w-full rounded-xl px-3 py-2 text-sm font-semibold ${triggered ? 'bg-white text-rose-700' : 'bg-white/15 text-white hover:bg-white/25'}`}
      >
        {triggered ? 'Ya bajé · Apagar alarma' : 'Cancelar alarma'}
      </button>
    </div>
  )
}
