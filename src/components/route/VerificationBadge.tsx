import type { RouteRow } from '../../lib/supabase'

/** "Sin verificar" / "En duda" para rutas importadas de la captura comunitaria. */
export function VerificationBadge({ route, small = false }: { route: RouteRow; small?: boolean }) {
  const s = route.verification_status
  if (!s || s === 'verified') return null
  const unverified = s === 'unverified'
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full font-semibold ${small ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-xs'} ${
        unverified ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
      }`}
      title={
        unverified
          ? 'Dato de la captura comunitaria. Se verifica cuando 5 personas confirman que la ruta existe y pasa por aquí.'
          : 'Varios usuarios reportaron errores en esta ruta. No se usa en el planificador.'
      }
    >
      {unverified ? '◔ Sin verificar' : '⚠ En duda'}
    </span>
  )
}
