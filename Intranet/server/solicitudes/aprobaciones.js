/* Aprobación de permisos (ausentismo FT-OP-76) en dos pasos: el jefe directo que eligió quien solicita
   y la gerencia. Cada uno recibe un correo con el detalle y dos botones (Aprobar / Rechazar) que llevan
   a la intranet, donde confirman su decisión. Si cualquiera rechaza, la solicitud queda rechazada;
   si ambos aprueban, queda aprobada. La decisión de cada uno se incrusta en el formato y en los correos. */
import crypto from 'node:crypto'
import { URL_PUBLICA } from '../config.js'
import { JEFE_OTRO } from '../../shared/salas.js'
import { esc, resumen } from './email.js'

export const ETIQUETA_DECISION = { pendiente: 'Pendiente', aprobada: 'Aprobado', rechazada: 'Rechazado' }
const COLOR = { pendiente: '#8a5200', aprobada: '#1a7f37', rechazada: '#b42318' }

const norm = (c) => String(c || '').trim().toLowerCase()
const nuevoToken = () => crypto.randomBytes(24).toString('hex')
export const TOKEN = /^[a-f0-9]{48}$/

/* Quiénes deben decidir. Si el jefe directo y la gerencia son la misma persona, basta una confirmación. */
export function crearAprobaciones(datos, cfg) {
  const otro = datos.jefeArea === JEFE_OTRO
  const area = otro ? String(datos.jefeOtroNombre || '').trim() : cfg.jefes.find((j) => j.id === datos.jefeArea)?.nombre || ''
  const jefe = norm(otro ? datos.jefeOtroCorreo : cfg.jefes.find((j) => j.id === datos.jefeArea)?.correo)
  const gerencia = norm(cfg.gerencia)
  const base = { estado: 'pendiente', fecha: null, comentario: '', envio: null }
  if (jefe === gerencia) return [{ ...base, rol: 'jefe_gerencia', etiqueta: 'Jefe directo y Gerencia', area, correo: jefe, token: nuevoToken() }]
  return [
    { ...base, rol: 'jefe', etiqueta: 'Jefe directo', area, correo: jefe, token: nuevoToken() },
    { ...base, rol: 'gerencia', etiqueta: 'Gerencia', area: '', correo: gerencia, token: nuevoToken() },
  ]
}

/* Resultado conjunto de las decisiones. */
export function estadoGlobal(aprobaciones = []) {
  if (aprobaciones.some((a) => a.estado === 'rechazada')) return 'rechazada'
  if (aprobaciones.length && aprobaciones.every((a) => a.estado === 'aprobada')) return 'aprobada'
  return 'pendiente'
}

export const enlaceAprobacion = (token, accion) => `${URL_PUBLICA}/#solicitudes-aprobar-${token}${accion ? `-${accion}` : ''}`

/* Vista que sale del servidor: nunca incluye tokens ni correos. */
export const vistaAprobaciones = (sol) => (sol.aprobaciones || []).map(({ rol, etiqueta, area, estado, fecha, comentario }) => ({ rol, etiqueta, area, estado, fecha, comentario }))

