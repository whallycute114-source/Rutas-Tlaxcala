-- =============================================================================
-- 001_esquema_transporte.sql
-- Estructura de datos de Rutas MX (Supabase + PostGIS).
--
-- Ejecutar completo en: Supabase → SQL Editor (o `supabase db push`).
-- Es idempotente en lo posible (IF NOT EXISTS / ON CONFLICT), pero está pensada
-- para correrse una sola vez sobre una base nueva.
--
-- Seguridad:
--   * RLS activado en todas las tablas: lectura pública (anon), escritura solo
--     con service_role (panel de Supabase / backend). No hay políticas de
--     escritura para anon ni authenticated.
--   * Bucket `unit-photos`: lectura pública; subir/editar/borrar solo usuarios
--     autenticados.
-- =============================================================================

create extension if not exists postgis with schema extensions;

-- -----------------------------------------------------------------------------
-- Tipos
-- -----------------------------------------------------------------------------
do $$ begin
  create type public.transport_type as enum ('combi', 'autobus', 'microbus', 'tren');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.route_status as enum ('active', 'suspended', 'delayed');
exception when duplicate_object then null; end $$;

-- -----------------------------------------------------------------------------
-- Utilidad: updated_at automático
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. Estados, municipios y empresas transportistas
-- -----------------------------------------------------------------------------
create table if not exists public.states (
  id          text primary key,                       -- código corto usado por la app: 'tlax', 'pue', ...
  name        text not null unique,
  inegi_code  char(2) unique,                         -- clave INEGI de la entidad (Tlaxcala = '29')
  center      extensions.geography(Point, 4326),      -- para centrar el mapa
  default_zoom smallint not null default 11,
  is_available boolean not null default false,        -- true cuando ya hay rutas publicadas
  created_at  timestamptz not null default now()
);

create table if not exists public.municipalities (
  id          bigint generated always as identity primary key,
  state_id    text not null references public.states(id) on delete cascade,
  name        text not null,
  inegi_code  char(3),                                -- clave municipal INEGI (opcional)
  created_at  timestamptz not null default now(),
  unique (state_id, name)
);
create index if not exists municipalities_state_idx on public.municipalities(state_id);

create table if not exists public.transport_operators (
  id          bigint generated always as identity primary key,
  state_id    text not null references public.states(id) on delete restrict,
  name        text not null,
  is_verified boolean not null default false,         -- empresa verificada por el equipo
  slogan      text,                                   -- lema promocional
  priority    smallint not null default 0,            -- mayor = aparece primero
  phone       text,
  website_url text,
  logo_url    text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (state_id, name)
);
create index if not exists operators_priority_idx on public.transport_operators(state_id, priority desc);
drop trigger if exists operators_updated_at on public.transport_operators;
create trigger operators_updated_at before update on public.transport_operators
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 2. Rutas
-- -----------------------------------------------------------------------------
create table if not exists public.routes (
  id                 bigint generated always as identity primary key,
  code               text not null unique,            -- identificador estable, p. ej. 'tlax-centro-chiau-apiz'
  state_id           text not null references public.states(id) on delete restrict,
  operator_id        bigint references public.transport_operators(id) on delete set null,
  name               text not null,
  transport_type     public.transport_type not null,
  path               extensions.geography(LineString, 4326),  -- trazado en el mapa
  frequency_minutes  smallint check (frequency_minutes > 0),  -- cada cuántos minutos pasa
  first_departure    time,                                   -- primera salida
  last_departure     time,                                   -- última salida
  status             public.route_status not null default 'active',
  vehicle_image_url  text,                                   -- foto de la unidad (bucket unit-photos)
  livery_colors      text[] not null default '{}',           -- cromática, p. ej. {'#FFFFFF','#0F766E'}
  signboard_text     text,                                   -- letrero del parabrisas
  is_sample_data     boolean not null default false,         -- true = dato de ejemplo, no verificado
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint livery_colors_hex check (
    cardinality(livery_colors) = 0 or
    array_to_string(livery_colors, ',') ~ '^(#[0-9A-Fa-f]{6})(,#[0-9A-Fa-f]{6})*$'
  )
);
create index if not exists routes_state_type_idx on public.routes(state_id, transport_type);
create index if not exists routes_path_gix on public.routes using gist(path);
drop trigger if exists routes_updated_at on public.routes;
create trigger routes_updated_at before update on public.routes
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- 3. Paradas, orden de paradas por ruta y tarifas por tramo
-- -----------------------------------------------------------------------------
create table if not exists public.stops (
  id              bigint generated always as identity primary key,
  code            text not null unique,               -- identificador estable
  municipality_id bigint references public.municipalities(id) on delete set null,
  name            text not null,
  location        extensions.geography(Point, 4326) not null,
  is_terminal     boolean not null default false,     -- base / paradero principal
  reference       text,                               -- "frente al mercado", etc.
  created_at      timestamptz not null default now()
);
create index if not exists stops_location_gix on public.stops using gist(location);

