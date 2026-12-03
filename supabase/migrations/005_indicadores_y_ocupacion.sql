-- =============================================================================
-- 005_indicadores_y_ocupacion.sql
-- Indicadores prácticos de la unidad (equipaje, mascotas, accesibilidad),
-- días de plaza por municipio y reportes rápidos de ocupación en tiempo real.
-- Ejecutar DESPUÉS de 001–004 (SQL Editor → New query → pegar el archivo
-- COMPLETO → Run, sin seleccionar texto).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Indicadores de la unidad (null = sin dato)
-- -----------------------------------------------------------------------------
alter table public.routes add column if not exists allows_bulky_cargo boolean;  -- bultos grandes / mandado
alter table public.routes add column if not exists allows_pets        boolean;  -- mascotas
alter table public.routes add column if not exists accessible         boolean;  -- silla de ruedas / carriola

-- Días de plaza (tianguis) por municipio: 0 = domingo … 6 = sábado.
-- ⚠️ Sin datos iniciales: llénalos con información verificada, p. ej.
--   update municipalities set market_days = '{3}' where state_id = 'tlax' and name = 'Apizaco';
alter table public.municipalities add column if not exists market_days smallint[]
  check (market_days <@ array[0,1,2,3,4,5,6]::smallint[]);

-- Vistas: mismas columnas + las nuevas al final.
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
  r.trip_duration_minutes,
  r.allows_bulky_cargo, r.allows_pets, r.accessible
from public.routes r
left join public.transport_operators o on o.id = r.operator_id;

create or replace view public.stops_public
with (security_invoker = true) as
select
  s.id, s.code, s.name, s.is_terminal, s.reference,
  extensions.st_y(s.location::extensions.geometry) as lat,
  extensions.st_x(s.location::extensions.geometry) as lng,
  coalesce(s.state_id, m.state_id) as state_id,
  m.name as municipality,
  m.market_days
from public.stops s
left join public.municipalities m on m.id = s.municipality_id;

grant select on public.routes_public, public.stops_public to anon, authenticated;

-- La comunidad puede proponer los indicadores (se aprueban con 5 votos, como los demás aportes).
alter type public.contribution_kind add value if not exists 'features';

create or replace function public.validate_contribution(c public.route_contributions)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  p jsonb := c.payload;
  pt jsonb;
  n integer;
