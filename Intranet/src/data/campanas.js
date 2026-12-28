/* Campañas de temporada. Las fechas están en hora de Colombia (UTC-5); al pasar `hasta` todo desaparece solo. */

/* Decoración de fin de año: luces, nieve, emblema y cuenta regresiva al Año Nuevo. */
export const TEMPORADA = {
  desde: '2026-12-01T00:00:00-05:00',
  anioNuevo: '2027-01-01T00:00:00-05:00',
  hasta: '2027-01-11T00:00:00-05:00',
  anio: 2027,
}
export const temporadaActiva = (ahora = new Date()) => ahora >= new Date(TEMPORADA.desde) && ahora < new Date(TEMPORADA.hasta)

/* Ventana de bienvenida «Agradecimiento Gestión y Servicios 2026»: la ve cada persona una sola vez por computador
   (queda marcada en el navegador) y solo mientras dure la temporada. También se abre al tocar al castor. */
export const AGRADECIMIENTO_GYS = {
  clave: 'gys-agradecimiento-2026',
  titulo: 'Agradecimiento Gestión y Servicios 2026',
  video: `${import.meta.env.BASE_URL}media/gys/agradecimiento-2026.mp4`,
  poster: `${import.meta.env.BASE_URL}media/gys/agradecimiento-2026.jpg`,
}
