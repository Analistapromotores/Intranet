import { useSyncExternalStore } from 'react'

/* «Ver como usuario público»: quien tiene sesión ve por defecto el menú de su rol; con este interruptor
   (por pestaña del navegador) ve la intranet igual que un visitante, y puede volver a su panel. */
const CLAVE = 'gys-vista-publica'
const oyentes = new Set()
let publica = false
try { publica = sessionStorage.getItem(CLAVE) === '1' } catch { /* almacenamiento no disponible */ }

export function fijarVistaPublica(valor) {
  if (publica === valor) return
  publica = valor
  try { sessionStorage.setItem(CLAVE, valor ? '1' : '0') } catch { /* almacenamiento no disponible */ }
  oyentes.forEach((fn) => fn())
}

const suscribir = (fn) => { oyentes.add(fn); return () => oyentes.delete(fn) }
export const useVistaPublica = () => useSyncExternalStore(suscribir, () => publica)
