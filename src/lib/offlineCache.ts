/**
 * Copia local de la red de transporte (rutas, paradas, orden de paradas y
 * tarifas) para consultarla sin datos móviles.
 *
 * Solo guarda información PÚBLICA del estado. Nunca la ubicación del usuario,
 * su sesión ni sus búsquedas. Se guarda en IndexedDB (más espacio que
 * localStorage) y se actualiza en cada carga con conexión.
 */
import type { Network } from './supabase'

const DB = 'rutas-offline'
const STORE = 'networks'
const VERSION = 1

export interface CachedNetwork {
  network: Network
  savedAt: number
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('Sin IndexedDB'))
    const req = indexedDB.open(DB, VERSION)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export async function saveNetwork(stateId: string, network: Network): Promise<void> {
  try {
    const db = await open()
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put({ network, savedAt: Date.now() } satisfies CachedNetwork, stateId)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
    })
    db.close()
  } catch {
    /* navegación privada o almacenamiento lleno: la app sigue funcionando en línea */
  }
}

export async function loadNetwork(stateId: string): Promise<CachedNetwork | null> {
  try {
    const db = await open()
    const value = await new Promise<CachedNetwork | undefined>((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(stateId)
      req.onsuccess = () => resolve(req.result as CachedNetwork | undefined)
      req.onerror = () => reject(req.error)
    })
    db.close()
    return value?.network?.routes ? value : null
  } catch {
    return null
  }
}
