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
  /* Incapacidades, licencias y ausentismo: por defecto solo le llegan a quien lleva la matriz (EMAIL_ISABELLA, abajo).
     EMAIL_INCAPACIDADES es opcional: una copia fija a otra persona. El director se suma desde el panel de Sistemas si hace falta. */
  incapacidades: process.env.EMAIL_INCAPACIDADES || '',
  /* Ausentismo laboral (motivo «Ausentismo laboral» del permiso): gerencia y seguridad y salud ocupacional. Varios correos separados por coma. */
  ausentismoLaboral: process.env.EMAIL_AUSENTISMO_LABORAL || 'gerenciaadmin@gestionyservicios.com.co, socupacional@gestionyservicios.com.co',
  /* Quien lleva la matriz de incapacidades (FT-OP-35): recibe los correos de incapacidades. */
  incapacidadesMatriz: process.env.EMAIL_ISABELLA || '',
  /* Solicitud de comunicaciones (diseño gráfico). */
  comunicaciones: process.env.EMAIL_COMUNICACIONES || 'dgrafico@corpopais.com.co, comunicaciones@gestionyservicios.com.co',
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

/* ---------- Destinatarios de los correos de las solicitudes ----------
   Cada «ruta» tiene destinatarios por defecto (las variables EMAIL_* de arriba). Desde el panel de TI se puede apagar
   cualquiera de esos destinatarios (por ejemplo, que ya no le llegue al director) y sumar otros correos.
   El ajuste guardado vive en CORREOS_CONFIGURADOS (lo llena server/solicitudes/correos.js al arrancar y al guardar). */
const lista = (v) => String(v || '').split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean)
export const RUTAS_CORREO = {
  incapacidades: {
    etiqueta: 'Incapacidades y licencias',
    descripcion: 'Incapacidades, licencias y los permisos que no son «Ausentismo laboral».',
    /* Solo Isabella. Mientras EMAIL_ISABELLA no esté configurada, se usa la dirección para que ninguna incapacidad se pierda. */
    porDefecto: () => {
      const l = [...new Set([...lista(MAIL.incapacidadesMatriz), ...lista(MAIL.incapacidades)])]
      return l.length ? l : lista(MAIL.personal)
    },
  },
  ausentismo_laboral: {
    etiqueta: 'Ausentismo laboral',
    descripcion: 'Permisos con motivo «Ausentismo laboral», una vez aprobados.',
    porDefecto: () => lista(MAIL.ausentismoLaboral),
  },
  personal: {
    etiqueta: 'Búsqueda de personal',
    descripcion: 'Petición de Orden de Servicio e Informe de Ingreso.',
    porDefecto: () => lista(MAIL.personal),
  },
  prestamos: {
    etiqueta: 'Préstamo de equipos',
    descripcion: 'Solicitudes de préstamo de portátiles, video beam, sonido y más.',
    porDefecto: () => lista(MAIL.prestamos),
  },
  comunicaciones: {
    etiqueta: 'Comunicaciones',
    descripcion: 'Piezas gráficas y apoyo de comunicaciones.',
    porDefecto: () => lista(MAIL.comunicaciones),
  },
}
/* { [ruta]: { desactivados: [correo], extras: [correo] } } */
export const CORREOS_CONFIGURADOS = {}
export function correosDeRuta(ruta) {
  const cfg = CORREOS_CONFIGURADOS[ruta] || {}
  const apagados = new Set((cfg.desactivados || []).map((c) => c.toLowerCase()))
  const base = RUTAS_CORREO[ruta].porDefecto().filter((c) => !apagados.has(c))
  const todos = [...new Set([...base, ...(cfg.extras || []).map((c) => c.toLowerCase())])]
  /* Nunca queda vacío: si alguien apagó todo, se vuelve a los de por defecto. */
  return todos.length ? todos : RUTAS_CORREO[ruta].porDefecto()
}
export function rutaDeTipo(tipo, datos = {}) {
  if (tipo === 'ausentismo') return datos.motivo === 'ausentismo' ? 'ausentismo_laboral' : 'incapacidades'
  if (tipo === 'incapacidad') return 'incapacidades'
  if (tipo === 'comunicaciones') return 'comunicaciones'
  if (tipo === 'prestamo_equipos') return 'prestamos'
  if (tipo === 'orden_servicio' || tipo === 'informe_ingreso') return 'personal'
  return null
}

/* Destinatario según el tipo de solicitud y el modo. */
export function destinatario(tipo, datos = {}) {
  if (MAIL.modo !== 'produccion') return MAIL.pruebas
  const ruta = rutaDeTipo(tipo, datos)
  return ruta ? correosDeRuta(ruta).join(', ') : MAIL.produccion
}

/* Permisos (ausentismo): los aprueba el jefe directo que elige quien solicita y, además, la gerencia.
   Cada uno recibe un correo con los botones Aprobar / Rechazar. Las claves coinciden con JEFES de shared/salas.js. */
export const APROBADORES = {
  jefes: {
    infraestructura: process.env.EMAIL_JEFE_INFRAESTRUCTURA || 'directorinfraestructura@gestionyservicios.com.co',
    contabilidad: process.env.EMAIL_JEFE_CONTABILIDAD || 'jefeinanciera@gestionyservicios.com.co',
    promotores: process.env.EMAIL_JEFE_PROMOTORES || 'directorpromotores@gestionyservicios.com.co',
    gys: process.env.EMAIL_JEFE_GYS || 'gerenciaadmin@gestionyservicios.com.co',
  },
  gerencia: process.env.EMAIL_GERENCIA || 'gerenciaadmin@gestionyservicios.com.co',
}

/* Dirección pública de la intranet: se usa en los enlaces de los correos de aprobación. */
export const URL_PUBLICA = String(process.env.PUBLIC_URL || 'https://intranet.gestionyservicios.com.co').replace(/\/+$/, '')

/* En modo pruebas ningún correo sale a una persona real: todo va al buzón de pruebas. */
export const divertir = (correo) => (MAIL.modo === 'produccion' ? correo : MAIL.pruebas)

export const URL_GLPI = process.env.URL_GLPI || 'https://glpi.gestionyservicios.com.co/'