create table if not exists public.route_stops (
  route_id      bigint not null references public.routes(id) on delete cascade,
  stop_sequence smallint not null check (stop_sequence > 0),
  stop_id       bigint not null references public.stops(id) on delete restrict,
  primary key (route_id, stop_sequence),
  -- Una parada aparece una vez por ruta (permite la FK compuesta de fare_segments).
  -- Si en el futuro hay rutas circulares que repiten parada, modelar cada sentido como ruta aparte.
  unique (route_id, stop_id)
);
create index if not exists route_stops_stop_idx on public.route_stops(stop_id);

create table if not exists public.fare_segments (
  id            bigint generated always as identity primary key,
  route_id      bigint not null,
  from_stop_id  bigint not null,
  to_stop_id    bigint not null,
  price_mxn     numeric(8,2) not null check (price_mxn >= 0),
  updated_at    timestamptz not null default now(),
  check (from_stop_id <> to_stop_id),
  unique (route_id, from_stop_id, to_stop_id),
  -- Garantiza que ambas paradas pertenecen a la ruta.
  foreign key (route_id, from_stop_id) references public.route_stops(route_id, stop_id) on delete cascade,
  foreign key (route_id, to_stop_id)   references public.route_stops(route_id, stop_id) on delete cascade
);
drop trigger if exists fare_segments_updated_at on public.fare_segments;
create trigger fare_segments_updated_at before update on public.fare_segments
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Vista para la app: rutas con trazado en GeoJSON (PostgREST no serializa
-- geography como GeoJSON por defecto).
-- -----------------------------------------------------------------------------
create or replace view public.routes_public
with (security_invoker = true) as
select
  r.id, r.code, r.state_id, r.name, r.transport_type, r.status,
  r.frequency_minutes, r.first_departure, r.last_departure,
  r.vehicle_image_url, r.livery_colors, r.signboard_text, r.is_sample_data,
  extensions.st_asgeojson(r.path)::jsonb as path_geojson,
  o.id as operator_id, o.name as operator_name, o.is_verified as operator_verified,
  o.slogan as operator_slogan, coalesce(o.priority, 0) as operator_priority
from public.routes r
left join public.transport_operators o on o.id = r.operator_id;

-- -----------------------------------------------------------------------------
-- 4. Paradas más cercanas a un punto
-- -----------------------------------------------------------------------------
-- Devuelve las paradas dentro de `radius_meters` ordenadas por distancia exacta
-- (geodésica, en metros). `max_results` es opcional (por defecto 20).
--
-- PRIVACIDAD: llamar a esta función envía el punto al servidor. Úsala con
-- puntos elegidos en el mapa o destinos; para la ubicación GPS del usuario
-- conviene calcular la cercanía en el navegador.
create or replace function public.find_nearest_stops(
  target_lat    double precision,
  target_lng    double precision,
  radius_meters double precision default 500,
  max_results   integer default 20
)
returns table (
  stop_id     bigint,
  code        text,
  name        text,
  is_terminal boolean,
  lat         double precision,
  lng         double precision,
  distance_m  double precision,
  route_ids   bigint[]
)
language sql
stable
security invoker
set search_path = ''
as $$
  with target as (
    select extensions.st_setsrid(extensions.st_makepoint(target_lng, target_lat), 4326)::extensions.geography as g
  )
  select
    s.id, s.code, s.name, s.is_terminal,
    extensions.st_y(s.location::extensions.geometry),
    extensions.st_x(s.location::extensions.geometry),
    round(extensions.st_distance(s.location, t.g)::numeric, 1)::double precision,
    coalesce(array(select rs.route_id from public.route_stops rs where rs.stop_id = s.id order by rs.route_id), '{}')
  from public.stops s, target t
  where target_lat between -90 and 90
    and target_lng between -180 and 180
    and extensions.st_dwithin(s.location, t.g, least(greatest(radius_meters, 0), 50000))
  order by extensions.st_distance(s.location, t.g), s.id
  limit least(greatest(max_results, 1), 100);
