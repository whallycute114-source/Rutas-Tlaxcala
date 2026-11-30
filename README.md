# Rutas-Tlaxcala
Un pequeño proyecto para ayudar a la gente del Estado más pequeño y amable de la República a moverse más fácilmente.

PWA (React + TypeScript + Vite + Tailwind CSS + MapLibre GL) para consultar rutas de transporte público en México. Empieza en Tlaxcala, con selector de Estado y de tipo de transporte (Combi, Autobús, Microbús, Tren/Metrobús).

## Desarrollo local

```bash
npm install
cp .env.example .env.local   # opcional: datos de Supabase
npm run dev
```

## Publicación automática (GitHub Pages)

Cada push/merge a `main` ejecuta `.github/workflows/deploy.yml`, que compila y publica.

Configuración única en GitHub:
1. **Settings → Pages → Source:** `GitHub Actions`.
2. **Settings → Secrets and variables → Actions:** crear `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.

La ruta base se calcula sola (`/<nombre-del-repo>/`). Con dominio propio, cambia `BASE_PATH` a `/` en el workflow.

> La `anon key` de Supabase termina dentro del JavaScript público; es normal, pero la seguridad depende de las políticas RLS (ver `supabase/migrations/`).

## Base de datos (Supabase)

En el SQL Editor de Supabase ejecuta, en orden y cada una completa en una consulta nueva (sin seleccionar texto): `001_esquema_transporte.sql` y `002_vistas_app.sql`. Crean:
- `states`, `municipalities`, `transport_operators`, `routes`, `stops`, `route_stops`, `fare_segments`.
- Vistas `routes_public` (trazado en GeoJSON; la foto solo si `vehicle_image_approved`) y `stops_public` (lat/lng), y función `find_nearest_stops(lat, lng, radio_m)`.
- `routes.trip_duration_minutes` para estimar la hora de llegada.
- Bucket `unit-photos` (lectura pública; subir solo usuarios autenticados).
- 3 rutas de ejemplo de Tlaxcala con `is_sample_data = true`: **horarios, tarifas, colores y coordenadas son ilustrativos** y deben verificarse en campo.

## Planificador de viajes (`src/lib/planner.ts`)

- Busca paradas a ≤ 2 km del origen y del destino y arma opciones **directas y con 1 transbordo** (caminando ≤ 300 m entre paradas).
- Precio exacto por tramo desde `fare_segments` (suma si hay transbordo) y tiempo total estimado: caminata a 75 m/min (+25 % por calles), espera = ½ frecuencia, trayecto proporcional a `trip_duration_minutes`.
- `find_nearest_stops` (servidor) se usa para el destino y para un origen tocado en el mapa. **La ubicación GPS nunca se envía**: sus paradas cercanas se calculan en el navegador.
- En el mapa: tramo en unidad con línea sólida, tramos a pie con línea punteada (en línea recta, no sigue calles) y letrero en la parada de bajada.

## Privacidad de ubicación (`src/hooks/useEphemeralLocation.ts`)

- La ubicación se cifra en RAM con AES-GCM 256 y una llave de sesión **no extraíble**.
- Nunca se guarda en `localStorage`, cookies, IndexedDB ni se envía a Supabase.
- Llave y datos se borran en `beforeunload`, `pagehide`, al quitar el origen o al desmontar.
- Limitación: para dibujar el marcador, la coordenada existe en claro unos instantes en memoria (y dentro de MapLibre mientras el marcador está visible). El cifrado no protege contra código malicioso que corra en la misma página.

## Estructura

```
src/
  hooks/useEphemeralLocation.ts  ubicación cifrada y efímera
  components/MapView.tsx         mapa MapLibre (claro/oscuro)
  components/SearchPanel.tsx     origen, destino, estado y filtros
  components/BottomSheet.tsx     menú deslizable para celular
  data/catalog.ts                estados, tipos de transporte, lugares
  lib/supabase.ts                cliente y consulta de rutas
supabase/migrations/001_esquema_transporte.sql  esquema PostGIS + datos de ejemplo
```
