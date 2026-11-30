export function PrivacyNotice({ active }: { active: boolean }) {
  return (
    <div
      role="status"
      className="pointer-events-auto inline-flex max-w-full items-center gap-1.5 rounded-full bg-white/90 px-3 py-1.5 text-[11px] font-medium text-slate-600 shadow-sm backdrop-blur dark:bg-slate-800/90 dark:text-slate-300"
    >
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className={active ? 'text-teal-600 dark:text-teal-400' : ''}>
        <rect x="4" y="11" width="16" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
      <span className="truncate">
        {active ? 'Ubicación cifrada en memoria · se borra al salir' : 'Tu ubicación se cifra y se borra al salir'}
      </span>
    </div>
  )
}
