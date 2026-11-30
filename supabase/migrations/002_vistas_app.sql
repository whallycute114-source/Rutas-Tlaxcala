-- =============================================================================
-- 002_vistas_app.sql
-- Ajustes para que la app dibuje rutas, paradas y la Tarjeta de la Unidad.
-- Ejecutar DESPUÉS de 001_esquema_transporte.sql (SQL Editor → New query →
-- pegar el archivo completo → Run, sin seleccionar texto).
-- =============================================================================

-- Duración aproximada de un recorrido completo (para estimar la hora de llegada).
alter table public.routes
  add column if not exists trip_duration_minutes smallint check (trip_duration_minutes > 0);

-- La foto solo se muestra al público cuando el equipo la aprueba.
alter table public.routes
  add column if not exists vehicle_image_approved boolean not null default false;

-- Vista de rutas: misma estructura que en 001 + columnas nuevas al final.
-- vehicle_image_url solo sale si la foto está aprobada.
create or replace view public.routes_public
with (security_invoker = true) as
select
  r.id, r.code, r.state_id, r.name, r.transport_type, r.status,
  r.frequency_minutes, r.first_departure, r.last_departure,
  case when r.vehicle_image_approved then r.vehicle_image_url end as vehicle_image_url,
  r.livery_colors, r.signboard_text, r.is_sample_data,
  extensions.st_asgeojson(r.path)::jsonb as path_geojson,
  o.id as operator_id, o.name as operator_name, o.is_verified as operator_verified,
  o.slogan as operator_slogan, coalesce(o.priority, 0) as operator_priority,
  r.trip_duration_minutes
from public.routes r
left join public.transport_operators o on o.id = r.operator_id;

-- Paradas con latitud/longitud legibles (PostgREST devuelve geography en binario).
create or replace view public.stops_public
with (security_invoker = true) as
select
  s.id, s.code, s.name, s.is_terminal, s.reference,
  extensions.st_y(s.location::extensions.geometry) as lat,
  extensions.st_x(s.location::extensions.geometry) as lng,
  m.state_id,
  m.name as municipality
from public.stops s
left join public.municipalities m on m.id = s.municipality_id;

grant select on public.routes_public, public.stops_public to anon, authenticated;

-- Duraciones ILUSTRATIVAS para las rutas de ejemplo (sin verificar).
update public.routes r
set trip_duration_minutes = v.mins
from (values
  ('tlax-centro-chiau-apiz', 45),
  ('huam-apiz',              40),
  ('zaca-tlax-centro',       35)
) as v(code, mins)
where r.code = v.code and r.is_sample_data and r.trip_duration_minutes is null;
