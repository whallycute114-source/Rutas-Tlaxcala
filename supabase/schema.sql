-- Esquema mínimo sugerido. Ejecutar en el SQL Editor de Supabase.
create table if not exists public.routes (
  id uuid primary key default gen_random_uuid(),
  state_id text not null,                -- 'tlax', 'pue', ...
  transport_type text not null check (transport_type in ('combi','autobus','microbus','tren')),
  name text not null,
  color text,
  geometry jsonb,                        -- GeoJSON LineString del recorrido
  created_at timestamptz default now()
);

alter table public.routes enable row level security;

-- Lectura pública (anon); escritura solo desde el panel o service_role.
create policy "routes_read" on public.routes for select using (true);
