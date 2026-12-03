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

En el SQL Editor de Supabase ejecuta, en orden y cada una completa en una consulta nueva (sin seleccionar texto): `001_esquema_transporte.sql`, `002_vistas_app.sql`, `003_aportes_votos_alertas.sql`, `004_empresas_y_anuncios.sql`, `005_indicadores_y_ocupacion.sql` y `006_rutas_sin_verificar.sql`. Crean:
- `states`, `municipalities`, `transport_operators`, `routes`, `stops`, `route_stops`, `fare_segments`.
- Vistas `routes_public` (trazado en GeoJSON; la foto solo si `vehicle_image_approved`) y `stops_public` (lat/lng), y función `find_nearest_stops(lat, lng, radio_m)`.
- `routes.trip_duration_minutes` para estimar la hora de llegada.
- Bucket `unit-photos` (lectura pública; subir solo usuarios autenticados).
- 3 rutas de ejemplo de Tlaxcala con `is_sample_data = true`: **horarios, tarifas, colores y coordenadas son ilustrativos** y deben verificarse en campo.

## Comunidad: aportes, votos y alertas (`003_aportes_votos_alertas.sql`)

- **Aportes** (`route_contributions`): rutas nuevas dibujadas en el mapa, horarios, tarifas, paradas y fotos. Entran como *pendientes* y no tocan los datos oficiales.
- **Votos de confianza**: 5 “Sí” de usuarios distintos (no el autor) → una regla SQL aprueba y aplica el cambio. 3 “Reportar error” (y más que los “Sí”) → se rechaza. Reputación en `user_reputation.trust_score`; los votos de cuentas con puntaje ≤ −20 no cuentan.
- **Fotos**: se reducen en el navegador (≤ 1280 px, JPEG) y pierden los metadatos EXIF (incluida la ubicación de la cámara) antes de subirse a `unit-photos/<usuario>/`.
- **Percances en tiempo real** (`route_alerts`): aparecen al instante con Supabase Realtime y se borran a las 2 h si nadie confirma (pg_cron cada 5 min; aunque pg_cron no esté activo, las vencidas ya no se muestran).

Configuración en Supabase (una vez):
1. **Authentication → URL Configuration**: en *Site URL* y *Redirect URLs* agrega la dirección de la app publicada (p. ej. `https://<usuario>.github.io/Rutas-Tlaxcala/`) y `http://localhost:5173/` para desarrollo.
2. **Database → Extensions**: activa `pg_cron` (si no, vuelve a correr el último bloque de la migración 003 después de activarlo).
3. El correo de inicio de sesión del plan gratuito tiene un límite bajo de envíos por hora; para uso real configura un SMTP propio en *Authentication → Emails*.

## Empresas de transporte y anuncios (`004_empresas_y_anuncios.sql`)

**Soy Empresa Transportista** (menú al final del panel de búsqueda): las líneas solicitan verificación. Sus datos de contacto solo los ve quien envió la solicitud. La aprobación es **manual**, desde el SQL Editor:

```sql
-- Ver solicitudes pendientes
select id, company_name, contact_name, phone, email, route_ids, other_routes, message
from operator_requests where status = 'pending' order by created_at;

-- Aprobar (crea/reutiliza la empresa, la verifica, le asigna las rutas y da permiso de publicar avisos)
select approve_operator_request(<id>);
-- o rechazar
select reject_operator_request(<id>, 'motivo');
```

Las líneas verificadas muestran la insignia **Línea Oficial Verificada**, suben al principio de los resultados si no tardan más de 10 min extra que la opción más rápida, y pueden publicar avisos oficiales (máximo 31 días).

**Anuncios (`AdSlot`)**: un único espacio con la etiqueta “Publicidad”, al final de la tarjeta de ruta (nunca sobre el mapa ni en ventanas emergentes). Si no hay anuncio, no aparece.
- Banners de negocios locales sin rastreo: inserta filas en `ad_banners` desde el panel (imagen y enlace HTTPS, proporción 3:1).
- Código de terceros (opcional): define la variable de repositorio `VITE_AD_IFRAME_URL`; se carga en un iframe aislado sin acceso a la app ni a la ubicación. `VITE_ADS_CONTACT_URL` agrega un enlace “Anúnciate aquí”.

