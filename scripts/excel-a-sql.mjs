#!/usr/bin/env node
/**
 * Convierte la captura comunitaria (datos/captura_rutas_tlaxcala.xlsx) en un
 * archivo SQL para Supabase.
 *
 *   npm run excel-a-sql -- datos/captura_rutas_tlaxcala.xlsx
 *   npm run excel-a-sql -- archivo.xlsx --salida supabase/seeds/mi_captura.sql --estado tlax
 *   npm run excel-a-sql -- archivo.xlsx --incluir-sin-respaldo   (solo para pruebas)
 *
 * Regla: solo se exportan rutas y tarifas con ≥ 3 fuentes independientes
 * (distinto "Origen") de los últimos 12 meses; paradas con coordenadas y ≥ 1
 * fuente. Todo entra con verification_status = 'unverified' (requiere la
 * migración 006) y la app lo verifica con 5 votos de usuarios.
 */
import readExcelFile from 'read-excel-file/node'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

// ---------------------------------------------------------------------------
// Argumentos
// ---------------------------------------------------------------------------
const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith('--'))
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def
}
const includeAll = args.includes('--incluir-sin-respaldo')
const stateId = opt('estado', 'tlax')
const today = new Date()
const out = opt('salida', `supabase/seeds/captura_${stateId}_${today.toISOString().slice(0, 10)}.sql`)
if (!file) {
  console.error('Uso: npm run excel-a-sql -- <archivo.xlsx> [--salida archivo.sql] [--estado tlax] [--incluir-sin-respaldo]')
  process.exit(1)
}

const MIN_SOURCES = 3
const WINDOW_DAYS = 365
const TYPES = ['combi', 'autobus', 'microbus', 'tren']

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------
const allSheets = await readExcelFile(file) // [{ sheet, data: filas[][] }]

/** Filas de una hoja como objetos {encabezado: valor}. */
function readSheet(name) {
  const found = allSheets.find((s) => s.sheet === name)
  if (!found) throw new Error(`Falta la hoja "${name}" en el Excel.`)
  const rows = found.data
  const headers = (rows[0] ?? []).map((h) => String(h ?? '').trim())
  return rows.slice(1).map((r, i) => {
    const o = { _row: i + 2 }
    headers.forEach((h, j) => h && (o[h] = r[j] ?? null))
    return o
  })
}

const str = (v) => (v == null ? '' : String(v).trim())
const num = (v) => (v == null || v === '' ? null : Number(String(v).replace(',', '.')))
const yesNo = (v) => {
  const s = str(v).toLowerCase()
  return s === 'sí' || s === 'si' ? true : s === 'no' ? false : null
}
const isExample = (id, name) => /-0+$/.test(id) || /^ejemplo/i.test(name ?? '')

function hhmm(v) {
  if (v == null || v === '') return null
  if (v instanceof Date) return `${String(v.getUTCHours()).padStart(2, '0')}:${String(v.getUTCMinutes()).padStart(2, '0')}`
  if (typeof v === 'number') {
    const m = Math.round((v % 1) * 1440)
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
  }
  const m = /^(\d{1,2}):(\d{2})/.exec(str(v))
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return 'INVALID'
  return `${m[1].padStart(2, '0')}:${m[2]}`
}

function toDate(v) {
  if (v instanceof Date) return v
  if (typeof v === 'number') return new Date(Date.UTC(1899, 11, 30) + v * 86400000)
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(str(v))
  if (m) return new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]))
  const d = new Date(str(v))
  return isNaN(d.getTime()) ? null : d
}

const [rutas, paradas, recorridos, tarifas, fuentes] = ['Rutas', 'Paradas', 'Recorridos', 'Tarifas', 'Fuentes'].map(readSheet)

// ---------------------------------------------------------------------------
// Respaldo: fuentes independientes de los últimos 12 meses
// ---------------------------------------------------------------------------
const support = new Map() // id → Set(origen)
const anySource = new Map() // id → nº de fuentes (cualquier fecha)
for (const f of fuentes) {
  const id = str(f['ID del dato (R-/P-/T-)'])
  if (!id) continue
  anySource.set(id, (anySource.get(id) ?? 0) + 1)
  const origin = str(f['Origen (autor ORIGINAL si es copia o compartido)']).toLowerCase()
  const d = toDate(f['Fecha de publicación o visita'])
  if (!origin || !d) continue
  const age = (today - d) / 86400000
  if (age < 0 || age > WINDOW_DAYS) continue
  if (!support.has(id)) support.set(id, new Set())
  support.get(id).add(origin)
}
const sources = (id) => support.get(id)?.size ?? 0
const backed = (id) => includeAll || sources(id) >= MIN_SOURCES