const fechaHora = (iso) => (iso ? new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' }) : '')

/* Tabla con la decisión de cada uno (se usa en los dos correos). */
function tablaDecisiones(aprobaciones, { actual } = {}) {
  return `<table role="presentation" width="100%" style="border-collapse:collapse;font-size:14px">${aprobaciones.map((a) => `
    <tr><td style="padding:9px 10px;border-top:1px solid #e3e9f2;width:42%;color:#52627d">${esc(a.etiqueta)}${a.area ? ` · ${esc(a.area)}` : ''}${actual === a.token ? ' <b>(tú)</b>' : ''}</td>
    <td style="padding:9px 10px;border-top:1px solid #e3e9f2;font-weight:700;color:${COLOR[a.estado]}">${esc(ETIQUETA_DECISION[a.estado])}${a.fecha ? `<span style="font-weight:400;color:#52627d"> · ${esc(fechaHora(a.fecha))}</span>` : ''}${a.comentario ? `<br><span style="font-weight:400;color:#102a56;white-space:pre-wrap">«${esc(a.comentario)}»</span>` : ''}</td></tr>`).join('')}</table>`
}

const marco = ({ titulo, subtitulo, modo, cuerpo }) => `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f7fb;font-family:Segoe UI,Arial,sans-serif;color:#102a56">
  <table role="presentation" width="100%" style="max-width:640px;margin:auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e3e9f2">
    <tr><td style="background:#073b82;padding:20px 26px;color:#fff">
      <div style="font-size:12px;letter-spacing:1.4px;text-transform:uppercase;opacity:.8">Talento humano · Permisos</div>
      <div style="font-size:20px;font-weight:700;margin-top:4px">${esc(titulo)}</div>
      <div style="font-size:13px;margin-top:4px;opacity:.85">${esc(subtitulo)}</div>
    </td></tr>
    ${modo === 'produccion' ? '' : '<tr><td style="background:#fff7e6;color:#8a5200;padding:10px 26px;font-size:13px">Correo de prueba: en producción lo recibirá la persona responsable.</td></tr>'}
    ${cuerpo}
    <tr><td style="background:#f4f7fb;padding:14px 26px;font-size:12px;color:#6b7a92">Mensaje generado por la Intranet de Gestión y Servicios.</td></tr>
  </table></body></html>`

const filasDetalle = (sol) => resumen(sol).filter(([k]) => !['Tipo', 'Anexos', 'Enlaces'].includes(k))
const tablaDetalle = (sol) => `<table role="presentation" width="100%" style="border-collapse:collapse;font-size:14px">${filasDetalle(sol).map(([k, v]) => `<tr><td style="padding:8px 10px;border-top:1px solid #e3e9f2;color:#52627d;width:42%">${esc(k)}</td><td style="padding:8px 10px;border-top:1px solid #e3e9f2;font-weight:600;white-space:pre-wrap">${esc(v)}</td></tr>`).join('')}</table>`

/* Correo para quien debe aprobar: detalle de la solicitud + botones. */
export function correoAprobacion(sol, ap, { modo }) {
  const d = sol.datos
  const quien = (d.colaboradores || []).map((c) => c.nombre).join(', ')
  const prefijo = modo === 'produccion' ? '' : '[PRUEBA] '
  const subject = `${prefijo}Aprobación de permiso · ${sol.numero} · ${quien}`
  const aprobar = enlaceAprobacion(ap.token, 'aprobar')
  const rechazar = enlaceAprobacion(ap.token, 'rechazar')
  const rol = ap.rol === 'gerencia' ? 'la gerencia' : ap.rol === 'jefe_gerencia' ? 'jefe directo y gerencia' : `jefe directo (${ap.area})`
  const cuerpo = `
    <tr><td style="padding:24px 26px 6px;font-size:15px;line-height:1.6">
      <b>${esc(d.solicitanteNombre)}</b> registró una solicitud de permiso y necesita tu aprobación como <b>${esc(rol)}</b>.
      ${sol.aprobaciones.length > 1 ? '<br>Para quedar aprobada deben aceptarla tanto el jefe directo como la gerencia.' : ''}
    </td></tr>
    <tr><td style="padding:14px 26px 6px" align="center">
      <table role="presentation"><tr>
        <td style="padding:4px 8px"><a href="${esc(aprobar)}" style="display:inline-block;padding:14px 30px;background:#1a7f37;color:#fff;border-radius:9px;font-weight:700;font-size:16px;text-decoration:none">✔ Aprobar</a></td>
        <td style="padding:4px 8px"><a href="${esc(rechazar)}" style="display:inline-block;padding:14px 30px;background:#b42318;color:#fff;border-radius:9px;font-weight:700;font-size:16px;text-decoration:none">✖ Rechazar</a></td>
      </tr></table>
      <div style="font-size:12px;color:#6b7a92;margin-top:6px">Los botones abren la intranet, donde ves el detalle completo y confirmas tu decisión.</div>
    </td></tr>
    <tr><td style="padding:14px 26px 4px;font-size:13px;font-weight:700;color:#073b82;text-transform:uppercase;letter-spacing:.8px">Detalle de la solicitud</td></tr>
    <tr><td style="padding:0 26px 18px">${tablaDetalle(sol)}</td></tr>
    <tr><td style="padding:6px 26px 4px;font-size:13px;font-weight:700;color:#073b82;text-transform:uppercase;letter-spacing:.8px">Aprobaciones</td></tr>
    <tr><td style="padding:0 26px 24px">${tablaDecisiones(sol.aprobaciones, { actual: ap.token })}</td></tr>`
  const text = [
    `${d.solicitanteNombre} registró una solicitud de permiso y necesita tu aprobación como ${rol}.`,
    '', `APROBAR:  ${aprobar}`, `RECHAZAR: ${rechazar}`, '', '— Detalle —',
    ...filasDetalle(sol).map(([k, v]) => `${k}: ${v}`), '',
    'Mensaje generado por la Intranet de Gestión y Servicios.',
  ].join('\n')
  return { subject, text, html: marco({ titulo: 'Aprobación de permiso', subtitulo: `Solicitud No. ${sol.numero}`, modo, cuerpo }), }
}

/* Correo final (a quien solicita y a Talento Humano) con la decisión de cada uno incrustada. */
export function correoResultado(sol, { modo }) {
  const estado = estadoGlobal(sol.aprobaciones)
  const prefijo = modo === 'produccion' ? '' : '[PRUEBA] '
  const nombre = (sol.datos.colaboradores || []).map((c) => c.nombre).join(', ')
  const subject = `${prefijo}Permiso ${estado === 'aprobada' ? 'APROBADO' : 'RECHAZADO'} · ${sol.numero} · ${nombre}`
  const cuerpo = `
    <tr><td style="padding:24px 26px 8px;font-size:16px;line-height:1.6">
      El permiso <b>${esc(sol.numero)}</b> fue <b style="color:${COLOR[estado]}">${estado === 'aprobada' ? 'aprobado por el jefe directo y por la gerencia' : 'rechazado'}</b>.
    </td></tr>
    <tr><td style="padding:6px 26px 4px;font-size:13px;font-weight:700;color:#073b82;text-transform:uppercase;letter-spacing:.8px">Aprobaciones</td></tr>
    <tr><td style="padding:0 26px 18px">${tablaDecisiones(sol.aprobaciones)}</td></tr>
    <tr><td style="padding:6px 26px 4px;font-size:13px;font-weight:700;color:#073b82;text-transform:uppercase;letter-spacing:.8px">Detalle de la solicitud</td></tr>
    <tr><td style="padding:0 26px 18px">${tablaDetalle(sol)}<p style="font-size:13px;color:#52627d;margin:16px 0 0">Se adjunta el formato FT-OP-76 con las aprobaciones registradas.</p></td></tr>`
  const text = [
    `El permiso ${sol.numero} fue ${estado === 'aprobada' ? 'aprobado por el jefe directo y por la gerencia' : 'rechazado'}.`, '',
    ...sol.aprobaciones.map((a) => `${a.etiqueta}${a.area ? ` (${a.area})` : ''}: ${ETIQUETA_DECISION[a.estado]}${a.fecha ? ` · ${fechaHora(a.fecha)}` : ''}${a.comentario ? ` · «${a.comentario}»` : ''}`),
    '', '— Detalle —', ...filasDetalle(sol).map(([k, v]) => `${k}: ${v}`), '',
    'Mensaje generado por la Intranet de Gestión y Servicios.',
  ].join('\n')
  return { subject, text, html: marco({ titulo: estado === 'aprobada' ? 'Permiso aprobado' : 'Permiso rechazado', subtitulo: `Solicitud No. ${sol.numero}`, modo, cuerpo }) }
}

