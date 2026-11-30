export type TransportType = 'combi' | 'autobus' | 'microbus' | 'tren'

export const TRANSPORT_TYPES: { id: TransportType; label: string; icon: string }[] = [
  { id: 'combi', label: 'Combi', icon: '🚐' },
  { id: 'autobus', label: 'Autobús', icon: '🚌' },
  { id: 'microbus', label: 'Microbús', icon: '🚎' },
  { id: 'tren', label: 'Tren/Metrobús', icon: '🚆' },
]

export interface StateInfo {
  id: string
  name: string
  center: [number, number] // [lng, lat]
  zoom: number
  /** true cuando ya hay rutas cargadas para este estado */
  available: boolean
}

// Se empieza por Tlaxcala; el resto se habilita conforme haya datos.
// Centros aproximados de las capitales (suficientes para centrar el mapa).
export const STATES: StateInfo[] = [
  { id: 'tlax', name: 'Tlaxcala', center: [-98.2375, 19.3181], zoom: 11, available: true },
  { id: 'pue', name: 'Puebla', center: [-98.2063, 19.0414], zoom: 11, available: false },
  { id: 'cdmx', name: 'Ciudad de México', center: [-99.1332, 19.4326], zoom: 11, available: false },
  { id: 'mex', name: 'Estado de México', center: [-99.6557, 19.2826], zoom: 11, available: false },
  { id: 'hgo', name: 'Hidalgo', center: [-98.7591, 20.1011], zoom: 11, available: false },
  { id: 'jal', name: 'Jalisco', center: [-103.3496, 20.6597], zoom: 11, available: false },
  { id: 'nl', name: 'Nuevo León', center: [-100.3161, 25.6866], zoom: 11, available: false },
]

export const DEFAULT_STATE = STATES[0]

export interface Place {
  name: string
  lng: number
  lat: number
}

// Destinos frecuentes en Tlaxcala (coordenadas aproximadas de cada cabecera).
// Sustituir por datos reales desde Supabase cuando existan.
export const PLACES: Record<string, Place[]> = {
  tlax: [
    { name: 'Centro de Tlaxcala', lng: -98.2375, lat: 19.3181 },
    { name: 'Apizaco', lng: -98.1406, lat: 19.4133 },
    { name: 'Chiautempan', lng: -98.1897, lat: 19.3133 },
    { name: 'Huamantla', lng: -97.9228, lat: 19.3133 },
    { name: 'Zacatelco', lng: -98.2397, lat: 19.2158 },
    { name: 'Calpulalpan', lng: -98.5694, lat: 19.5886 },
    { name: 'Tlaxco', lng: -98.1197, lat: 19.6136 },
  ],
}
