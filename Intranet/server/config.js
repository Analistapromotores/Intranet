/* Configuración del servidor. Todo lo que cambia entre pruebas y producción viene de variables de entorno. */
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'))
export const PROD = process.env.NODE_ENV === 'production'

/* Correo. Por defecto se envía a los destinatarios reales; solo con MAIL_MODE=pruebas todo va a EMAIL_PRUEBAS. */
const modo = String(process.env.MAIL_MODE || 'produccion').trim().toLowerCase()
export const MAIL = {
  modo: modo === 'pruebas' ? 'pruebas' : 'produccion',
  pruebas: process.env.EMAIL_PRUEBAS || 'analistapromotores@gestionyservicios.com.co',
  produccion: process.env.EMAIL_PRODUCCION || 'gerenciaadmin@gestionyservicios.com.co',
  /* Búsqueda de personal (orden de servicio e informe de ingreso): la dirección. */
  personal: process.env.EMAIL_PERSONAL || 'director@gestionyservicios.com.co',
  /* Préstamos de equipos. */
  prestamos: process.env.EMAIL_PRESTAMOS || 'activosfijos@gestionyservicios.com.co',
  /* Alertas y resumen diario de TI (soporte). */
  ti: process.env.EMAIL_TI || 'sistemas@gestionyservicios.com.co',
  /* Incapacidades, licencias y ausentismo. */
  incapacidades: process.env.EMAIL_INCAPACIDADES || 'director@gestionyservicios.com.co',
  from: process.env.MAIL_FROM || 'Intranet Gestión y Servicios <no-responder@gestionyservicios.com.co>',
  smtp: process.env.SMTP_HOST
    ? {
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: String(process.env.SMTP_SECURE || '') === 'true' || Number(process.env.SMTP_PORT) === 465,
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
      }
    : null,
}

/* Destinatario según el tipo de solicitud y el modo. */
export function destinatario(tipo) {
  if (MAIL.modo !== 'produccion') return MAIL.pruebas
  if (tipo === 'ausentismo' || tipo === 'incapacidad') return MAIL.incapacidades
  if (tipo === 'prestamo_equipos') return MAIL.prestamos
  if (tipo === 'orden_servicio' || tipo === 'informe_ingreso') return MAIL.personal
  return MAIL.produccion
}

export const URL_GLPI = process.env.URL_GLPI || 'https://glpi.gestionyservicios.com.co/'
