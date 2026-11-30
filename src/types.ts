export interface LngLat {
  lng: number
  lat: number
}

/** Origen: la ubicación GPS (cifrada, nunca en estado) o un punto tocado en el mapa. */
export type Origin = { kind: 'gps' } | ({ kind: 'point'; label: string } & LngLat) | null
export type Destination = ({ label: string } & LngLat) | null
export type PickMode = 'origin' | 'destination' | 'stop' | null
