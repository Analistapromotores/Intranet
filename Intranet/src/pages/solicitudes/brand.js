/* Recursos de marca y fotografías del equipo de Gestión y Servicios usados en el centro de servicios. */
import monograma from '../../assets/gys/GyS Logo(1).png'
import logoHorizontal from '../../assets/gys/logo_principa.png'
import logoVertical from '../../assets/gys/GyS_Imagotipo_Vertical.png'
import equipoOficina from '../../assets/gys/trbajadoras_gys.png'
import equipoBanner from '../../assets/gys/unnamed.png'
import busquedaPersonal from '../../assets/solicitudes/busqueda-personal.webp'
import reservaSalas from '../../assets/solicitudes/reserva-salas.webp'
import ausentismoLaboral from '../../assets/solicitudes/ausentismo-laboral.webp'
import soporte from '../../assets/tics/soporte.png'
import anydesk from '../../assets/tics/anydesk.png'
import ipscanner from '../../assets/tics/ipscaner.png'
import speedtest from '../../assets/tics/speedtest.jpg'
import glpiInfo from '../../assets/tics/glpi.png'

export const MARCA = { monograma, logoHorizontal, logoVertical }

export const FOTOS = {
  equipoOficina: { src: equipoOficina, alt: 'Colaboradoras de Gestión y Servicios sonriendo en la oficina', pos: '55% 30%' },
  equipoBanner: { src: equipoBanner, alt: 'Equipo de Gestión y Servicios con uniforme institucional', pos: '0% 40%' },
  busquedaPersonal: { src: busquedaPersonal, alt: 'Colaboradora de Gestión y Servicios entregando documentos en la recepción', pos: '50% 6%' },
  reservaSalas: { src: reservaSalas, alt: 'Equipo de Gestión y Servicios reunido en la sala de juntas', pos: '50% 35%' },
  ausentismoLaboral: { src: ausentismoLaboral, alt: 'Equipo de Gestión y Servicios revisando cifras en el tablero', pos: '50% 30%' },
  soporte: { src: soporte, alt: 'Equipo de Gestión y Servicios revisando un caso de soporte en el computador', pos: '62% 100%' },
  prestamo: { src: equipoOficina, alt: 'Colaboradora de Gestión y Servicios trabajando con un portátil', pos: '92% 60%' },
}

export const HERRAMIENTAS_LOGOS = { anydesk, ipscanner, speedtest, glpiInfo }
