import type { LocationStatus } from '../hooks/useEphemeralLocation'
import type { Theme } from '../hooks/useTheme'

interface Props {
  theme: Theme
  onToggleTheme: () => void
  onZoomIn: () => void
  onZoomOut: () => void
  onLocate: () => void
  locationStatus: LocationStatus
}

const btn =
  'grid h-11 w-11 place-items-center bg-white/95 text-slate-700 shadow-sm backdrop-blur transition hover:bg-white active:scale-95 dark:bg-slate-800/95 dark:text-slate-100 dark:hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-teal-500'

export function MapControls({ theme, onToggleTheme, onZoomIn, onZoomOut, onLocate, locationStatus }: Props) {
  const locating = locationStatus === 'requesting'
  const active = locationStatus === 'ready'
  return (
    <div className="pointer-events-auto flex flex-col gap-2">
      <button className={`${btn} rounded-xl`} onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Modo claro' : 'Modo oscuro'} title="Cambiar tema">
        {theme === 'dark' ? (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>
        ) : (
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>
        )}
      </button>
      <div className="flex flex-col overflow-hidden rounded-xl shadow-sm">
        <button className={btn} onClick={onZoomIn} aria-label="Acercar">
          <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 5v14M5 12h14"/></svg>
        </button>
        <div className="h-px bg-slate-200 dark:bg-slate-700" />
        <button className={btn} onClick={onZoomOut} aria-label="Alejar">
          <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M5 12h14"/></svg>
        </button>
      </div>
      <button
        className={`${btn} rounded-xl ${active ? '!text-teal-600 dark:!text-teal-400' : ''}`}
        onClick={onLocate}
        aria-label="Usar mi ubicación"
        title="Mi ubicación (cifrada, se borra al salir)"
        disabled={locating}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className={locating ? 'animate-spin' : ''}>
          <circle cx="12" cy="12" r="3" fill={active ? 'currentColor' : 'none'} />
          <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
          <circle cx="12" cy="12" r="7" />
        </svg>
      </button>
    </div>
  )
}