// ---------------------------------------------------------------------------
// Validación
// ---------------------------------------------------------------------------
const report = []
const skip = (what, why) => report.push(`OMITIDO ${what}: ${why}`)
const ok = (what) => report.push(`INCLUIDO ${what}`)

// Paradas
const stops = new Map()
for (const p of paradas) {
  const id = str(p['ID parada'])
  const name = str(p['Nombre de la parada'])
  if (!id || isExample(id, name)) continue
  const lat = num(p['Latitud'])
  const lng = num(p['Longitud'])
  const label = `parada ${id} (${name || 'sin nombre'})`
  if (!name) { skip(label, 'falta el nombre'); continue }
  if (lat == null || lng == null || !(lat >= 14 && lat <= 33) || !(lng >= -118 && lng <= -86)) { skip(label, 'faltan coordenadas válidas'); continue }
  if (!includeAll && !(anySource.get(id) > 0)) { skip(label, 'no tiene ninguna fuente'); continue }
  stops.set(id, { id, name, municipality: str(p['Municipio']) || null, lat, lng, terminal: yesNo(p['Es base / paradero (Sí/No)']) === true, reference: str(p['Referencia (cómo encontrarla)']) || null })
}

// Recorridos
const order = new Map() // ruta → [{orden, parada}]
for (const r of recorridos) {
  const rid = str(r['ID ruta'])
  const sid = str(r['ID parada'])
  const n = num(r['Orden (1 = base de salida)'])
  if (!rid || !sid || isExample(rid) || isExample(sid)) continue
  if (!order.has(rid)) order.set(rid, [])
  order.get(rid).push({ n, sid, row: r._row })
}

