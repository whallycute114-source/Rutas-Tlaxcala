-- =============================================================================
-- 004_empresas_y_anuncios.sql
-- Portal para empresas de transporte (verificación y avisos oficiales) y
-- banners de negocios locales.
-- Ejecutar DESPUÉS de 001, 002 y 003 (SQL Editor → New query → pegar el
-- archivo COMPLETO → Run, sin seleccionar texto).
--
-- Seguridad:
--   * Las solicitudes de verificación (con datos de contacto) solo las ve
--     quien las envió. La aprobación es MANUAL: approve_operator_request()
--     solo se puede ejecutar desde el SQL Editor (no desde la app).
--   * Solo miembros de una empresa verificada pueden publicar avisos oficiales,
--     y solo para rutas de su empresa.
--   * Los banners solo se crean desde el panel de Supabase.
-- =============================================================================

alter table public.transport_operators add column if not exists verified_at timestamptz;

-- -----------------------------------------------------------------------------
-- Solicitudes de verificación
-- -----------------------------------------------------------------------------
do $$ begin
  create type public.request_status as enum ('pending', 'approved', 'rejected');
exception when duplicate_object then null; end $$;

create table if not exists public.operator_requests (
  id               bigint generated always as identity primary key,
  user_id          uuid references auth.users(id) on delete set null default auth.uid(),
  state_id         text not null references public.states(id),
  company_name     text not null check (char_length(company_name) between 3 and 120),
  contact_name     text not null check (char_length(contact_name) between 3 and 120),
  phone            text not null check (phone ~ '^[0-9 +()-]{8,20}$'),
  email            text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 160),
  route_ids        bigint[] not null default '{}',
  other_routes     text check (char_length(other_routes) <= 500),
  message          text check (char_length(message) <= 1000),
  consent          boolean not null check (consent),       -- aceptó el uso de sus datos para verificar
  status           public.request_status not null default 'pending',
  operator_id      bigint references public.transport_operators(id) on delete set null,
  review_note      text,
  created_at       timestamptz not null default now(),
  reviewed_at      timestamptz,
  check (cardinality(route_ids) <= 50)
);
create index if not exists operator_requests_status_idx on public.operator_requests(status, created_at);

create or replace function public.operator_requests_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión para enviar la solicitud'; end if;
  new.user_id := auth.uid();
  new.status := 'pending';
  new.operator_id := null;
  new.review_note := null;
  new.reviewed_at := null;
  new.created_at := now();
  if (select count(*) from public.operator_requests where user_id = new.user_id and status = 'pending') >= 3 then
    raise exception 'Ya tienes 3 solicitudes en revisión. Espera la respuesta del equipo.';
  end if;
  if exists (select 1 from unnest(new.route_ids) rid
             where not exists (select 1 from public.routes r where r.id = rid and r.state_id = new.state_id)) then
    raise exception 'Alguna ruta seleccionada no existe en ese estado';
  end if;
  return new;
end;
$$;
drop trigger if exists operator_requests_before_insert on public.operator_requests;
create trigger operator_requests_before_insert before insert on public.operator_requests
  for each row execute function public.operator_requests_before_insert();