$$;

grant execute on function public.find_nearest_stops(double precision, double precision, double precision, integer)
  to anon, authenticated;

-- -----------------------------------------------------------------------------
-- RLS: lectura pública, escritura solo service_role
-- -----------------------------------------------------------------------------
alter table public.states              enable row level security;
alter table public.municipalities      enable row level security;
alter table public.transport_operators enable row level security;
alter table public.routes              enable row level security;
alter table public.stops               enable row level security;
alter table public.route_stops         enable row level security;
alter table public.fare_segments       enable row level security;

do $$
declare t text;
begin
  foreach t in array array['states','municipalities','transport_operators','routes','stops','route_stops','fare_segments']
  loop
    execute format('drop policy if exists "lectura_publica" on public.%I', t);
    execute format('create policy "lectura_publica" on public.%I for select to anon, authenticated using (true)', t);
  end loop;
end $$;

-- Permisos explícitos (no depender de los privilegios por defecto del proyecto).
grant usage on schema public, extensions to anon, authenticated;
grant select on public.states, public.municipalities, public.transport_operators, public.routes,
                public.stops, public.route_stops, public.fare_segments, public.routes_public
  to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Storage: bucket de fotos de unidades
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('unit-photos', 'unit-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "unit_photos_lectura" on storage.objects;
create policy "unit_photos_lectura" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'unit-photos');

drop policy if exists "unit_photos_subir" on storage.objects;
create policy "unit_photos_subir" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'unit-photos');

-- Solo quien subió la foto puede reemplazarla o borrarla.
drop policy if exists "unit_photos_editar" on storage.objects;
create policy "unit_photos_editar" on storage.objects
  for update to authenticated
  using (bucket_id = 'unit-photos' and owner_id = (select auth.uid()::text))
  with check (bucket_id = 'unit-photos');

drop policy if exists "unit_photos_borrar" on storage.objects;
create policy "unit_photos_borrar" on storage.objects
  for delete to authenticated
  using (bucket_id = 'unit-photos' and owner_id = (select auth.uid()::text));

-- =============================================================================
-- 6. DATOS DE EJEMPLO — Tlaxcala
-- =============================================================================
-- ⚠️  IMPORTANTE: Los nombres de las rutas y municipios son reales, pero
--     coordenadas (aprox. al centro de cada cabecera), horarios, frecuencias,
--     tarifas, colores, letreros y empresa son ILUSTRATIVOS y NO están
--     verificados. Todas las rutas quedan con is_sample_data = true.
--     Sustituir con levantamiento en campo antes de publicar.
--     Para borrarlos:  delete from public.routes where is_sample_data;
-- -----------------------------------------------------------------------------

insert into public.states (id, name, inegi_code, center, default_zoom, is_available) values
  ('tlax', 'Tlaxcala', '29', 'SRID=4326;POINT(-98.2375 19.3181)', 11, true)
on conflict (id) do nothing;

insert into public.municipalities (state_id, name) values
  ('tlax', 'Tlaxcala'),
  ('tlax', 'Chiautempan'),
  ('tlax', 'Apizaco'),
  ('tlax', 'Huamantla'),
  ('tlax', 'Zacatelco')
on conflict (state_id, name) do nothing;

insert into public.transport_operators (state_id, name, is_verified, slogan, priority) values
  ('tlax', 'Operador de ejemplo (por confirmar)', false, null, 0)
on conflict (state_id, name) do nothing;

-- Paradas (lon lat). Terminales = paraderos/bases principales.
insert into public.stops (code, municipality_id, name, location, is_terminal, reference)
select v.code, m.id, v.name, ('SRID=4326;POINT(' || v.lng || ' ' || v.lat || ')')::extensions.geography, v.is_terminal, v.reference
from (values
  ('tlax-centro',  'Tlaxcala',    'Tlaxcala Centro',   -98.2375, 19.3181, true,  'Paradero de ejemplo; ubicación por verificar'),
  ('chiau-centro', 'Chiautempan', 'Chiautempan Centro',-98.1897, 19.3133, false, 'Ubicación aproximada'),
  ('apiz-centro',  'Apizaco',     'Apizaco Centro',    -98.1406, 19.4133, true,  'Paradero de ejemplo; ubicación por verificar'),
  ('huam-centro',  'Huamantla',   'Huamantla Centro',  -97.9228, 19.3133, true,  'Paradero de ejemplo; ubicación por verificar'),
  ('zaca-centro',  'Zacatelco',   'Zacatelco Centro',  -98.2397, 19.2158, true,  'Paradero de ejemplo; ubicación por verificar')
) as v(code, municipality, name, lng, lat, is_terminal, reference)
join public.municipalities m on m.state_id = 'tlax' and m.name = v.municipality
on conflict (code) do nothing;

