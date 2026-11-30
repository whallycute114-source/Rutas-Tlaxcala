-- =============================================================================
-- 003_aportes_votos_alertas.sql
-- Aportes de la comunidad, votos de confianza, reputación y alertas en tiempo real.
-- Ejecutar DESPUÉS de 001 y 002 (SQL Editor → New query → pegar completo → Run,
-- sin seleccionar texto).
--
-- Reglas de seguridad:
--   * Leer: cualquiera. Aportar, votar y reportar: solo usuarios con sesión.
--   * Los aportes NO tocan los datos oficiales hasta que se aprueban.
--   * Aprobación automática: 5 votos "Sí" de usuarios distintos (no el autor,
--     sin reputación castigada). Rechazo automático: 3 "Reportar error" y más
--     reportes que confirmaciones.
--   * Todo cambio a datos oficiales pasa por funciones SECURITY DEFINER que
--     validan el contenido; los usuarios no pueden escribir en las tablas oficiales.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Ajuste: paradas con estado propio (las rutas nuevas de la comunidad crean
-- paradas sin municipio).
-- -----------------------------------------------------------------------------
alter table public.stops add column if not exists state_id text references public.states(id);
update public.stops s set state_id = m.state_id
from public.municipalities m
where m.id = s.municipality_id and s.state_id is null;

create or replace view public.stops_public
with (security_invoker = true) as
select
  s.id, s.code, s.name, s.is_terminal, s.reference,
  extensions.st_y(s.location::extensions.geometry) as lat,
  extensions.st_x(s.location::extensions.geometry) as lng,
  coalesce(s.state_id, m.state_id) as state_id,
  m.name as municipality
from public.stops s
left join public.municipalities m on m.id = s.municipality_id;

-- -----------------------------------------------------------------------------
-- Tipos
-- -----------------------------------------------------------------------------
do $$ begin
  create type public.contribution_kind as enum ('new_route', 'schedule', 'fare', 'stop_add', 'stop_rename', 'photo');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.contribution_status as enum ('pending', 'approved', 'rejected');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.alert_type as enum ('not_operating', 'accident_blockage', 'heavy_traffic', 'detour');
exception when duplicate_object then null; end $$;

-- -----------------------------------------------------------------------------
-- Reputación (trust_score)
-- -----------------------------------------------------------------------------
create table if not exists public.user_reputation (
  user_id         uuid primary key references auth.users(id) on delete cascade,
  trust_score     integer not null default 0,
  approved_count  integer not null default 0,   -- aportes propios aprobados
  rejected_count  integer not null default 0,   -- aportes propios rechazados
  votes_cast      integer not null default 0,
  updated_at      timestamptz not null default now()
);

-- Debajo de este puntaje los votos no cuentan para aprobar/rechazar.
create or replace function public.trust_floor() returns integer
language sql immutable set search_path = '' as $$ select -20 $$;