-- -----------------------------------------------------------------------------
-- Miembros de cada empresa (quién puede publicar avisos)
-- -----------------------------------------------------------------------------
create table if not exists public.operator_members (
  operator_id bigint not null references public.transport_operators(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (operator_id, user_id)
);

create or replace function public.is_verified_operator_member(p_operator_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.operator_members m
    join public.transport_operators o on o.id = m.operator_id
    where m.operator_id = p_operator_id and m.user_id = auth.uid() and o.is_verified
  )
$$;
grant execute on function public.is_verified_operator_member(bigint) to authenticated;

/**
 * APROBAR una solicitud (solo desde el SQL Editor de Supabase):
 *   select public.approve_operator_request(<id_solicitud>);
 * Crea o reutiliza la empresa (por nombre), la marca como verificada, le
 * asigna las rutas indicadas y da permiso de publicar avisos al solicitante.
 * Opcional: p_operator_id para usar una empresa existente con otro nombre.
 */
create or replace function public.approve_operator_request(p_request_id bigint, p_operator_id bigint default null, p_note text default null)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.operator_requests;
  v_op bigint := p_operator_id;
begin
  select * into r from public.operator_requests where id = p_request_id for update;
  if not found then raise exception 'Solicitud % no existe', p_request_id; end if;
  if r.status <> 'pending' then raise exception 'La solicitud ya fue revisada (%)', r.status; end if;

  if v_op is null then
    select id into v_op from public.transport_operators
      where state_id = r.state_id and lower(name) = lower(r.company_name);
  end if;
  if v_op is null then
    insert into public.transport_operators (state_id, name, is_verified, verified_at, phone)
    values (r.state_id, r.company_name, true, now(), r.phone)
    returning id into v_op;
  else
    update public.transport_operators set is_verified = true, verified_at = coalesce(verified_at, now()) where id = v_op;
  end if;

  update public.routes set operator_id = v_op where id = any(r.route_ids);
  -- Las rutas de una empresa verificada dejan de ser "datos de ejemplo".
  update public.routes set is_sample_data = false where id = any(r.route_ids);

  if r.user_id is not null then
    insert into public.operator_members (operator_id, user_id) values (v_op, r.user_id) on conflict do nothing;
  end if;

  update public.operator_requests
    set status = 'approved', operator_id = v_op, reviewed_at = now(), review_note = p_note
    where id = p_request_id;
  return v_op;
end;
$$;

/** RECHAZAR:  select public.reject_operator_request(<id>, 'motivo'); */
create or replace function public.reject_operator_request(p_request_id bigint, p_note text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.operator_requests
    set status = 'rejected', reviewed_at = now(), review_note = p_note
    where id = p_request_id and status = 'pending';
$$;

-- Solo el equipo (SQL Editor / service_role) puede aprobar o rechazar.
revoke all on function public.approve_operator_request(bigint, bigint, text) from public, anon, authenticated;
revoke all on function public.reject_operator_request(bigint, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Avisos oficiales de servicio
-- -----------------------------------------------------------------------------
do $$ begin
  create type public.notice_severity as enum ('info', 'warning');
exception when duplicate_object then null; end $$;

create table if not exists public.operator_notices (
  id          bigint generated always as identity primary key,
  operator_id bigint not null references public.transport_operators(id) on delete cascade,
  route_id    bigint references public.routes(id) on delete cascade,   -- null = todas las rutas de la empresa
  title       text not null check (char_length(title) between 3 and 80),
  body        text check (char_length(body) <= 500),
  severity    public.notice_severity not null default 'info',
  starts_at   timestamptz not null default now(),
  ends_at     timestamptz not null default now() + interval '1 day',
  created_by  uuid references auth.users(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '31 days')
);
create index if not exists operator_notices_active_idx on public.operator_notices(operator_id, route_id, ends_at);

create or replace function public.operator_notices_before_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.created_by := auth.uid();
  if new.route_id is not null and not exists (
    select 1 from public.routes r where r.id = new.route_id and r.operator_id = new.operator_id) then
    raise exception 'Esa ruta no pertenece a tu empresa';
  end if;
  return new;
end;
$$;
drop trigger if exists operator_notices_before_write on public.operator_notices;
create trigger operator_notices_before_write before insert or update on public.operator_notices
  for each row execute function public.operator_notices_before_write();

-- -----------------------------------------------------------------------------
-- Banners de negocios locales (sin rastreo)
-- -----------------------------------------------------------------------------
create table if not exists public.ad_banners (
  id            bigint generated always as identity primary key,
  state_id      text references public.states(id),         -- null = todos los estados
  business_name text not null check (char_length(business_name) between 2 and 80),
  image_url     text not null check (image_url ~ '^https://'),
  link_url      text check (link_url ~ '^https://'),
  alt_text      text not null check (char_length(alt_text) between 3 and 160),
  weight        smallint not null default 1 check (weight between 1 and 100),  -- más peso = sale más seguido
  active        boolean not null default true,
  starts_at     timestamptz not null default now(),
  ends_at       timestamptz,
  created_at    timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- RLS y permisos
-- -----------------------------------------------------------------------------
alter table public.operator_requests enable row level security;
alter table public.operator_members  enable row level security;
alter table public.operator_notices  enable row level security;
alter table public.ad_banners        enable row level security;

drop policy if exists "solicitudes_propias" on public.operator_requests;
create policy "solicitudes_propias" on public.operator_requests for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists "solicitudes_crear" on public.operator_requests;
create policy "solicitudes_crear" on public.operator_requests for insert to authenticated
  with check (user_id = (select auth.uid()));

drop policy if exists "miembros_propios" on public.operator_members;
create policy "miembros_propios" on public.operator_members for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "avisos_lectura" on public.operator_notices;
create policy "avisos_lectura" on public.operator_notices for select to anon, authenticated
  using (ends_at > now() or public.is_verified_operator_member(operator_id));
drop policy if exists "avisos_crear" on public.operator_notices;
create policy "avisos_crear" on public.operator_notices for insert to authenticated
  with check (public.is_verified_operator_member(operator_id));
drop policy if exists "avisos_editar" on public.operator_notices;
create policy "avisos_editar" on public.operator_notices for update to authenticated
  using (public.is_verified_operator_member(operator_id))
  with check (public.is_verified_operator_member(operator_id));
drop policy if exists "avisos_borrar" on public.operator_notices;
create policy "avisos_borrar" on public.operator_notices for delete to authenticated
  using (public.is_verified_operator_member(operator_id));

drop policy if exists "banners_lectura" on public.ad_banners;
create policy "banners_lectura" on public.ad_banners for select to anon, authenticated
  using (active and starts_at <= now() and (ends_at is null or ends_at > now()));

grant select on public.operator_notices, public.ad_banners to anon, authenticated;
grant select, insert on public.operator_requests to authenticated;
grant select on public.operator_members to authenticated;
grant insert, update, delete on public.operator_notices to authenticated;
