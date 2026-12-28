import { useSyncExternalStore } from 'react'
import { request } from '../pages/cumpleanos/api.js'
import { fijarVistaPublica } from './vista.js'

/* Sesión del navegador: undefined mientras se comprueba, null sin sesión, o { username, name, role }.
   Una sola consulta compartida por todos los componentes; se repite al cambiar de vista
   (por si se inició o cerró sesión en otro punto). */
let actual
let pendiente = null
const oyentes = new Set()

/* Tras cerrar sesión (desde el menú o desde cualquier panel): se olvida la sesión de inmediato y se vuelve a la portada.
   Se actualiza antes de cambiar la dirección para que el menú del rol no «devuelva» a su panel. */
export function sesionCerrada() {
  actual = null
  fijarVistaPublica(false)
  oyentes.forEach((fn) => fn())
  window.location.hash = 'inicio'
  window.scrollTo({ top: 0, behavior: 'auto' })
}

export function refrescarSesion() {
  return comprobar()
}

function comprobar() {
  if (pendiente) return pendiente
  pendiente = request('/auth/me')
    .catch(() => null)
    .then((u) => {
      actual = u
      pendiente = null
      oyentes.forEach((fn) => fn())
    })
  return pendiente
}

if (typeof window !== 'undefined') window.addEventListener('hashchange', comprobar)

function suscribir(fn) {
  oyentes.add(fn)
  if (actual === undefined) comprobar()
  return () => oyentes.delete(fn)
}

export function useSession() {
  return useSyncExternalStore(suscribir, () => actual)
}
