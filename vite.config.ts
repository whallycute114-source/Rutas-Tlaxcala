import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * Ruta base dinámica:
 *  1. BASE_PATH explícito (lo define el workflow de GitHub Pages: "/<repo>/").
 *  2. Si corre en GitHub Actions, se deduce de GITHUB_REPOSITORY ("owner/repo").
 *  3. En local: "/".
 * Si usas dominio propio (CNAME) define BASE_PATH="/".
 */
function resolveBase(env: Record<string, string>): string {
  if (env.BASE_PATH) return env.BASE_PATH.endsWith('/') ? env.BASE_PATH : `${env.BASE_PATH}/`
  const repo = process.env.GITHUB_REPOSITORY?.split('/')[1]
  if (process.env.GITHUB_ACTIONS && repo) return `/${repo}/`
  return '/'
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env } as Record<string, string>
  const base = resolveBase(env)

  return {
    base,
    build: { chunkSizeWarningLimit: 1600 }, // maplibre-gl pesa ~1 MB
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icon.svg'],
        manifest: {
          name: 'Rutas MX — Transporte público',
          short_name: 'Rutas MX',
          description: 'Consulta rutas de combis, autobuses, microbuses y trenes en México.',
          lang: 'es-MX',
          theme_color: '#0f766e',
          background_color: '#0b1220',
          display: 'standalone',
          orientation: 'portrait',
          start_url: base,
          scope: base,
          icons: [
            { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
            { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,mjs,css,html,svg,png,ico,webmanifest}'],
          navigateFallback: `${base}index.html`,
          // Teselas del mapa: caché temporal para uso con poca señal.
          // Nunca se cachean peticiones a Supabase ni nada con la ubicación del usuario.
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/[a-z0-9.-]*basemaps\.cartocdn\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'map-tiles',
                expiration: { maxEntries: 400, maxAgeSeconds: 60 * 60 * 24 * 7 },
              },
            },
          ],
        },
      }),
    ],
  }
})