// Rutas
const routes = new Map()
for (const r of rutas) {
  const id = str(r['ID ruta'])
  const name = str(r['Nombre de la ruta'])
  if (!id || isExample(id, name)) continue
  const label = `ruta ${id} (${name || 'sin nombre'})`
  const problems = []
  const type = str(r['Tipo de unidad']).toLowerCase()
  if (!name || name.length < 3) problems.push('falta el nombre')
  if (!TYPES.includes(type)) problems.push('falta el tipo de unidad (combi, autobus, microbus o tren)')
  const first = hhmm(r['Primera salida (HH:MM)'])
  const last = hhmm(r['Última salida (HH:MM)'])
  if (first === 'INVALID' || last === 'INVALID') problems.push('hora inválida (usa HH:MM)')
  const freq = num(r['Pasa cada (min)'])
  const dur = num(r['Recorrido completo (min)'])
  if (freq != null && !(freq >= 1 && freq <= 240)) problems.push('frecuencia fuera de rango')
  if (dur != null && !(dur >= 1 && dur <= 600)) problems.push('duración fuera de rango')
  const colors = str(r['Colores (#RRGGBB, separados por coma)']).split(/[,\s]+/).filter(Boolean).map((c) => c.toUpperCase())
  if (colors.length > 3 || colors.some((c) => !/^#[0-9A-F]{6}$/.test(c))) problems.push('colores inválidos (usa #RRGGBB, máximo 3)')
  if (!backed(id)) problems.push(`solo ${sources(id)} de ${MIN_SOURCES} fuentes independientes de los últimos 12 meses`)
  const seq = (order.get(id) ?? []).sort((a, b) => a.n - b.n)
  const seen = new Set()
  const validSeq = []
  for (const s of seq) {
    if (s.n == null || seen.has(s.n)) { problems.push(`orden repetido o vacío en Recorridos fila ${s.row}`); continue }
    seen.add(s.n)
    if (!stops.has(s.sid)) { problems.push(`la parada ${s.sid} (Recorridos fila ${s.row}) no es válida u omitida`); continue }
    if (validSeq.some((v) => v.sid === s.sid)) { problems.push(`la parada ${s.sid} se repite en el recorrido`); continue }
    validSeq.push(s)
  }
  if (validSeq.length < 2) problems.push('necesita al menos 2 paradas válidas en Recorridos')
  if (problems.length) { skip(label, problems.join('; ')); continue }
  routes.set(id, {
    id, name, type, operator: str(r['Empresa / línea']) || null, first, last, freq, dur, colors,
    signboard: str(r['Letrero del parabrisas']) || null,
    cargo: yesNo(r['Bultos / mandado']), pets: yesNo(r['Mascotas']), accessible: yesNo(r['Silla de ruedas / carriola']),
    stops: validSeq.map((s) => s.sid), sources: sources(id),
  })
  ok(`${label}: ${validSeq.length} paradas, ${sources(id)} fuentes independientes`)
}

// Tarifas
const fares = []
for (const t of tarifas) {
  const id = str(t['ID tarifa'])
  const rid = str(t['ID ruta'])
  if (!id || isExample(id) || isExample(rid)) continue
  const from = str(t['Sube en (ID parada)'])
  const to = str(t['Baja en (ID parada)'])
  const price = num(t['Precio (MXN)'])
  const label = `tarifa ${id} (${rid} ${from || '?'} → ${to || '?'})`
  const route = routes.get(rid)
  if (!route) { skip(label, `la ruta ${rid} no se exporta`); continue }
  if (!from || !to || from === to) { skip(label, 'faltan paradas o son la misma'); continue }
  if (!route.stops.includes(from) || !route.stops.includes(to)) { skip(label, 'alguna parada no está en el recorrido de la ruta'); continue }
  if (price == null || !(price >= 0 && price <= 1000)) { skip(label, 'precio inválido'); continue }
  if (!backed(id)) { skip(label, `solo ${sources(id)} de ${MIN_SOURCES} fuentes independientes de los últimos 12 meses`); continue }
  fares.push({ route: rid, from, to, price, both: yesNo(t['Mismo precio de regreso (Sí/No)']) !== false })
  ok(label)
}

// ---------------------------------------------------------------------------
// SQL
// ---------------------------------------------------------------------------
const q = (v) => (v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'`)
const code = (id) => `cap-${id.toLowerCase()}`
const point = (s) => `extensions.st_setsrid(extensions.st_makepoint(${s.lng}, ${s.lat}), 4326)::extensions.geography`
const usedStops = new Set([...routes.values()].flatMap((r) => r.stops))
const fecha = today.toISOString().slice(0, 10)

const sql = []
sql.push(`-- =============================================================================
-- Importación de la captura comunitaria (${file})
-- Generado el ${fecha} con scripts/excel-a-sql.mjs  — NO editar a mano.
-- Requiere las migraciones 001 a 006. Ejecutar completo en el SQL Editor.
-- Las rutas entran como 'unverified' y se verifican con 5 votos en la app.
-- Volver a importar una ruta REEMPLAZA su recorrido y sus tarifas.
-- ${includeAll ? '⚠️ GENERADO CON --incluir-sin-respaldo: NO usar en producción.' : `Regla: ≥ ${MIN_SOURCES} fuentes independientes en los últimos 12 meses.`}
--
${report.map((l) => `-- ${l}`).join('\n') || '-- (sin datos)'}
-- =============================================================================

do $$
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'routes' and column_name = 'verification_status') then
    raise exception 'Ejecuta primero la migración 006_rutas_sin_verificar.sql';
  end if;
  if not exists (select 1 from public.states where id = ${q(stateId)}) then
    raise exception 'El estado % no existe en la tabla states', ${q(stateId)};
  end if;
end $$;
`)

if (!routes.size) {
  sql.push('-- No hay rutas que cumplan la regla de respaldo: no se importa nada.')
} else {
  const towns = [...new Set([...usedStops].map((id) => stops.get(id).municipality).filter(Boolean))]
  if (towns.length)
    sql.push(`insert into public.municipalities (state_id, name) values\n${towns.map((t) => `  (${q(stateId)}, ${q(t)})`).join(',\n')}\non conflict (state_id, name) do nothing;\n`)

  for (const id of usedStops) {
    const s = stops.get(id)
    sql.push(`insert into public.stops (code, state_id, municipality_id, name, location, is_terminal, reference)
values (${q(code(id))}, ${q(stateId)}, ${s.municipality ? `(select id from public.municipalities where state_id = ${q(stateId)} and name = ${q(s.municipality)})` : 'null'},
        ${q(s.name)}, ${point(s)}, ${s.terminal}, ${q(s.reference)})
on conflict (code) do update set name = excluded.name, location = excluded.location, is_terminal = excluded.is_terminal,
  reference = excluded.reference, municipality_id = excluded.municipality_id, state_id = excluded.state_id;`)
  }

  for (const r of routes.values()) {
    if (r.operator)
      sql.push(`insert into public.transport_operators (state_id, name) values (${q(stateId)}, ${q(r.operator)}) on conflict (state_id, name) do nothing;`)
    const note = `Captura comunitaria (${fecha}): ${r.sources} fuentes independientes de los últimos 12 meses.`
    sql.push(`
-- ${r.id}: ${r.name}
insert into public.routes (code, state_id, operator_id, name, transport_type, frequency_minutes, first_departure, last_departure,
  trip_duration_minutes, status, livery_colors, signboard_text, is_sample_data, allows_bulky_cargo, allows_pets, accessible,
  verification_status, source_note)
values (${q(code(r.id))}, ${q(stateId)},
  ${r.operator ? `(select id from public.transport_operators where state_id = ${q(stateId)} and name = ${q(r.operator)})` : 'null'},
  ${q(r.name)}, ${q(r.type)}, ${r.freq ?? 'null'}, ${r.first ? q(r.first) : 'null'}, ${r.last ? q(r.last) : 'null'},
  ${r.dur ?? 'null'}, 'active', ${r.colors.length ? `array[${r.colors.map(q).join(', ')}]` : `'{}'`}, ${q(r.signboard)}, false,
  ${r.cargo ?? 'null'}, ${r.pets ?? 'null'}, ${r.accessible ?? 'null'}, 'unverified', ${q(note)})
on conflict (code) do update set
  operator_id = excluded.operator_id, name = excluded.name, transport_type = excluded.transport_type,
  frequency_minutes = excluded.frequency_minutes, first_departure = excluded.first_departure, last_departure = excluded.last_departure,
  trip_duration_minutes = excluded.trip_duration_minutes, livery_colors = excluded.livery_colors, signboard_text = excluded.signboard_text,
  allows_bulky_cargo = excluded.allows_bulky_cargo, allows_pets = excluded.allows_pets, accessible = excluded.accessible,
  source_note = excluded.source_note;   -- el estado de verificación ya ganado se conserva

delete from public.route_stops where route_id = (select id from public.routes where code = ${q(code(r.id))});
insert into public.route_stops (route_id, stop_sequence, stop_id)
select r.id, v.seq, s.id
from (values ${r.stops.map((sid, i) => `(${i + 1}, ${q(code(sid))})`).join(', ')}) as v(seq, stop_code)
join public.routes r on r.code = ${q(code(r.id))}
join public.stops s on s.code = v.stop_code;

-- Trazado provisional: líneas rectas entre paradas (se puede mejorar dibujando la ruta en la app).
update public.routes r set path = (
  select extensions.st_makeline(s.location::extensions.geometry order by rs.stop_sequence)::extensions.geography
  from public.route_stops rs join public.stops s on s.id = rs.stop_id where rs.route_id = r.id)
where r.code = ${q(code(r.id))};`)
  }

  for (const f of fares) {
    const dirs = f.both ? [[f.from, f.to], [f.to, f.from]] : [[f.from, f.to]]
    for (const [a, b] of dirs)
      sql.push(`insert into public.fare_segments (route_id, from_stop_id, to_stop_id, price_mxn)
select r.id, sa.id, sb.id, ${f.price}
from public.routes r, public.stops sa, public.stops sb
where r.code = ${q(code(f.route))} and sa.code = ${q(code(a))} and sb.code = ${q(code(b))}
on conflict (route_id, from_stop_id, to_stop_id) do update set price_mxn = excluded.price_mxn;`)
  }
}

mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, sql.join('\n') + '\n')

console.log(report.join('\n') || '(sin datos)')
console.log(`\n${routes.size} rutas, ${usedStops.size} paradas y ${fares.length} tarifas exportadas → ${out}`)
if (includeAll) console.log('⚠️  Generado con --incluir-sin-respaldo: no lo uses en producción.')
