/* Contenido de los correos: primero el mensaje que escribió el solicitante,
   luego un resumen automático para identificar la solicitud de un vistazo. */
import { TIPOS, empresasMarcadas, formatoFecha, formatoPesos } from '../../shared/solicitudes.js'
import { etiquetaJefe, motivoEtiqueta } from '../../shared/salas.js'
import { etiquetaFormato } from './ajustes.js'
import { CASOS_INCAPACIDAD } from '../../shared/incapacidades.js'

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

export function resumen(sol) {
  const d = sol.datos
  const base = [['Solicitud No.', sol.numero], ['Tipo', TIPOS[sol.tipo].nombre], ['Fecha de registro', new Date(sol.creada).toLocaleString('es-CO', { timeZone: 'America/Bogota' })]]
  if (sol.tipo === 'informe_ingreso') {
    return [
      ...base,
      ['Persona seleccionada', d.nombre],
      ['Identificación', d.identificacion],
      ['Cargo', d.cargo],
      ['Centro de costo', d.centroCosto],
      ['Fecha probable de ingreso', formatoFecha(d.fechaIngreso)],
      ['Salario', formatoPesos(d.salario)],
      ['Auxilio de transporte', formatoPesos(d.auxilioTransporte)],
      ['Solicitante', `${d.solicitanteNombre} · ${d.solicitanteCargo}`],
      ['Responsable de contratación', `${d.responsableNombre} · ${d.responsableCargo}`],
    ]
  }
  if (sol.tipo === 'orden_servicio') {
    return [
      ...base,
      ['Cargo solicitado', d.cargo],
      ['Cantidad de vacantes', d.cantidad],
      ['Centro de costo', d.centroCosto],
      ['Ciudad o sede', d.ciudadSede],
      ['Salario', formatoPesos(d.salario)],
      ['Fecha de ingreso', formatoFecha(d.fechaIngreso)],
      ['Solicitante', `${d.solicitanteNombre} · ${d.solicitanteCargo} · ${d.correo}`],
    ]
  }
  const adjuntos = (d.anexos || []).map((a) => a.nombre).join(', ') || '—'
  const enlaces = (d.enlaces || []).join('\n') || '—'
  if (sol.tipo === 'comunicaciones') {
    return [
      ...base,
      ['Empresa', empresasMarcadas(d).join(', ')],
      ['Proyecto', d.nombreProyecto],
      ['Solicitado por', `${d.solicitanteNombre} · ${d.areaSolicitante} · ${d.correo}`],
      ['Fecha de publicación', formatoFecha(d.fechaPublicacion)],
      ['Trabajo a solicitar', d.descripcion],
      ['Pautas de marca', d.pautas],
      ['Copy (mensaje)', d.copy],
      ['Canales y productos', d.canales],
      ['Anexos', adjuntos],
      ['Enlaces', enlaces],
    ]
  }
  if (sol.tipo === 'ausentismo') {
    return [
      ...base,
      ['Enviado por', `${d.solicitanteNombre} · ${d.correo}`],
      ['Motivo', motivoEtiqueta(d.motivo)],
      ['Descripción', d.descripcion],
      ['¿Tiene soporte?', d.soporte === 'si' ? 'Sí' : 'No'],
      ['Desde', `${formatoFecha(d.fechaInicio)} ${d.horaInicio || ''}`.trim()],
      ['Hasta', `${formatoFecha(d.fechaFin)} ${d.horaFin || ''}`.trim()],
      ['Empresa usuaria', d.empresa],
      ['Colaboradores', (d.colaboradores || []).map((c) => `${c.nombre} (C.C. ${c.identificacion}) · ${c.cargo}`).join('\n')],
      ['Jefe directo', etiquetaJefe(d)],
      ['Observaciones', d.observaciones || '—'],
      ['Anexos', adjuntos],
      ['Enlaces', enlaces],
    ]
  }
  if (sol.tipo === 'incapacidad') {
    return [
      ...base,
      ['Tipo', CASOS_INCAPACIDAD.find((c) => c.id === d.caso)?.titulo || d.caso],
      ['Nombre', d.nombre],
      ['Cédula', d.identificacion],
      ['Correo', d.correo],
      ['Teléfono', d.telefono || '—'],
      ['Anexos', adjuntos],
      ['Enlaces', enlaces],
    ]
  }
  return [
    ...base,
    ['Solicitante', `${d.nombre} · ${d.cargo}`],
    ['Documento', d.documento],
    ['Celular', d.celular],
    ['Área', d.area],
    ['Equipos', d.equipos.map((e) => `${e.cantidad} × ${e.tipo === 'Otro' ? e.otro : e.tipo}`).join('\n')],
    ['Fecha en que se requiere', formatoFecha(d.fechaRequerida)],
    ['Fecha de devolución', formatoFecha(d.fechaDevolucion)],
    ['Observación', d.observacion || '—'],
  ]
}

