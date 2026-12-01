/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
  /** Opcional: URL de un anuncio de terceros (se carga en un iframe aislado). */
  readonly VITE_AD_IFRAME_URL?: string
  /** Opcional: página o enlace para negocios que quieran anunciarse. */
  readonly VITE_ADS_CONTACT_URL?: string
  /** Opcional: servidores OSRM propios (ver src/lib/streetRoutingService.ts). */
  readonly VITE_OSRM_DRIVING_URL?: string
  readonly VITE_OSRM_FOOT_URL?: string
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