begin
  if jsonb_typeof(p) <> 'object' then raise exception 'payload inválido'; end if;

  case c.kind
  when 'new_route' then
    if char_length(coalesce(p->>'name', '')) not between 3 and 120 then raise exception 'Nombre de ruta inválido'; end if;
    if coalesce(p->>'transport_type', '') not in ('combi', 'autobus', 'microbus', 'tren') then raise exception 'Tipo de transporte inválido'; end if;
    if char_length(coalesce(p->>'origin_name', '')) not between 2 and 120
       or char_length(coalesce(p->>'destination_name', '')) not between 2 and 120 then
      raise exception 'Faltan los nombres de los paraderos';
    end if;
    if jsonb_typeof(p->'path') <> 'array' then raise exception 'Trazado inválido'; end if;
    n := jsonb_array_length(p->'path');
    if n not between 2 and 500 then raise exception 'El trazado debe tener entre 2 y 500 puntos'; end if;
    for pt in select * from jsonb_array_elements(p->'path') loop
      if jsonb_typeof(pt) <> 'array' or jsonb_array_length(pt) <> 2
         or jsonb_typeof(pt->0) <> 'number' or jsonb_typeof(pt->1) <> 'number'
         or not public.in_mexico((pt->>0)::float8, (pt->>1)::float8) then
        raise exception 'Punto del trazado fuera de México o mal formado';
      end if;
    end loop;
    if p ? 'livery_colors' and (jsonb_typeof(p->'livery_colors') <> 'array'
        or jsonb_array_length(p->'livery_colors') > 3
        or exists (select 1 from jsonb_array_elements_text(p->'livery_colors') x where x !~ '^#[0-9A-Fa-f]{6}$')) then
      raise exception 'Colores inválidos (usa #RRGGBB, máximo 3)';
    end if;
    if char_length(coalesce(p->>'signboard_text', '')) > 60 then raise exception 'Letrero demasiado largo'; end if;

  when 'schedule' then
    if not (p ? 'first_departure' or p ? 'last_departure' or p ? 'frequency_minutes' or p ? 'trip_duration_minutes') then
      raise exception 'No hay cambios de horario';
    end if;
    if p ? 'first_departure' and not public.is_hhmm(p->>'first_departure') then raise exception 'Hora de primera salida inválida'; end if;
    if p ? 'last_departure' and not public.is_hhmm(p->>'last_departure') then raise exception 'Hora de última salida inválida'; end if;
    if p ? 'frequency_minutes' and coalesce((p->>'frequency_minutes')::numeric, 0) not between 1 and 240 then raise exception 'Frecuencia inválida'; end if;
    if p ? 'trip_duration_minutes' and coalesce((p->>'trip_duration_minutes')::numeric, 0) not between 1 and 600 then raise exception 'Duración inválida'; end if;

  when 'fare' then
    if coalesce((p->>'price_mxn')::numeric, -1) not between 0 and 1000 then raise exception 'Precio inválido'; end if;
    if (p->>'from_stop_id') is null or (p->>'to_stop_id') is null or p->>'from_stop_id' = p->>'to_stop_id' then
      raise exception 'Elige dos paradas distintas';
    end if;
    if (select count(*) from public.route_stops rs
        where rs.route_id = c.route_id and rs.stop_id in ((p->>'from_stop_id')::bigint, (p->>'to_stop_id')::bigint)) <> 2 then
      raise exception 'Las paradas no pertenecen a la ruta';
    end if;

  when 'stop_add' then
    if char_length(coalesce(p->>'name', '')) not between 2 and 120 then raise exception 'Nombre de parada inválido'; end if;
    if jsonb_typeof(p->'lng') <> 'number' or jsonb_typeof(p->'lat') <> 'number'
       or not public.in_mexico((p->>'lng')::float8, (p->>'lat')::float8) then
      raise exception 'Ubicación de parada inválida';
    end if;
    if (p->>'after_stop_id') is not null and not exists (
      select 1 from public.route_stops rs where rs.route_id = c.route_id and rs.stop_id = (p->>'after_stop_id')::bigint) then
      raise exception 'La parada de referencia no pertenece a la ruta';
    end if;
    -- Antivandalismo: la parada debe estar a menos de 3 km del trazado de la ruta.
    if not exists (
      select 1 from public.routes r
      where r.id = c.route_id and (r.path is null or extensions.st_dwithin(
        r.path,
        extensions.st_setsrid(extensions.st_makepoint((p->>'lng')::float8, (p->>'lat')::float8), 4326)::extensions.geography,
        3000))) then
      raise exception 'La parada está a más de 3 km de la ruta';
    end if;

  when 'stop_rename' then
    if char_length(coalesce(p->>'name', '')) not between 2 and 120 then raise exception 'Nombre de parada inválido'; end if;
    if not exists (select 1 from public.route_stops rs where rs.route_id = c.route_id and rs.stop_id = (p->>'stop_id')::bigint) then
      raise exception 'La parada no pertenece a la ruta';
    end if;

  when 'photo' then
    -- La foto debe estar en la carpeta del autor dentro del bucket unit-photos.
    if coalesce(p->>'storage_path', '') !~ ('^' || c.author_id::text || '/[A-Za-z0-9_-]+\.(jpg|jpeg|webp)$') then
      raise exception 'Ruta de foto inválida';
    end if;
    if not exists (select 1 from storage.objects o where o.bucket_id = 'unit-photos' and o.name = p->>'storage_path') then
      raise exception 'La foto no se encontró en el almacenamiento';
    end if;
  when 'features' then
    if not (p ? 'allows_bulky_cargo' or p ? 'allows_pets' or p ? 'accessible') then
      raise exception 'No hay cambios en las características de la unidad';
    end if;
    if exists (select 1 from jsonb_each(p) e
               where e.key in ('allows_bulky_cargo', 'allows_pets', 'accessible') and jsonb_typeof(e.value) not in ('boolean', 'null')) then
      raise exception 'Valores inválidos (usa sí, no o sin dato)';
    end if;

  end case;