/* Aviso de que quien solicitó añadió información a una solicitud ya registrada. */
export function correoActualizacion(sol, { nota, anexos, enlaces, modo }) {
  const tipo = TIPOS[sol.tipo]
  const prefijo = modo === 'produccion' ? '' : '[PRUEBA] '
  const cuando = new Date(sol.modificada).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' })
  const subject = `${prefijo}Actualización de la solicitud ${sol.numero} · ${tipo.nombre}`
  const lineas = [
    ['Solicitud No.', sol.numero],
    ['Tipo', tipo.nombre],
    ['Actualizado el', cuando],
    ['Solicitante', `${sol.datos.solicitanteNombre || sol.datos.nombre || ''} · ${sol.datos.correo || sol.datos.solicitanteCorreo || ''}`],
    ['Archivos agregados', anexos.map((a) => a.nombre).join(', ') || '—'],
    ['Enlaces agregados', enlaces.join('\n') || '—'],
  ]
  const text = [`Quien solicitó añadió información a la solicitud ${sol.numero}.`, '', nota ? `Nota: ${nota}` : '', '', ...lineas.map(([k, v]) => `${k}: ${v}`), '', 'Mensaje generado por la Intranet de Gestión y Servicios.'].join('\n')
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f7fb;font-family:Segoe UI,Arial,sans-serif;color:#102a56">
  <table role="presentation" width="100%" style="max-width:640px;margin:auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e3e9f2">
    <tr><td style="background:#073b82;padding:20px 26px;color:#fff">
      <div style="font-size:12px;letter-spacing:1.4px;text-transform:uppercase;opacity:.8">${esc(tipo.categoria)}</div>
      <div style="font-size:20px;font-weight:700;margin-top:4px">Solicitud actualizada</div>
      <div style="font-size:13px;margin-top:4px;opacity:.85">Solicitud No. ${esc(sol.numero)} · Actualizado el ${esc(cuando)}</div>
    </td></tr>
    ${modo === 'produccion' ? '' : '<tr><td style="background:#fff7e6;color:#8a5200;padding:10px 26px;font-size:13px">Correo de prueba: en producción lo recibirá el área responsable.</td></tr>'}
    ${nota ? `<tr><td style="padding:24px 26px 8px;font-size:15px;line-height:1.6;white-space:pre-wrap"><b>Nota de quien solicita:</b><br>${esc(nota)}</td></tr>` : ''}
    <tr><td style="padding:12px 26px 24px">
      <table role="presentation" width="100%" style="border-collapse:collapse;font-size:14px">
        ${lineas.map(([k, v]) => `<tr><td style="padding:8px 10px;border-top:1px solid #e3e9f2;color:#52627d;width:42%">${esc(k)}</td><td style="padding:8px 10px;border-top:1px solid #e3e9f2;font-weight:600;white-space:pre-wrap">${esc(v)}</td></tr>`).join('')}
      </table>
      ${anexos.length ? `<p style="font-size:13px;color:#52627d;margin:14px 0 0">Los ${anexos.length} archivo(s) nuevo(s) van adjuntos.</p>` : ''}
    </td></tr>
    <tr><td style="background:#f4f7fb;padding:14px 26px;font-size:12px;color:#6b7a92">Mensaje generado por la Intranet de Gestión y Servicios.</td></tr>
  </table></body></html>`
  return { subject, text, html }
}

export function componerCorreo(sol, { modo, formato = 'excel' }) {
  const tipo = TIPOS[sol.tipo]
  const filas = resumen(sol)
  /* Incapacidades: asunto y mensaje los escribe la persona. Ausentismo: asunto automático con el nombre y la fecha. */
  const mensaje = sol.tipo === 'incapacidad' ? sol.datos.cuerpo
    : sol.tipo === 'comunicaciones' ? `Nueva solicitud para el área de comunicaciones (diseño gráfico): ${sol.datos.nombreProyecto}.`
    : sol.tipo === 'ausentismo' ? `Se envía el formato de ausentismo laboral (FT-OP-76) con los anexos correspondientes.\n\n${sol.datos.observaciones || ''}`.trim()
      : sol.datos.mensajeCorreo || `Se registró una nueva solicitud de préstamo de activos fijos en la intranet. También quedó anotada en la hoja de control de requerimientos (FT-GCO-02).`
  const prefijo = modo === 'produccion' ? '' : '[PRUEBA] '
  const asunto = sol.tipo === 'incapacidad' ? sol.datos.asunto
    : sol.tipo === 'ausentismo' ? `Ausentismo laboral – ${sol.datos.colaboradores?.[0]?.nombre || sol.datos.solicitanteNombre} – ${formatoFecha(sol.datos.fechaInicio)}`
      : tipo.asunto
  const subject = `${prefijo}${asunto} · ${sol.numero}`

  const text = [
    mensaje,
    '',
    '— Datos de la solicitud —',
    ...filas.map(([k, v]) => `${k}: ${v}`),
    '',
    tipo.documento ? `Se adjunta el formato generado automáticamente (${etiquetaFormato(formato).replace('en ', '')}).` : '',
    sol.datos.anexos?.length ? `Se adjuntan ${sol.datos.anexos.length} archivo(s) anexo(s).` : '',
    'Mensaje generado por la Intranet de Gestión y Servicios.',
  ].join('\n')

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f7fb;font-family:Segoe UI,Arial,sans-serif;color:#102a56">
  <table role="presentation" width="100%" style="max-width:640px;margin:auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #e3e9f2">
    <tr><td style="background:#073b82;padding:20px 26px;color:#fff">
      <div style="font-size:12px;letter-spacing:1.4px;text-transform:uppercase;opacity:.8">${esc(tipo.categoria)}</div>
      <div style="font-size:20px;font-weight:700;margin-top:4px">${esc(tipo.asunto)}</div>
      <div style="font-size:13px;margin-top:4px;opacity:.85">Solicitud No. ${esc(sol.numero)}</div>
    </td></tr>
    ${modo === 'produccion' ? '' : '<tr><td style="background:#fff7e6;color:#8a5200;padding:10px 26px;font-size:13px">Correo de prueba: en producción lo recibirá el área responsable.</td></tr>'}
    <tr><td style="padding:24px 26px;font-size:15px;line-height:1.6;white-space:pre-wrap">${esc(mensaje)}</td></tr>
    <tr><td style="padding:0 26px 24px">
      <table role="presentation" width="100%" style="border-collapse:collapse;font-size:14px">
        ${filas.map(([k, v]) => `<tr><td style="padding:8px 10px;border-top:1px solid #e3e9f2;color:#52627d;width:42%">${esc(k)}</td><td style="padding:8px 10px;border-top:1px solid #e3e9f2;font-weight:600;white-space:pre-wrap">${esc(v)}</td></tr>`).join('')}
      </table>
      ${tipo.documento ? `<p style="font-size:13px;color:#52627d;margin:18px 0 0">Se adjunta el formato ${etiquetaFormato(formato)} generado automáticamente.</p>` : ''}
      ${sol.datos.anexos?.length ? `<p style="font-size:13px;color:#52627d;margin:10px 0 0">Se adjuntan ${sol.datos.anexos.length} archivo(s) anexo(s).</p>` : ''}
    </td></tr>
    <tr><td style="background:#f4f7fb;padding:14px 26px;font-size:12px;color:#6b7a92">Mensaje generado por la Intranet de Gestión y Servicios.</td></tr>
  </table></body></html>`

  return { subject, text, html }
}
