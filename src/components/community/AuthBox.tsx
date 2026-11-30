import { useEffect, useState } from 'react'
import { useAuthContext } from '../../hooks/useAuth'
import { fetchMyReputation } from '../../lib/community'

/** Inicio de sesión con enlace mágico; muestra la reputación del usuario. */
export function AuthBox({ compact = false, reason }: { compact?: boolean; reason?: string }) {
  const { user, signIn, signOut } = useAuthContext()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rep, setRep] = useState<{ trust_score: number; approved_count: number } | null>(null)

  useEffect(() => {
    if (user) fetchMyReputation(user.id).then(setRep)
    else setRep(null)
  }, [user])

  if (user) {
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        <span className="min-w-0 truncate">
          {user.email}
          {rep && (
            <span className="ml-1.5 font-semibold text-teal-700 dark:text-teal-400" title="Reputación (trust_score)">
              · confianza {rep.trust_score}
            </span>
          )}
        </span>
        <button className="shrink-0 font-medium text-teal-700 hover:underline dark:text-teal-400" onClick={signOut}>
          Salir
        </button>
      </div>
    )
  }

  if (sent)
    return (
      <p className="rounded-xl bg-teal-50 px-3 py-2.5 text-sm text-teal-900 dark:bg-teal-950/60 dark:text-teal-200" role="status">
        Te enviamos un enlace a <strong>{email}</strong>. Ábrelo en este mismo celular o computadora para entrar.
      </p>
    )

  return (
    <form
      className="flex flex-col gap-2 rounded-xl border border-slate-200 p-3 dark:border-slate-700"
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError(null)
        try {
          await signIn(email)
          setSent(true)
        } catch (err) {
          setError((err as Error).message)
        } finally {
          setBusy(false)
        }
      }}
    >
      {!compact && (
        <p className="text-sm text-slate-700 dark:text-slate-200">{reason ?? 'Inicia sesión para aportar, votar y reportar percances.'}</p>
      )}
      <div className="flex gap-2">
        <input
          type="email"
          required
          autoComplete="email"
          placeholder="tu@correo.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-base text-slate-900 outline-none focus:border-teal-500 md:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          aria-label="Correo electrónico"
        />
        <button disabled={busy} className="rounded-lg bg-teal-600 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60">
          {busy ? '…' : 'Entrar'}
        </button>
      </div>
      {error && <p className="text-xs text-rose-600">{error}</p>}
    </form>
  )
}
