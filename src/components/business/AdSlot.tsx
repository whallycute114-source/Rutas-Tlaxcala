import { useEffect, useState } from 'react'
import { fetchBanners, pickBanner, type AdBanner } from '../../lib/business'

/**
 * Espacio publicitario discreto. Solo se usa al final del panel de detalles de
 * ruta: nunca sobre el mapa ni como ventana emergente.
 *
 * Fuentes (en este orden):
 *  1. Banners de negocios locales de la tabla `ad_banners` (sin rastreo).
 *  2. Código de terceros SOLO si se define VITE_AD_IFRAME_URL: se carga en un
 *     iframe aislado (sandbox) sin acceso a la app ni a la ubicación del usuario.
 * Si no hay anuncio, no se muestra nada (ni un hueco vacío).
 */
const IFRAME_URL = (import.meta.env.VITE_AD_IFRAME_URL as string | undefined)?.trim() || null
const CONTACT_URL = (import.meta.env.VITE_ADS_CONTACT_URL as string | undefined)?.trim() || null

export function AdSlot({ stateId, placement }: { stateId: string; placement: string }) {
  const [banner, setBanner] = useState<AdBanner | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    setImgFailed(false)
    fetchBanners(stateId).then((list) => {
      if (cancelled) return
      setBanner(pickBanner(list))
      setLoaded(true)
    })
    return () => {
      cancelled = true
    }
    // Un banner distinto cada vez que se abre otra ruta.
  }, [stateId, placement])

  const showBanner = banner && !imgFailed
  if (!loaded || (!showBanner && !IFRAME_URL)) return null

  return (
    <aside aria-label="Publicidad" className="mt-2 border-t border-slate-100 pt-3 dark:border-slate-800">
      <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium uppercase tracking-wider text-slate-400">
        <span>Publicidad</span>
        {CONTACT_URL && (
          <a href={CONTACT_URL} target="_blank" rel="noopener noreferrer" className="normal-case tracking-normal hover:underline">
            Anúnciate aquí
          </a>
        )}
      </div>
      {showBanner ? (
        <a
          href={banner.link_url ?? undefined}
          target="_blank"
          rel="sponsored noopener noreferrer"
          referrerPolicy="no-referrer"
          className="block overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700"
        >
          <img
            src={banner.image_url}
            alt={banner.alt_text}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="aspect-[3/1] w-full bg-slate-100 object-cover dark:bg-slate-800"
            onError={() => setImgFailed(true)}
          />
          <span className="block px-3 py-1.5 text-xs text-slate-600 dark:text-slate-300">{banner.business_name}</span>
        </a>
      ) : (
        <iframe
          src={IFRAME_URL!}
          title="Publicidad"
          // Sin allow-same-origin: el anuncio no puede leer la app, sus datos ni la ubicación.
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          loading="lazy"
          className="block h-[100px] w-full rounded-xl border border-slate-200 dark:border-slate-700"
        />
      )}
    </aside>
  )
}
