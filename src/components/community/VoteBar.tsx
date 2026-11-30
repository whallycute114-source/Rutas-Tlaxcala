import { useCallback, useEffect, useState } from 'react'
import { useAuthContext } from '../../hooks/useAuth'
import { fetchInfoVotes, infoKey, voteInfo, type InfoTarget, type VoteTally } from '../../lib/community'

interface BarProps {
  tally: VoteTally
  onVote: (isCorrect: boolean) => Promise<void>
  /** Texto si no se puede votar (p. ej. es tu propio aporte). */
  blocked?: string
  label?: string
  onReportError?: () => void
}

/** "¿Esta información es correcta? Sí / Reportar error" */
export function VoteBar({ tally, onVote, blocked, label = '¿Esta información es correcta?', onReportError }: BarProps) {
  const { user } = useAuthContext()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hint, setHint] = useState(false)

  const vote = async (v: boolean) => {
    if (!user) {
      setHint(true)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onVote(v)
      if (!v) onReportError?.()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const btn = (active: boolean, tone: 'yes' | 'no') =>
    `rounded-full border px-2.5 py-1 text-xs font-medium transition disabled:opacity-50 ${
      active
        ? tone === 'yes'
          ? 'border-emerald-600 bg-emerald-600 text-white'
          : 'border-rose-600 bg-rose-600 text-white'
        : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
    }`

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs text-slate-500 dark:text-slate-400">{label}</span>
        {blocked ? (
          <span className="text-xs text-slate-500">{blocked}</span>
        ) : (
          <>
            <button className={btn(tally.mine === true, 'yes')} disabled={busy} onClick={() => vote(true)} aria-pressed={tally.mine === true}>
              Sí · {tally.yes}
            </button>
            <button className={btn(tally.mine === false, 'no')} disabled={busy} onClick={() => vote(false)} aria-pressed={tally.mine === false}>
              Reportar error · {tally.no}
            </button>
          </>
        )}
      </div>
      {hint && !user && <p className="text-xs text-amber-700 dark:text-amber-400">Inicia sesión (botón “+ Aportar información”) para votar.</p>}
      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  )
}

/** Votos sobre la información oficial de una ruta. */
export function useInfoVotes(targets: { type: InfoTarget; key: string }[]) {
  const { user } = useAuthContext()
  const [tallies, setTallies] = useState<Map<string, VoteTally>>(new Map())
  const sig = targets.map((t) => infoKey(t.type, t.key)).join(',')

  useEffect(() => {
    let cancelled = false
    fetchInfoVotes(targets, user?.id ?? null).then((m) => !cancelled && setTallies(m))
    return () => {
      cancelled = true
    }
    // targets se identifica por `sig`
  }, [sig, user?.id])

  const get = (type: InfoTarget, key: string): VoteTally => tallies.get(infoKey(type, key)) ?? { yes: 0, no: 0, mine: null }

  const vote = useCallback(
    async (type: InfoTarget, key: string, isCorrect: boolean) => {
      if (!user) throw new Error('Inicia sesión para votar.')
      await voteInfo(type, key, user.id, isCorrect)
      setTallies((cur) => {
        const k = infoKey(type, key)
        const t = cur.get(k) ?? { yes: 0, no: 0, mine: null }
        const yes = t.yes - (t.mine === true ? 1 : 0) + (isCorrect ? 1 : 0)
        const no = t.no - (t.mine === false ? 1 : 0) + (isCorrect ? 0 : 1)
        return new Map(cur).set(k, { yes, no, mine: isCorrect })
      })
    },
    [user],
  )

  return { get, vote }
}
