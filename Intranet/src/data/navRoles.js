import {
  IconCake,
  IconChecklist,
  IconFileText,
  IconMedicalCross,
  IconMegaphone,
  IconNews,
  IconShield,
  IconUsers,
} from '../components/Icons.jsx'

/* Menú de cada rol al iniciar sesión: solo lo que le corresponde.
   `rutas`: prefijos de hash que pertenecen a ese ítem (para marcarlo activo y saber si una página es «de su panel»). */
const COMUNICACIONES = [
  { id: 'r-noticias', label: 'Noticias', href: '#noticias', Icon: IconNews, rutas: ['noticias'] },
  { id: 'r-cumpleanos', label: 'Cumpleaños', href: '#cumpleanos-gestor', Icon: IconCake, rutas: ['cumpleanos-gestor'] },
  { id: 'r-avisos', label: 'Avisos emergentes', href: '#avisos', Icon: IconMegaphone, rutas: ['avisos'] },
  { id: 'r-solicitudes', label: 'Solicitudes', href: '#solicitudes-gestion', Icon: IconFileText, rutas: ['solicitudes-gestion'] },
]
const SISTEMAS = [
  { id: 'r-ti', label: 'Panel de TI', href: '#ti', Icon: IconShield, rutas: ['ti'] },
  { id: 'r-ti-correos', label: 'Correos de solicitudes', href: '#ti-solicitudes', Icon: IconChecklist, rutas: ['ti-solicitudes'] },
]
const INCAPACIDADES = [
  { id: 'r-incapacidades', label: 'Incapacidades', href: '#incapacidades', Icon: IconMedicalCross, rutas: ['incapacidades'] },
]
const ADMINISTRACION = [
  { id: 'r-admin', label: 'Accesos y roles', href: '#admin', Icon: IconUsers, rutas: ['admin'] },
]
const con = (grupo, items) => items.map((i) => ({ ...i, grupo }))

const MENUS = {
  gestor: COMUNICACIONES,
  incapacidades: INCAPACIDADES,
  ti: [...con('Sistemas', SISTEMAS), ...con('Comunicaciones', COMUNICACIONES)],
  admin: [...con('Administración', ADMINISTRACION), ...con('Sistemas', SISTEMAS), ...con('Comunicaciones', COMUNICACIONES), ...con('Incapacidades', INCAPACIDADES)],
}

/* Un rol desconocido se trata como Comunicaciones (igual que el nombre que se muestra en la sesión). */
export const menuDeRol = (rol) => MENUS[rol] || MENUS.gestor
export const inicioDeRol = (rol) => menuDeRol(rol)[0].href.slice(1)

const coincide = (hash, ruta) => hash === ruta || hash.startsWith(`${ruta}-`)

/* Ítem activo: el de la ruta más específica que coincida con el hash actual. */
export function itemActivo(rol, hash) {
  let mejor = null
  let largo = -1
  for (const item of menuDeRol(rol)) {
    for (const r of item.rutas) {
      if (coincide(hash, r) && r.length > largo) { mejor = item; largo = r.length }
    }
  }
  return mejor
}
