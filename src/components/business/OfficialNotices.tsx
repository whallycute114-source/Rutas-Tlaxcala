import type { OfficialNotice } from '../../lib/business'

/** Avisos oficiales publicados por la empresa verificada. */
export function OfficialNotices({ notices }: { notices: OfficialNotice[] }) {
  if (!notices.length) return null
  return (
    <section className="flex flex-col gap-2" aria-label="Avisos oficiales">
      {notices.map((n) => (
        <div
          key={n.id}
          className={`rounded-xl border p-3 ${
            n.severity === 'warning'
              ? 'border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40'
              : 'border-sky-200 bg-sky-50 dark:border-sky-900 dark:bg-sky-950/40'
          }`}
        >
          <p className="text-[11px] font-semibold uppercase tracking-wide text-sky-800 dark:text-sky-300">📢 Aviso oficial de la línea</p>
          <p className="text-sm font-semibold text-slate-900 dark:text-white">{n.title}</p>
          {n.body && <p className="mt-0.5 text-sm text-slate-700 dark:text-slate-300">{n.body}</p>}
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Vigente hasta {new Date(n.ends_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}
          </p>
        </div>
      ))}
    </section>
  )
}