## Captura de rutas reales (`datos/captura_rutas_tlaxcala.xlsx`)

1. El equipo llena el Excel: hojas **Rutas**, **Paradas** (con coordenadas de Google Maps), **Recorridos** (orden de paradas), **Tarifas** y **Fuentes** (una fila por publicación, nota o visita en campo).
2. **Regla de respaldo** (se calcula en el Excel y otra vez en el script): un dato vale con **≥ 3 fuentes independientes de los últimos 12 meses**. Independiente = distinto *Origen*: los compartidos o copias de una misma publicación cuentan como una.
3. Generar el SQL y revisar el reporte de lo incluido/omitido:
   ```bash
   npm run excel-a-sql -- datos/captura_rutas_tlaxcala.xlsx
   ```
   Crea `supabase/seeds/captura_tlax_<fecha>.sql`; ejecútalo completo en el SQL Editor (requiere la migración 006).
4. Las rutas importadas aparecen como **“Sin verificar”**. Con 5 “Sí” en “¿Esta ruta existe y pasa por aquí?” pasan a verificadas; con 3 reportes de error (y más errores que confirmaciones) quedan **“En duda”** y el planificador no las usa.

El archivo trae precargadas 8 pistas de rutas (R-001 a R-008) con sus fuentes públicas; ninguna tiene aún el respaldo ni las paradas necesarias para importarse.

## Ayudas para el viaje (`005_indicadores_y_ocupacion.sql`)

- **Avísame antes de bajar**: suena (y vibra donde el navegador lo permite; iPhone no) a 300 m de la parada. Cada lectura del GPS se cifra en memoria reemplazando a la anterior; solo se calcula la distancia y no se guarda el recorrido. Mantiene la pantalla encendida (Wake Lock): con la pantalla apagada o la app en segundo plano el navegador deja de dar la ubicación.
- **Sin internet**: rutas, paradas y tarifas del estado se guardan en el teléfono (IndexedDB, solo datos públicos) y se usan si no hay conexión; el planificador funciona sin red. El mapa de fondo solo muestra zonas vistas antes; aportes, votos y alertas requieren internet.
- **Indicadores de la unidad**: bultos/mandado, mascotas, silla de ruedas/carriola (`routes.allows_bulky_cargo`, `allows_pets`, `accessible`; sin dato = null). La comunidad los propone y se aprueban con 5 votos.
- **Días de plaza**: `municipalities.market_days` (0 = domingo … 6 = sábado). **Sin datos iniciales**: llénalos con información verificada, p. ej. `update municipalities set market_days = '{3}' where name = 'Apizaco';`.
- **Ocupación** (“Pasó llena / Pasó con lugar / Acaba de salir de base”): en tiempo real, vale 30 min, 1 reporte por usuario y ruta cada 3 min.
- **Compartir por WhatsApp**: mensaje de solo texto (ruta, paradas y hora aproximada), sin ubicación ni enlaces de rastreo.

## Trazado por calles (`src/lib/streetRoutingService.ts`)

- **Caminata final** (parada de descenso → destino): perfil `foot` de OSRM; el letrero y el total usan la distancia real a 75 m/min.
- **Snap-to-road** al dibujar rutas nuevas: cada par de puntos tocados se une con el perfil `driving`; el trazado se simplifica a ≤ 480 puntos al enviarlo.
- **Respaldo**: si el servicio tarda más de 4 s o falla, ese tramo queda en línea recta (con aviso). Caché por tramo y fila de 1 petición/segundo (política de los servidores demo).
- **Servidores**: `driving` → `router.project-osrm.org` (demo oficial, solo calcula rutas en coche); `foot` → `routing.openstreetmap.de/routed-foot` (FOSSGIS). Cámbialos con las variables `VITE_OSRM_DRIVING_URL` y `VITE_OSRM_FOOT_URL` (p. ej. un OSRM propio si el uso crece).
- **Privacidad**: solo se envían la parada, el destino y los puntos tocados al dibujar. La ubicación GPS nunca se envía; la caminata inicial se dibuja en línea recta.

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