create or replace function public.bump_reputation(
  p_user uuid, p_delta integer, p_approved integer default 0, p_rejected integer default 0, p_votes integer default 0
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.user_reputation (user_id, trust_score, approved_count, rejected_count, votes_cast)
  values (p_user, p_delta, p_approved, p_rejected, p_votes)
  on conflict (user_id) do update set
    trust_score    = public.user_reputation.trust_score + excluded.trust_score,
    approved_count = public.user_reputation.approved_count + excluded.approved_count,
    rejected_count = public.user_reputation.rejected_count + excluded.rejected_count,
    votes_cast     = public.user_reputation.votes_cast + excluded.votes_cast,
    updated_at     = now();
$$;
revoke all on function public.bump_reputation(uuid, integer, integer, integer, integer) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 1. Aportes (pendientes de verificación)
-- -----------------------------------------------------------------------------
create table if not exists public.route_contributions (
  id               bigint generated always as identity primary key,
  author_id        uuid references auth.users(id) on delete set null default auth.uid(),
  state_id         text not null references public.states(id),
  route_id         bigint references public.routes(id) on delete cascade,  -- null en 'new_route'
  kind             public.contribution_kind not null,
  payload          jsonb not null,
  note             text check (char_length(note) <= 500),
  status           public.contribution_status not null default 'pending',
  yes_count        integer not null default 0,
  no_count         integer not null default 0,
  applied_route_id bigint,               -- ruta creada al aprobar 'new_route'
  created_at       timestamptz not null default now(),
  resolved_at      timestamptz,
  check ((kind = 'new_route') = (route_id is null))
);
create index if not exists contributions_route_idx on public.route_contributions(route_id, status);
create index if not exists contributions_state_idx on public.route_contributions(state_id, status);
create index if not exists contributions_author_idx on public.route_contributions(author_id, created_at);

create table if not exists public.contribution_votes (
  contribution_id bigint not null references public.route_contributions(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade default auth.uid(),
  is_correct      boolean not null,
  comment         text check (char_length(comment) <= 300),
  created_at      timestamptz not null default now(),
  primary key (contribution_id, user_id)
);

-- Utilidades de validación -----------------------------------------------------
create or replace function public.is_hhmm(t text) returns boolean
language sql immutable set search_path = '' as $$
  select t ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
$$;

create or replace function public.in_mexico(lng double precision, lat double precision) returns boolean
language sql immutable set search_path = '' as $$
  select lng between -118.5 and -86.5 and lat between 14.3 and 32.8
$$;

/** Valida el contenido de un aporte; lanza error si algo no cuadra. */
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
  end case;
end;
$$;

/** Antes de insertar: fija autor/estado y valida. */
create or replace function public.contributions_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión para aportar'; end if;
  new.author_id := auth.uid();
  new.status := 'pending';
  new.yes_count := 0;
  new.no_count := 0;
  new.applied_route_id := null;
  new.resolved_at := null;
  new.created_at := now();
  if new.route_id is not null then
    select r.state_id into new.state_id from public.routes r where r.id = new.route_id;
  end if;
  -- Límite: 20 aportes por usuario cada 24 h.
  if (select count(*) from public.route_contributions
      where author_id = new.author_id and created_at > now() - interval '24 hours') >= 20 then
    raise exception 'Llegaste al límite de 20 aportes por día';
  end if;
  perform public.validate_contribution(new);
  return new;
end;
$$;
drop trigger if exists contributions_before_insert on public.route_contributions;
create trigger contributions_before_insert before insert on public.route_contributions
  for each row execute function public.contributions_before_insert();

/** Aplica un aporte aprobado a los datos oficiales. */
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
  end case;
end;
$$;
revoke all on function public.apply_contribution(bigint) from public, anon, authenticated;

/** Recalcula votos y aprueba/rechaza automáticamente. */
create or replace function public.contribution_votes_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint := coalesce(new.contribution_id, old.contribution_id);
  c public.route_contributions;
  v_yes integer;
  v_no integer;
  v record;
begin
  select * into c from public.route_contributions where id = v_id for update;
  if not found or c.status <> 'pending' then return null; end if;

  -- Solo cuentan votos de usuarios distintos al autor y sin reputación castigada.
  select
    count(*) filter (where cv.is_correct),
    count(*) filter (where not cv.is_correct)
  into v_yes, v_no
  from public.contribution_votes cv
  left join public.user_reputation ur on ur.user_id = cv.user_id
  where cv.contribution_id = v_id
    and cv.user_id is distinct from c.author_id
    and coalesce(ur.trust_score, 0) > public.trust_floor();

  update public.route_contributions set yes_count = v_yes, no_count = v_no where id = v_id;

  if v_yes >= 5 then
    perform public.apply_contribution(v_id);
    update public.route_contributions set status = 'approved', resolved_at = now() where id = v_id;
    if c.author_id is not null then perform public.bump_reputation(c.author_id, 10, 1, 0, 0); end if;
    for v in select user_id, is_correct from public.contribution_votes where contribution_id = v_id loop
      perform public.bump_reputation(v.user_id, case when v.is_correct then 1 else -1 end, 0, 0, 0);
    end loop;
  elsif v_no >= 3 and v_no > v_yes then
    update public.route_contributions set status = 'rejected', resolved_at = now() where id = v_id;
    if c.author_id is not null then perform public.bump_reputation(c.author_id, -5, 0, 1, 0); end if;
    for v in select user_id, is_correct from public.contribution_votes where contribution_id = v_id loop
      perform public.bump_reputation(v.user_id, case when v.is_correct then -1 else 1 end, 0, 0, 0);
    end loop;
  end if;
  return null;
end;
$$;
drop trigger if exists contribution_votes_changed on public.contribution_votes;
create trigger contribution_votes_changed after insert or update or delete on public.contribution_votes
  for each row execute function public.contribution_votes_changed();

create or replace function public.contribution_votes_before()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión para votar'; end if;
  new.user_id := auth.uid();
  new.created_at := now();
  if tg_op = 'INSERT' then perform public.bump_reputation(new.user_id, 0, 0, 0, 1); end if;
  return new;
end;
$$;
drop trigger if exists contribution_votes_before on public.contribution_votes;
create trigger contribution_votes_before before insert or update on public.contribution_votes
  for each row execute function public.contribution_votes_before();

-- -----------------------------------------------------------------------------
-- 2. Votos sobre la información oficial (ruta, horario, tarifa, foto)
-- -----------------------------------------------------------------------------
create table if not exists public.info_votes (
  target_type text not null check (target_type in ('route', 'schedule', 'fare', 'photo')),
  target_key  text not null check (char_length(target_key) <= 60),  -- p. ej. '12' o '12:3:4' (ruta:desde:hasta)
  user_id     uuid not null references auth.users(id) on delete cascade default auth.uid(),
  is_correct  boolean not null,
  created_at  timestamptz not null default now(),
  primary key (target_type, target_key, user_id)
);

create or replace view public.info_vote_counts
with (security_invoker = true) as
select target_type, target_key,
       count(*) filter (where is_correct)     as yes_count,
       count(*) filter (where not is_correct) as no_count
from public.info_votes
group by target_type, target_key;

-- -----------------------------------------------------------------------------
-- 3. Alertas en tiempo real
-- -----------------------------------------------------------------------------
create table if not exists public.route_alerts (
  id            bigint generated always as identity primary key,
  route_id      bigint not null references public.routes(id) on delete cascade,
  alert_type    public.alert_type not null,
  reporter_id   uuid references auth.users(id) on delete set null default auth.uid(),
  note          text check (char_length(note) <= 200),
  confirmations integer not null default 1,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '2 hours'
);
create index if not exists route_alerts_active_idx on public.route_alerts(route_id, alert_type, expires_at);

create table if not exists public.route_alert_confirmations (
  alert_id   bigint not null references public.route_alerts(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (alert_id, user_id)
);

create or replace function public.route_alerts_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_existing bigint;
begin
  if auth.uid() is null then raise exception 'Inicia sesión para reportar'; end if;
  new.reporter_id := auth.uid();
  new.confirmations := 1;
  new.created_at := now();
  new.expires_at := now() + interval '2 hours';
  -- Si ya hay una alerta activa igual, se debe confirmar en lugar de duplicar.
  select id into v_existing from public.route_alerts
    where route_id = new.route_id and alert_type = new.alert_type and expires_at > now()
    limit 1;
  if v_existing is not null then
    raise exception 'ALERT_EXISTS:%', v_existing;
  end if;
  if (select count(*) from public.route_alerts
      where reporter_id = new.reporter_id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Llegaste al límite de 10 reportes por hora';
  end if;
  return new;
end;
$$;
drop trigger if exists route_alerts_before_insert on public.route_alerts;
create trigger route_alerts_before_insert before insert on public.route_alerts
  for each row execute function public.route_alerts_before_insert();

/** "El problema sigue": suma una confirmación y extiende la alerta 2 horas. */
create or replace function public.confirm_route_alert(p_alert_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_reporter uuid;
  v_count integer;
begin
  if v_uid is null then raise exception 'Inicia sesión para confirmar'; end if;
  select reporter_id into v_reporter from public.route_alerts where id = p_alert_id and expires_at > now();
  if not found then raise exception 'La alerta ya expiró'; end if;
  if v_reporter = v_uid then raise exception 'No puedes confirmar tu propio reporte'; end if;
  insert into public.route_alert_confirmations (alert_id, user_id) values (p_alert_id, v_uid)
  on conflict do nothing;
  if found then
    update public.route_alerts
      set confirmations = confirmations + 1, expires_at = now() + interval '2 hours'
      where id = p_alert_id
      returning confirmations into v_count;
  else
    select confirmations into v_count from public.route_alerts where id = p_alert_id;
  end if;
  return v_count;
end;
$$;
revoke all on function public.confirm_route_alert(bigint) from public, anon;
grant execute on function public.confirm_route_alert(bigint) to authenticated;

create or replace function public.delete_expired_route_alerts()
returns integer
language sql
security definer
set search_path = ''
as $$
  with d as (delete from public.route_alerts where expires_at <= now() returning 1)
  select count(*)::integer from d;
$$;
revoke all on function public.delete_expired_route_alerts() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- RLS y permisos
-- -----------------------------------------------------------------------------
alter table public.user_reputation           enable row level security;
alter table public.route_contributions       enable row level security;
alter table public.contribution_votes        enable row level security;
alter table public.info_votes                enable row level security;
alter table public.route_alerts              enable row level security;
alter table public.route_alert_confirmations enable row level security;

-- Lectura pública
drop policy if exists "rep_lectura" on public.user_reputation;
create policy "rep_lectura" on public.user_reputation for select to anon, authenticated using (true);

drop policy if exists "aportes_lectura" on public.route_contributions;
create policy "aportes_lectura" on public.route_contributions for select to anon, authenticated using (true);
drop policy if exists "aportes_crear" on public.route_contributions;
create policy "aportes_crear" on public.route_contributions for insert to authenticated
  with check (author_id = (select auth.uid()));
drop policy if exists "aportes_borrar_propio" on public.route_contributions;
create policy "aportes_borrar_propio" on public.route_contributions for delete to authenticated
  using (author_id = (select auth.uid()) and status = 'pending');

drop policy if exists "votos_lectura" on public.contribution_votes;
create policy "votos_lectura" on public.contribution_votes for select to anon, authenticated using (true);
drop policy if exists "votos_crear" on public.contribution_votes;
create policy "votos_crear" on public.contribution_votes for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.route_contributions c
                where c.id = contribution_id and c.status = 'pending'
                  and c.author_id is distinct from (select auth.uid())));
drop policy if exists "votos_cambiar" on public.contribution_votes;
create policy "votos_cambiar" on public.contribution_votes for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.route_contributions c where c.id = contribution_id and c.status = 'pending'));

drop policy if exists "info_votos_lectura" on public.info_votes;
create policy "info_votos_lectura" on public.info_votes for select to anon, authenticated using (true);
drop policy if exists "info_votos_crear" on public.info_votes;
create policy "info_votos_crear" on public.info_votes for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "info_votos_cambiar" on public.info_votes;
create policy "info_votos_cambiar" on public.info_votes for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "alertas_lectura" on public.route_alerts;
create policy "alertas_lectura" on public.route_alerts for select to anon, authenticated using (expires_at > now());
drop policy if exists "alertas_crear" on public.route_alerts;
create policy "alertas_crear" on public.route_alerts for insert to authenticated with check (reporter_id = (select auth.uid()));
-- route_alert_confirmations: sin políticas → solo vía confirm_route_alert().

grant select on public.user_reputation, public.route_contributions, public.contribution_votes,
                public.info_votes, public.info_vote_counts, public.route_alerts, public.stops_public
  to anon, authenticated;
grant insert, delete on public.route_contributions to authenticated;
grant insert, update on public.contribution_votes, public.info_votes to authenticated;
grant insert on public.route_alerts to authenticated;

-- Fotos: cada usuario solo sube a su propia carpeta  unit-photos/<user_id>/...
drop policy if exists "unit_photos_subir" on storage.objects;
create policy "unit_photos_subir" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'unit-photos' and (storage.foldername(name))[1] = (select auth.uid()::text));
update storage.buckets set file_size_limit = 2097152 where id = 'unit-photos';  -- 2 MB (la app reduce la foto antes)

-- -----------------------------------------------------------------------------
-- Tiempo real y limpieza automática
-- -----------------------------------------------------------------------------
-- Publicar cambios de route_alerts por Supabase Realtime.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'route_alerts') then
    execute 'alter publication supabase_realtime add table public.route_alerts';
  end if;
end $$;

-- Borrar alertas vencidas cada 5 minutos con pg_cron (si está disponible).
-- Aunque pg_cron no esté activo, las alertas vencidas dejan de verse por la política de lectura.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'borrar-alertas-vencidas';
  perform cron.schedule('borrar-alertas-vencidas', '*/5 * * * *', 'select public.delete_expired_route_alerts()');
exception when others then
  raise notice 'pg_cron no disponible (%). Actívalo en Database → Extensions y vuelve a correr este bloque.', sqlerrm;
end $$;