-- Rutas
insert into public.routes (code, state_id, operator_id, name, transport_type,
                           frequency_minutes, first_departure, last_departure, status,
                           livery_colors, signboard_text, is_sample_data)
select v.code, 'tlax', o.id, v.name, v.ttype::public.transport_type,
       v.freq, v.first_dep::time, v.last_dep::time, 'active',
       v.colors, v.signboard, true
from (values
  ('tlax-centro-chiau-apiz', 'Tlaxcala Centro - Chiautempan - Apizaco', 'combi',    10, '05:30', '21:30',
     array['#FFFFFF','#0F766E'], 'TLAXCALA · CHIAUTEMPAN · APIZACO'),
  ('huam-apiz',              'Huamantla - Apizaco',                     'autobus',  15, '05:00', '21:00',
     array['#FFFFFF','#1D4ED8'], 'HUAMANTLA · APIZACO'),
  ('zaca-tlax-centro',       'Zacatelco - Tlaxcala Centro',             'microbus', 12, '05:45', '21:15',
     array['#FDE68A','#B91C1C'], 'ZACATELCO · TLAXCALA CENTRO')
) as v(code, name, ttype, freq, first_dep, last_dep, colors, signboard)
cross join lateral (
  select id from public.transport_operators
  where state_id = 'tlax' and name = 'Operador de ejemplo (por confirmar)'
) o
on conflict (code) do nothing;

-- Orden de paradas
insert into public.route_stops (route_id, stop_sequence, stop_id)
select r.id, v.seq, s.id
from (values
  ('tlax-centro-chiau-apiz', 1, 'tlax-centro'),
  ('tlax-centro-chiau-apiz', 2, 'chiau-centro'),
  ('tlax-centro-chiau-apiz', 3, 'apiz-centro'),
  ('huam-apiz',              1, 'huam-centro'),
  ('huam-apiz',              2, 'apiz-centro'),
  ('zaca-tlax-centro',       1, 'zaca-centro'),
  ('zaca-tlax-centro',       2, 'tlax-centro')
) as v(route_code, seq, stop_code)
join public.routes r on r.code = v.route_code
join public.stops  s on s.code = v.stop_code
on conflict do nothing;

-- Trazado provisional: líneas rectas entre paradas en orden.
-- Reemplazar por el recorrido real por calles (GPX/GeoJSON levantado en campo).
update public.routes r
set path = sub.line
from (
  select rs.route_id,
         extensions.st_makeline(s.location::extensions.geometry order by rs.stop_sequence)::extensions.geography as line
  from public.route_stops rs
  join public.stops s on s.id = rs.stop_id
  group by rs.route_id
) sub
where sub.route_id = r.id and r.is_sample_data and r.path is null;

-- Tarifas por tramo (ambos sentidos, mismo precio). Valores ILUSTRATIVOS.
insert into public.fare_segments (route_id, from_stop_id, to_stop_id, price_mxn)
select r.id, dir.f, dir.t, v.price
from (values
  ('tlax-centro-chiau-apiz', 'tlax-centro',  'chiau-centro', 10.00),
  ('tlax-centro-chiau-apiz', 'chiau-centro', 'apiz-centro',  14.00),
  ('tlax-centro-chiau-apiz', 'tlax-centro',  'apiz-centro',  18.00),
  ('huam-apiz',              'huam-centro',  'apiz-centro',  22.00),
  ('zaca-tlax-centro',       'zaca-centro',  'tlax-centro',  14.00)
) as v(route_code, from_code, to_code, price)
join public.routes r on r.code = v.route_code
join public.stops  a on a.code = v.from_code
join public.stops  b on b.code = v.to_code
cross join lateral (values (a.id, b.id), (b.id, a.id)) as dir(f, t)
on conflict do nothing;