end;
$$;

create or replace function public.apply_contribution(p_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.route_contributions;
  p jsonb;
  v_route bigint;
  v_a bigint;
  v_b bigint;
  v_after integer;
  v_stop bigint;
begin
  select * into c from public.route_contributions where id = p_id for update;
  if c.status <> 'pending' then return; end if;
  p := c.payload;

  case c.kind
  when 'new_route' then
    insert into public.routes (code, state_id, name, transport_type, path, status, livery_colors, signboard_text, is_sample_data)
    values (
      'com-' || c.id, c.state_id, p->>'name', (p->>'transport_type')::public.transport_type,
      (select extensions.st_makeline(array_agg(
         extensions.st_setsrid(extensions.st_makepoint((e.v->>0)::float8, (e.v->>1)::float8), 4326) order by e.ord))
       from jsonb_array_elements(p->'path') with ordinality as e(v, ord))::extensions.geography,
      'active',
      coalesce((select array_agg(x) from jsonb_array_elements_text(p->'livery_colors') x), '{}'),
      nullif(p->>'signboard_text', ''),
      false)
    returning id into v_route;
    insert into public.stops (code, state_id, name, location, is_terminal, reference)
    values ('com-' || c.id || '-a', c.state_id, p->>'origin_name',
            extensions.st_setsrid(extensions.st_makepoint((p->'path'->0->>0)::float8, (p->'path'->0->>1)::float8), 4326)::extensions.geography,
            true, 'Aporte de la comunidad')
    returning id into v_a;
    insert into public.stops (code, state_id, name, location, is_terminal, reference)
    values ('com-' || c.id || '-b', c.state_id, p->>'destination_name',
            extensions.st_setsrid(extensions.st_makepoint((p->'path'->-1->>0)::float8, (p->'path'->-1->>1)::float8), 4326)::extensions.geography,
            true, 'Aporte de la comunidad')
    returning id into v_b;
    insert into public.route_stops (route_id, stop_sequence, stop_id) values (v_route, 1, v_a), (v_route, 2, v_b);
    update public.route_contributions set applied_route_id = v_route where id = c.id;

  when 'schedule' then
    update public.routes set
      first_departure       = coalesce((p->>'first_departure')::time, first_departure),
      last_departure        = coalesce((p->>'last_departure')::time, last_departure),
      frequency_minutes     = coalesce((p->>'frequency_minutes')::numeric::smallint, frequency_minutes),
      trip_duration_minutes = coalesce((p->>'trip_duration_minutes')::numeric::smallint, trip_duration_minutes)
    where id = c.route_id;

  when 'fare' then
    insert into public.fare_segments (route_id, from_stop_id, to_stop_id, price_mxn)
    values (c.route_id, (p->>'from_stop_id')::bigint, (p->>'to_stop_id')::bigint, (p->>'price_mxn')::numeric)
    on conflict (route_id, from_stop_id, to_stop_id) do update set price_mxn = excluded.price_mxn;
    if coalesce((p->>'both_directions')::boolean, true) then
      insert into public.fare_segments (route_id, from_stop_id, to_stop_id, price_mxn)
      values (c.route_id, (p->>'to_stop_id')::bigint, (p->>'from_stop_id')::bigint, (p->>'price_mxn')::numeric)
      on conflict (route_id, from_stop_id, to_stop_id) do update set price_mxn = excluded.price_mxn;
    end if;

  when 'stop_add' then
    insert into public.stops (code, state_id, name, location, is_terminal, reference)
    values ('com-' || c.id, c.state_id, p->>'name',
            extensions.st_setsrid(extensions.st_makepoint((p->>'lng')::float8, (p->>'lat')::float8), 4326)::extensions.geography,
            coalesce((p->>'is_terminal')::boolean, false), 'Aporte de la comunidad')
    returning id into v_stop;
    select coalesce((select stop_sequence from public.route_stops
                     where route_id = c.route_id and stop_id = (p->>'after_stop_id')::bigint), 0)
      into v_after;
    -- Recorre las paradas siguientes (en dos pasos para no chocar con la llave primaria).
    update public.route_stops set stop_sequence = stop_sequence + 10000
      where route_id = c.route_id and stop_sequence > v_after;
    update public.route_stops set stop_sequence = stop_sequence - 9999
      where route_id = c.route_id and stop_sequence > 10000;
    insert into public.route_stops (route_id, stop_sequence, stop_id) values (c.route_id, v_after + 1, v_stop);

  when 'stop_rename' then
    update public.stops set name = p->>'name' where id = (p->>'stop_id')::bigint;

  when 'photo' then
    -- Se guarda la ruta dentro del bucket; la app arma la URL pública.
    update public.routes set vehicle_image_url = p->>'storage_path', vehicle_image_approved = true
    where id = c.route_id;
  when 'features' then
    update public.routes set
      allows_bulky_cargo = case when p ? 'allows_bulky_cargo' then (p->>'allows_bulky_cargo')::boolean else allows_bulky_cargo end,
      allows_pets        = case when p ? 'allows_pets'        then (p->>'allows_pets')::boolean        else allows_pets end,
      accessible         = case when p ? 'accessible'         then (p->>'accessible')::boolean         else accessible end
    where id = c.route_id;
  end case;
end;
$$;
revoke all on function public.apply_contribution(bigint) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Ocupación: "Va llena / Hay lugar / Acaba de salir de base"
-- -----------------------------------------------------------------------------
do $$ begin
  create type public.occupancy_status as enum ('full', 'space', 'departed');
exception when duplicate_object then null; end $$;

create table if not exists public.route_occupancy_reports (
  id          bigint generated always as identity primary key,
  route_id    bigint not null references public.routes(id) on delete cascade,
  stop_id     bigint references public.stops(id) on delete set null,   -- dónde la vio pasar (opcional)
  status      public.occupancy_status not null,
  reporter_id uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists occupancy_route_idx on public.route_occupancy_reports(route_id, created_at desc);

create or replace function public.occupancy_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión para reportar'; end if;
  new.reporter_id := auth.uid();
  new.created_at := now();
  if new.stop_id is not null and not exists (
    select 1 from public.route_stops rs where rs.route_id = new.route_id and rs.stop_id = new.stop_id) then
    raise exception 'La parada no pertenece a la ruta';
  end if;
  -- Un reporte por usuario y ruta cada 3 minutos.
  if exists (select 1 from public.route_occupancy_reports
             where reporter_id = new.reporter_id and route_id = new.route_id
               and created_at > now() - interval '3 minutes') then
    raise exception 'Ya reportaste esta ruta hace un momento';
  end if;
  return new;
end;
$$;
drop trigger if exists occupancy_before_insert on public.route_occupancy_reports;
create trigger occupancy_before_insert before insert on public.route_occupancy_reports
  for each row execute function public.occupancy_before_insert();

alter table public.route_occupancy_reports enable row level security;
drop policy if exists "ocupacion_lectura" on public.route_occupancy_reports;
create policy "ocupacion_lectura" on public.route_occupancy_reports for select to anon, authenticated
  using (created_at > now() - interval '30 minutes');
drop policy if exists "ocupacion_crear" on public.route_occupancy_reports;
create policy "ocupacion_crear" on public.route_occupancy_reports for insert to authenticated
  with check (reporter_id = (select auth.uid()));
grant select on public.route_occupancy_reports to anon, authenticated;
grant insert on public.route_occupancy_reports to authenticated;

-- Tiempo real
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'route_occupancy_reports') then
    execute 'alter publication supabase_realtime add table public.route_occupancy_reports';
  end if;
end $$;

-- Limpieza diaria de reportes viejos (si pg_cron está activo).
do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'borrar-ocupacion-vieja';
  perform cron.schedule('borrar-ocupacion-vieja', '17 4 * * *',
    $job$delete from public.route_occupancy_reports where created_at < now() - interval '1 day'$job$);
exception when others then
  raise notice 'pg_cron no disponible (%): los reportes viejos dejan de verse a los 30 min, pero no se borran.', sqlerrm;
end $$;
