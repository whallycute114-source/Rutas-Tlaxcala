-- =============================================================================
-- 006_rutas_sin_verificar.sql
-- Rutas importadas desde la captura comunitaria (Excel → scripts/excel-a-sql)
-- entran como "sin verificar" y se verifican solas con los votos de la app.
-- Ejecutar DESPUÉS de 001–005 (SQL Editor → New query → pegar el archivo
-- COMPLETO → Run, sin seleccionar texto).
--
-- Regla automática (votos "¿Esta ruta existe y pasa por aquí?"):
--   * 5 "Sí" de usuarios distintos (sin reputación castigada)  → 'verified'
--   * 3 "Reportar error" y más errores que confirmaciones      → 'disputed'
--     (las rutas en disputa no se usan en el planificador)
-- =============================================================================

alter table public.routes
  add column if not exists verification_status text not null default 'verified'
    check (verification_status in ('verified', 'unverified', 'disputed'));
-- De dónde salió el dato (p. ej. "Captura comunitaria: 3 fuentes independientes, nov 2026").
alter table public.routes add column if not exists source_note text check (char_length(source_note) <= 500);

-- Vista: mismas columnas que en 005 + las nuevas al final.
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
  r.allows_bulky_cargo, r.allows_pets, r.accessible,
  r.verification_status, r.source_note
from public.routes r
left join public.transport_operators o on o.id = r.operator_id;

grant select on public.routes_public to anon, authenticated;

/** Recalcula el estado de verificación de una ruta con sus votos. */
create or replace function public.route_votes_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text := coalesce(new.target_key, old.target_key);
  v_type text := coalesce(new.target_type, old.target_type);
  v_route bigint;
  v_status text;
  v_yes integer;
  v_no integer;
begin
  if v_type <> 'route' or v_key !~ '^[0-9]+$' then return null; end if;
  v_route := v_key::bigint;
  select verification_status into v_status from public.routes where id = v_route for update;
  if not found or v_status = 'verified' then return null; end if;   -- las verificadas no se degradan solas

  select
    count(*) filter (where iv.is_correct),
    count(*) filter (where not iv.is_correct)
  into v_yes, v_no
  from public.info_votes iv
  left join public.user_reputation ur on ur.user_id = iv.user_id
  where iv.target_type = 'route' and iv.target_key = v_key
    and coalesce(ur.trust_score, 0) > public.trust_floor();

  if v_yes >= 5 and v_yes > v_no then
    update public.routes set verification_status = 'verified' where id = v_route;
  elsif v_no >= 3 and v_no > v_yes then
    update public.routes set verification_status = 'disputed' where id = v_route;
  elsif v_status = 'disputed' then
    update public.routes set verification_status = 'unverified' where id = v_route;
  end if;
  return null;
end;
$$;
drop trigger if exists route_votes_changed on public.info_votes;
create trigger route_votes_changed after insert or update or delete on public.info_votes
  for each row execute function public.route_votes_changed();
