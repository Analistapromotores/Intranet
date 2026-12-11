/* Campañas de temporada. Las fechas están en hora de Colombia (UTC-5); al pasar `hasta` todo desaparece solo. */

/* Decoración de fin de año: luces, nieve, emblema y cuenta regresiva al Año Nuevo. */
export const TEMPORADA = {
  desde: '2026-12-01T00:00:00-05:00',
  anioNuevo: '2027-01-01T00:00:00-05:00',
  hasta: '2027-01-11T00:00:00-05:00',
  anio: 2027,
}
export const temporadaActiva = (ahora = new Date()) => ahora >= new Date(TEMPORADA.desde) && ahora < new Date(TEMPORADA.hasta)

/* Ventana de bienvenida «Así cerramos en Infraestructura»: la ve cada persona la primera vez que entra, y solo durante
   los 3 días siguientes a la primera visita al sitio (el servidor lleva la cuenta: /api/campanas/cierre-infraestructura). */
export const CIERRE_INFRA = {
  clave: 'gys-cierre-infra-2026',
  titulo: 'Así cerramos en Infraestructura',
  video: `${import.meta.env.BASE_URL}media/infraestructura/fin-de-anio-2026.mp4`,
  poster: `${import.meta.env.BASE_URL}media/infraestructura/fin-de-anio-2026.jpg`,
}
