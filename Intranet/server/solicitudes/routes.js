/* API de Solicitudes: registro público, consulta por el solicitante y gestión con sesión. */
import express from 'express'
import crypto from 'node:crypto'
import { MAIL, URL_GLPI, destinatario, divertir } from '../config.js'
import { dataPath, readBlob, readJson, saveBlob, update } from '../store.js'
import { ESTADOS, TIPOS, validar } from '../../shared/solicitudes.js'
import { GENERADORES } from './documents.js'
import { componerCorreo, correoActualizacion, resumen } from './email.js'
import { limitador } from '../seguridad.js'
import { motivoEtiqueta } from '../../shared/salas.js'
import { CASOS_INCAPACIDAD, EPS_RESPALDO, MIME_POR_EXTENSION, extensionDe, validarAnexos } from '../../shared/incapacidades.js'
import { enviar, smtpActivo } from './mailer.js'
import { TOKEN, correoAprobacion, correoResultado, crearAprobaciones, estadoGlobal, vistaAprobaciones } from './aprobaciones.js'
import { resumen as resumenSolicitud } from './email.js'
import { guardarAprobadores, jefeValido, leerAprobadores, resolverJefe, validarAprobadores } from './aprobadores.js'
import { FORMATOS_DOCUMENTO, guardarAjustes, leerAjustes } from './ajustes.js'
import { guardarRuta, validarRuta, vistaCorreos } from './correos.js'
import { detalleMatriz, listaMatriz, resumenFila } from './matriz.js'
import { excelAPdf } from './pdf.js'
import { actualizarCelda, hojaActiva, listarEps, matrizIncapacidadesActiva, registrarIncapacidadMatriz, hojaPrestamosActiva, registrarFila, registrarPrestamo } from './sheets.js'

const FILE = dataPath('solicitudes.json')

/* Estructura en disco: { consecutivos: { 'II-2026': 3 }, items: [ solicitud ] } */
const VACIO = { consecutivos: {}, items: [] }

const correoDe = (sol) => String(sol.tipo === 'informe_ingreso' ? sol.datos.solicitanteCorreo : sol.datos.correo).toLowerCase()
const solicitanteDe = (sol) => (sol.tipo === 'prestamo_equipos' || sol.tipo === 'incapacidad' ? sol.datos.nombre : sol.datos.solicitanteNombre)

/* Cédulas con las que se puede encontrar una solicitud en «Mis solicitudes»: siempre la de quien la envía.
   (En el informe de ingreso la «identificación» es la de la persona seleccionada, no la de quien solicita.) */
const cedulasDe = (sol) => {
  const d = sol.datos || {}
  if (sol.tipo === 'prestamo_equipos') return [d.documento]
  if (sol.tipo === 'incapacidad') return [d.identificacion]
  if (sol.tipo === 'ausentismo') return [d.solicitanteDocumento, ...(d.colaboradores || []).map((c) => c.identificacion)]
  return [d.solicitanteDocumento]
}

function titulo(sol) {
  const d = sol.datos
  if (sol.tipo === 'informe_ingreso') return `${d.nombre} · ${d.cargo}`
  if (sol.tipo === 'orden_servicio') return `${d.cantidad} × ${d.cargo}`
  if (sol.tipo === 'comunicaciones') return `${d.nombreProyecto} · ${d.areaSolicitante}`
  if (sol.tipo === 'ausentismo') return `${motivoEtiqueta(d.motivo) || 'Ausentismo'} · ${(d.colaboradores || []).map((c) => c.nombre).join(', ')}`
  if (sol.tipo === 'incapacidad') return CASOS_INCAPACIDAD.find((c) => c.id === d.caso)?.titulo || 'Incapacidad o licencia'
  return d.equipos.map((e) => `${e.cantidad} × ${e.tipo === 'Otro' ? e.otro : e.tipo}`).join(', ')
}

/* Vista pública: sin datos sensibles (salarios, documentos, firma). */
const vistaPublica = (s) => ({
  id: s.id,
  numero: s.numero,
  tipo: s.tipo,
  tipoNombre: TIPOS[s.tipo].nombre,
  categoria: TIPOS[s.tipo].categoria,
  titulo: titulo(s),
  estado: s.estado,
  creada: s.creada,
  actualizada: s.actualizada,
  modificada: s.modificada || null,
  correo: s.correo ? { estado: s.correo.estado, fecha: s.correo.fecha, canal: s.correo.canal } : null,
  /* Las notas internas de seguimiento (incapacidades) nunca las ve quien hizo la solicitud. */
  historial: s.historial.filter((h) => !h.nota).map(({ estado, fecha, comentario }) => ({ estado, fecha, comentario })),
  ...(s.aprobaciones ? { aprobaciones: vistaAprobaciones(s) } : {}),
})

const vistaGestion = (s) => {
  const datos = { ...s.datos }
  delete datos.firma
  datos.anexos = (datos.anexos || []).map(({ nombre, tamano }) => ({ nombre, tamano }))
  if (!datos.anexos.length) delete datos.anexos
  return { ...vistaPublica(s), solicitante: solicitanteDe(s), correoSolicitante: correoDe(s), datos, matriz: s.matriz || null, archivo: Boolean(s.archivo), archivoPdf: Boolean(s.archivo?.pdf), correo: s.correo ? { estado: s.correo.estado, fecha: s.correo.fecha, canal: s.correo.canal, detalle: s.correo.detalle } : null, historial: s.historial }
}

/* ---------- Registro en Google Sheets (reemplaza al correo cuando hay hoja configurada) ---------- */
const PESTANA = { informe_ingreso: 'Informe de Ingreso', orden_servicio: 'Orden de Servicio', prestamo_equipos: 'Prestamo de equipos', ausentismo: 'Ausentismo', incapacidad: 'Incapacidades', comunicaciones: 'Comunicaciones' }
const COL_ESTADO = 1

function filaHoja(sol) {
  const datos = resumen(sol).filter(([k]) => k !== 'Solicitud No.' && k !== 'Tipo')
  const mensaje = sol.datos.mensajeCorreo || sol.datos.cuerpo || ''
  return {
    encabezados: ['Solicitud No.', 'Estado', 'Mensaje del solicitante', 'Correo del solicitante', ...datos.map(([k]) => k), 'Formato Excel'],
    fila: [sol.numero, ESTADOS[sol.estado]?.label || sol.estado, mensaje, correoDe(sol), ...datos.map(([, v]) => v), TIPOS[sol.tipo].documento ? 'Se descarga desde Gestión de solicitudes' : ''],
  }
}

async function registrarEnHoja(sol) {
  const fecha = new Date().toISOString()
  try {
    const { encabezados, fila } = filaHoja(sol)
    await registrarFila(PESTANA[sol.tipo], encabezados, fila)
    return { estado: 'enviado', to: 'Hoja de solicitudes (Google Sheets)', fecha, canal: 'hoja' }
  } catch (e) {
    return { estado: 'error', to: 'Hoja de solicitudes (Google Sheets)', fecha, canal: 'hoja', detalle: e.message }
  }
}

/* ---------- Anexos (archivos que adjunta quien envía ausentismo o incapacidades) ---------- */
const FIRMAS = {
  pdf: (b) => b.subarray(0, 4).toString('latin1') === '%PDF',
  png: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  webp: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  zip: (b) => b[0] === 0x50 && b[1] === 0x4b, // docx y xlsx son archivos zip
  ole: (b) => b.subarray(0, 4).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0])), // doc y xls antiguos
}
const FIRMA_DE = { pdf: 'pdf', png: 'png', jpg: 'jpg', jpeg: 'jpg', webp: 'webp', docx: 'zip', xlsx: 'zip', doc: 'ole', xls: 'ole' }
const nombreSeguro = (n) => String(n).normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\w.-]+/g, '_').slice(-80)

/* Comprueba la firma real de cada archivo y lo guarda; devuelve los datos sin el contenido. */
async function guardarAnexos(id, anexos, desde = 0) {
  const guardados = []
  for (const [i, a] of (anexos || []).entries()) {
    const ext = extensionDe(a.nombre)
    const buf = Buffer.from(String(a.datos), 'base64')
    if (!FIRMAS[FIRMA_DE[ext]]?.(buf)) {
      const e = new Error('Archivo no válido')
      e.fields = { anexos: `«${a.nombre}» no parece ser un archivo ${ext.toUpperCase()} válido.` }
      throw e
    }
    const ruta = `${id}-${desde + i}-${nombreSeguro(a.nombre)}`
    await saveBlob(`solicitudes/anexos/${ruta}`, buf, MIME_POR_EXTENSION[ext])
    guardados.push({ nombre: String(a.nombre).slice(0, 120), tamano: buf.length, mime: MIME_POR_EXTENSION[ext], ruta })
  }
  return guardados
}

/* Préstamo de equipos: se anota en la hoja de respuestas del formulario de activos fijos (una fila por elemento). */
async function registrarPrestamoEnHoja(sol) {
  const d = sol.datos
  const fecha = new Date().toISOString()
  const items = (d.equipos || []).map((e) => ({ tipo: e.tipo, cantidad: e.cantidad, otro: e.otro }))
  const lista = items.map((e) => `${e.cantidad} × ${e.tipo === 'Otro' ? `Otro (${e.otro})` : e.tipo}`).join(', ')
  try {
    await registrarPrestamo({
      numero: sol.numero, marca: fecha, fechaSolicitud: fecha.slice(0, 10), correo: d.correo, nombre: d.nombre, cargo: d.cargo, area: d.area,
      descripcion: `${lista}.${d.observacion ? ` ${d.observacion}` : ''} (Solicitud ${sol.numero} desde la intranet)`,
      desde: d.fechaRequerida, hasta: d.fechaDevolucion, items,
    })
    return { estado: 'enviado', fecha }
  } catch (e) {
    console.error('[hoja] préstamo:', e.message)
    return { estado: 'error', fecha, detalle: e.message }
  }
}

const MIME_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/* Genera el formato en Excel y en PDF, guarda ambos y devuelve lo que se adjunta al correo según el ajuste del administrador. */
async function generarDocumentos(sol) {
  const gen = GENERADORES[sol.tipo]
  const xlsx = await gen.fn(sol)
  const nombre = gen.nombre(sol)
  const archivo = { nombre, ruta: `${sol.id}.xlsx` }
  await saveBlob(`solicitudes/${archivo.ruta}`, xlsx, MIME_XLSX)
  let pdf = null
  try {
    pdf = await excelAPdf(xlsx)
    archivo.pdf = { nombre: nombre.replace(/\.xlsx$/i, '.pdf'), ruta: `${sol.id}.pdf` }
    await saveBlob(`solicitudes/${archivo.pdf.ruta}`, pdf, 'application/pdf')
  } catch (e) {
    console.error('[pdf] no se pudo generar el PDF de', sol.numero, e.message)
  }
  const { formatoDocumentos } = await leerAjustes()
  const adjuntos = []
  if (formatoDocumentos !== 'pdf' || !pdf) adjuntos.push({ filename: nombre, content: xlsx, contentType: MIME_XLSX })
  if (formatoDocumentos !== 'excel' && pdf) adjuntos.push({ filename: archivo.pdf.nombre, content: pdf, contentType: 'application/pdf' })
  return { archivo, adjuntos, formato: pdf ? formatoDocumentos : 'excel' }
}

/* Incapacidades: además del correo, se anota en la matriz de seguimiento (FT-OP-35). Un reenvío no vuelve a anotarla. */
async function registrarEnMatriz(sol) {
  const fecha = new Date().toISOString()
  if (!matrizIncapacidadesActiva) return { estado: 'error', fecha, detalle: 'No hay una cuenta de Google válida configurada (GOOGLE_SERVICE_ACCOUNT_JSON).' }
  try {
    const r = await registrarIncapacidadMatriz({ cedula: sol.datos.identificacion, nombre: sol.datos.nombre, caso: sol.datos.caso, eps: sol.datos.eps, fecha: sol.creada })
    return { estado: 'enviado', fecha, ...r }
  } catch (e) {
    console.error('[hoja] matriz de incapacidades:', e.message)
    return { estado: 'error', fecha, detalle: e.message }
  }
}

/* Genera documento y registro (hoja o correo); guarda el resultado en la solicitud. */
async function procesar(id, { reenviarAprobaciones = false } = {}) {
  const items = (await readJson(FILE, VACIO)).items
  const sol = items.find((s) => s.id === id)
  const tipo = TIPOS[sol.tipo]
  const attachments = []
  let archivo = sol.archivo
  let formato = 'excel'

  if (tipo.documento) {
    const docs = await generarDocumentos(sol)
    archivo = docs.archivo
    formato = docs.formato
    attachments.push(...docs.adjuntos)
  }

  /* Ausentismo e incapacidades siempre van por correo al buzón de incapacidades (con anexos); si hay hoja, además se anotan allí. */
  let correo
  if (sol.tipo === 'prestamo_equipos') {
    /* Va a la hoja de control de activos fijos Y por correo al responsable de activos fijos. */
    /* Sin cuenta de Google válida no se puede escribir en la hoja: se marca como error (visible en Gestión) en vez de omitirlo. */
    const hoja = hojaPrestamosActiva ? await registrarPrestamoEnHoja(sol) : { estado: 'error', detalle: 'No hay una cuenta de Google válida configurada (GOOGLE_SERVICE_ACCOUNT_JSON), así que no se pudo llenar la hoja de préstamos.' }
    const mail = await enviar({ id: sol.numero, to: destinatario(sol.tipo, sol.datos), replyTo: correoDe(sol), attachments, ...componerCorreo(sol, { modo: MAIL.modo, formato }) })
    correo = { ...mail, estado: hoja?.estado === 'error' ? 'error' : mail.estado, detalle: [hoja?.detalle && `Hoja: ${hoja.detalle}`, mail.detalle].filter(Boolean).join(' · ') || undefined }
  } else if (tipo.anexos) {
    for (const a of sol.datos.anexos || []) {
      const blob = await readBlob(`solicitudes/anexos/${a.ruta}`)
      if (blob) attachments.push({ filename: a.nombre, content: blob.data, contentType: a.mime })
    }
    const texto = componerCorreo(sol, { modo: MAIL.modo, formato })
    const enlaces = (sol.datos.enlaces || []).map((u) => String(u).trim())
    if (enlaces.length) {
      texto.text += `\n\nEnlaces:\n${enlaces.join('\n')}`
      texto.html = texto.html.replace('</body>', `<p style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;padding:0 24px 24px"><b>Enlaces:</b><br>${enlaces.map((u) => `<a href="${u.replace(/"/g, '%22')}">${u.replace(/</g, '&lt;')}</a>`).join('<br>')}</p></body>`)
    }
    correo = await enviar({ id: sol.numero, to: destinatario(sol.tipo, sol.datos), replyTo: correoDe(sol), attachments, ...texto })
    if (hojaActiva) await registrarEnHoja(sol).catch(() => {})
  } else {
    correo = await enviar({ id: sol.numero, to: destinatario(sol.tipo, sol.datos), replyTo: correoDe(sol), attachments, ...componerCorreo(sol, { modo: MAIL.modo, formato }) })
    if (hojaActiva) await registrarEnHoja(sol).catch(() => {})
  }

  const matriz = sol.tipo === 'incapacidad' ? (sol.matriz?.estado === 'enviado' ? sol.matriz : await registrarEnMatriz(sol)) : null

  /* Permisos: el jefe directo y la gerencia reciben su correo con los botones Aprobar / Rechazar. */
  const envios = sol.tipo === 'ausentismo' ? await notificarAprobadores(sol, reenviarAprobaciones) : {}

  return update(FILE, VACIO, (db) => {
    const s = db.items.find((x) => x.id === id)
    s.archivo = archivo
    s.correo = correo
    if (matriz) s.matriz = matriz
    for (const a of s.aprobaciones || []) if (envios[a.token]) a.envio = envios[a.token]
    s.actualizada = new Date().toISOString()
    return s
  })
}

/* Envía el correo de aprobación a quienes aún no han decidido (y no lo han recibido, salvo que se pida reenviar). */
async function notificarAprobadores(sol, reenviar) {
  const envios = {}
  if (estadoGlobal(sol.aprobaciones) === 'rechazada') return envios
  for (const a of sol.aprobaciones || []) {
    if (a.estado !== 'pendiente' || (!reenviar && a.envio?.estado === 'enviado')) continue
    const mail = await enviar({ id: `${sol.numero}-${a.rol}`, to: divertir(a.correo), replyTo: correoDe(sol), ...correoAprobacion(sol, a, { modo: MAIL.modo }) })
    envios[a.token] = { estado: mail.estado, fecha: mail.fecha, canal: mail.canal, detalle: mail.detalle }
  }
  return envios
}

/* Cuando ya hay resultado (aprobado por ambos o rechazado): se regenera el formato con las aprobaciones
   incrustadas y se avisa a quien solicitó y a Talento Humano. */
async function notificarResultado(id) {
  const sol = (await readJson(FILE, VACIO)).items.find((s) => s.id === id)
  if (!sol) return
  const { archivo, adjuntos } = await generarDocumentos(sol)
  const para = [...new Set([divertir(correoDe(sol)), destinatario('ausentismo', sol.datos)])].join(', ')
  const mail = await enviar({ id: `${sol.numero}-resultado`, to: para, attachments: adjuntos, ...correoResultado(sol, { modo: MAIL.modo }) })
  await update(FILE, VACIO, (db) => {
    const s = db.items.find((x) => x.id === id)
    if (!s) return
    s.archivo = archivo
    s.correoResultado = { estado: mail.estado, fecha: mail.fecha, canal: mail.canal, detalle: mail.detalle }
  })
}

/* Lo que ve quien aprueba: el detalle de la solicitud y el estado de cada decisión (sin tokens ni correos). */
function vistaAprobador(s, ap) {
  const anexos = (s.datos.anexos || []).map(({ nombre, tamano }, n) => ({ n, nombre, tamano }))
  return {
    numero: s.numero,
    tipoNombre: TIPOS[s.tipo].nombre,
    creada: s.creada,
    estado: s.estado,
    resultado: estadoGlobal(s.aprobaciones),
    solicitante: s.datos.solicitanteNombre,
    detalle: resumenSolicitud(s).filter(([k]) => !['Tipo', 'Anexos', 'Enlaces'].includes(k)).map(([k, v]) => ({ k, v: String(v) })),
    anexos,
    enlaces: s.datos.enlaces || [],
    modificada: s.modificada || null,
    mi: { etiqueta: ap.etiqueta, area: ap.area, estado: ap.estado, fecha: ap.fecha, comentario: ap.comentario },
    aprobaciones: vistaAprobaciones(s),
  }
}

/* Límite simple contra envíos masivos: 20 solicitudes por IP cada hora. */
const envios = new Map()
function limitado(ip) {
  const now = Date.now()
  const list = (envios.get(ip) || []).filter((t) => now - t < 3600e3)
  list.push(now)
  envios.set(ip, list)
  return list.length > 20
}

export function solicitudesRouter({ requireAuth, requireAdmin, requireTi, requireIncapacidades, requireGestion }) {
  const r = express.Router()

  r.get('/solicitudes/config', (_req, res) => {
    res.json({ glpiUrl: URL_GLPI, canal: 'correo', modoCorreo: MAIL.modo, smtp: smtpActivo })
  })

  /* Actualizar una solicitud ya registrada: quien la envió (número + correo) añade una nota y documentos.
     Queda en el historial con «Actualizado el», y los responsables reciben un correo con lo nuevo. */
  const actualizaciones = limitador({ ventana: 10 * 60e3, max: 30 })
  r.post('/solicitudes/actualizar', actualizaciones, async (req, res) => {
    const numero = String(req.body?.numero || '').trim().toUpperCase()
    const correo = String(req.body?.correo || '').trim().toLowerCase()
    const nota = String(req.body?.nota || '').trim()
    const enlaces = (Array.isArray(req.body?.enlaces) ? req.body.enlaces : []).map((u) => String(u).trim())
    const nuevos = Array.isArray(req.body?.anexos) ? req.body.anexos : []
    if (!numero || !correo) return res.status(400).json({ error: 'Escribe el número de solicitud y el correo con el que la registraste.' })
    const { items } = await readJson(FILE, VACIO)
    const previa = items.find((s) => s.numero === numero && correoDe(s) === correo)
    if (!previa) return res.status(404).json({ error: 'No encontramos una solicitud con ese número y correo.' })

    const fields = {}
    if (nota.length > 1500) fields.nota = 'Máximo 1500 caracteres.'
    if (!nota && !nuevos.length && !enlaces.length) fields.nota = 'Escribe una nota o agrega al menos un documento o enlace.'
    validarAnexos({ anexos: nuevos, enlaces }, fields)
    const yaHay = (previa.datos.anexos || []).length
    if (yaHay + nuevos.length > 20) fields.anexos = 'La solicitud ya tiene demasiados archivos (máximo 20 en total).'
    if (Object.keys(fields).length) return res.status(400).json({ error: 'Revisa los campos marcados.', fields })

    let guardados
    try {
      guardados = await guardarAnexos(previa.id, nuevos, yaHay)
    } catch (e) {
      if (e.fields) return res.status(400).json({ error: 'Revisa los archivos anexos.', fields: e.fields })
      throw e
    }
    const ahora = new Date().toISOString()
    const sol = await update(FILE, VACIO, (db) => {
      const s = db.items.find((x) => x.id === previa.id)
      s.datos.anexos = [...(s.datos.anexos || []), ...guardados]
      s.datos.enlaces = [...(s.datos.enlaces || []), ...enlaces]
      s.modificada = ahora
      s.actualizada = ahora
      const partes = [nota, guardados.length ? `Agregó ${guardados.length} archivo(s): ${guardados.map((a) => a.nombre).join(', ')}.` : '', enlaces.length ? `Agregó ${enlaces.length} enlace(s).` : ''].filter(Boolean)
      s.historial.push({ estado: s.estado, fecha: ahora, comentario: `Actualizado por quien solicita: ${partes.join(' ')}`.slice(0, 600), por: solicitanteDe(s) })
      return s
    })

    /* Aviso a los responsables con lo nuevo (los archivos nuevos van adjuntos). */
    let correoAviso = null
    try {
      const attachments = []
      for (const a of guardados) {
        const blob = await readBlob(`solicitudes/anexos/${a.ruta}`)
        if (blob) attachments.push({ filename: a.nombre, content: blob.data, contentType: a.mime })
      }
      correoAviso = await enviar({ id: `${sol.numero}-actualizacion`, to: destinatario(sol.tipo, sol.datos), replyTo: correoDe(sol), attachments, ...correoActualizacion(sol, { nota, anexos: guardados, enlaces, modo: MAIL.modo }) })
    } catch (e) {
      console.error('[solicitudes] no se pudo avisar la actualización de', sol.numero, e.message)
    }
    res.json({ ...vistaPublica(sol), aviso: correoAviso && correoAviso.estado === 'error' ? 'La información quedó guardada, pero no se pudo avisar por correo. Gestión la verá en la solicitud.' : undefined })
  })

  /* Registrar una solicitud */
  r.post('/solicitudes/:tipo', async (req, res) => {
    const tipo = req.params.tipo
    if (!Object.hasOwn(TIPOS, tipo)) return res.status(404).json({ error: 'Tipo de solicitud desconocido.' })
    if (limitado(req.ip)) return res.status(429).json({ error: 'Has enviado muchas solicitudes seguidas. Intenta más tarde.' })
    let datos = req.body || {}
    let cfgAprobadores
    if (tipo === 'ausentismo') {
      cfgAprobadores = await leerAprobadores()
      if (datos.jefeArea !== 'otro') { datos = { ...datos }; delete datos.jefeOtroNombre; delete datos.jefeOtroCorreo }
    }
    const errores = validar(tipo, datos)
    /* La EPS puede ser una de la lista (se guarda con la escritura de la hoja) u otra escrita por la persona. */
    if (tipo === 'incapacidad' && !errores.eps) {
      const escrita = String(datos.eps).replace(/\s+/g, ' ').replace(/^[=+\-@]+/, '').trim()
      const quitar = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      const lista = (await listarEps()) || EPS_RESPALDO
      datos.eps = lista.find((e) => quitar(e) === quitar(escrita)) || escrita.toUpperCase()
      if (datos.eps.length < 2) errores.eps = 'Escribe el nombre de tu EPS.'
    }
    if (tipo === 'ausentismo' && !errores.jefeArea && !jefeValido(datos, cfgAprobadores)) errores.jefeArea = 'Esa opción ya no está disponible. Elige otra.'
    if (Object.keys(errores).length) return res.status(400).json({ error: 'Revisa los campos marcados.', fields: errores })
    if (tipo === 'ausentismo') datos = { ...datos, jefe: resolverJefe(datos, cfgAprobadores) }

    const id = crypto.randomUUID()
    if (TIPOS[tipo].anexos) {
      try {
        datos = { ...datos, anexos: await guardarAnexos(id, datos.anexos), enlaces: (datos.enlaces || []).map((u) => String(u).trim()) }
      } catch (e) {
        if (e.fields) return res.status(400).json({ error: 'Revisa los archivos anexos.', fields: e.fields })
        throw e
      }
    } else {
      delete datos.anexos
      delete datos.enlaces
    }

    const ahora = new Date().toISOString()
    const sol = await update(FILE, VACIO, (db) => {
      const serie = `${TIPOS[tipo].prefijo}-${new Date().getFullYear()}`
      db.consecutivos[serie] = (db.consecutivos[serie] || 0) + 1
      const s = {
        id,
        numero: `${serie}-${String(db.consecutivos[serie]).padStart(4, '0')}`,
        tipo,
        estado: 'enviada',
        creada: ahora,
        actualizada: ahora,
        datos,
        archivo: null,
        correo: null,
        historial: [{ estado: 'enviada', fecha: ahora, comentario: tipo === 'ausentismo' ? 'Solicitud registrada. Pendiente de aprobación del jefe directo y de la gerencia.' : 'Solicitud registrada desde la intranet.', por: solicitanteDe({ tipo, datos }) }],
      }
      if (tipo === 'ausentismo') s.aprobaciones = crearAprobaciones(datos, cfgAprobadores)
      db.items.push(s)
      return s
    })

    try {
      const final = await procesar(sol.id)
      res.status(201).json(vistaPublica(final))
    } catch (e) {
      console.error('[solicitudes] error al procesar', sol.numero, e)
      res.status(201).json({ ...vistaPublica(sol), aviso: 'La solicitud quedó registrada, pero hubo un problema al generar el documento o el correo. Gestión lo revisará.' })
    }
  })

  /* Consulta del solicitante: número + correo con el que la registró. */
  const consultas = limitador({ ventana: 10 * 60e3, max: 60 })
  r.get('/solicitudes/consulta', consultas, async (req, res) => {
    /* Búsqueda por cédula o por correo (cualquiera de los dos): devuelve todas las solicitudes de esa persona. */
    const dato = String(req.query.dato || '').trim().slice(0, 120)
    if (dato) {
      const esCorreo = dato.includes('@')
      const limpio = (v) => String(v ?? '').replace(/[^0-9a-z]/gi, '').toLowerCase()
      const buscado = esCorreo ? dato.toLowerCase() : limpio(dato)
      if (!esCorreo && buscado.length < 5) return res.status(400).json({ error: 'Escribe tu número de cédula completo o tu correo.' })
      const { items } = await readJson(FILE, VACIO)
      const propias = items.filter((s) => (esCorreo ? correoDe(s) === buscado : cedulasDe(s).some((v) => v && limpio(v) === buscado)))
      if (!propias.length) return res.status(404).json({ error: 'No encontramos solicitudes con ese dato.' })
      return res.json(propias.slice().reverse().slice(0, 50).map(vistaPublica))
    }
    const numero = String(req.query.numero || '').trim().toUpperCase()
    const correo = String(req.query.correo || '').trim().toLowerCase()
    if (!numero || !correo) return res.status(400).json({ error: 'Escribe el número de solicitud y tu correo.' })
    const { items } = await readJson(FILE, VACIO)
    const sol = items.find((s) => s.numero === numero && correoDe(s) === correo)
    if (!sol) return res.status(404).json({ error: 'No encontramos una solicitud con ese número y correo.' })
    res.json(vistaPublica(sol))
  })

  /* Todas las solicitudes de un correo (historial del solicitante). */
  r.get('/solicitudes/mias', consultas, async (req, res) => {
    const correo = String(req.query.correo || '').trim().toLowerCase()
    const numeros = String(req.query.numeros || '').split(',').map((n) => n.trim().toUpperCase()).filter(Boolean)
    if (!correo || !numeros.length) return res.json([])
    const { items } = await readJson(FILE, VACIO)
    res.json(items.filter((s) => numeros.includes(s.numero) && correoDe(s) === correo).reverse().map(vistaPublica))
  })

  /* EPS del formulario de incapacidades: la lista vigente de la matriz (o la de respaldo). */
  r.get('/solicitudes/eps', async (_req, res) => {
    res.set('Cache-Control', 'no-store')
    res.json({ eps: (await listarEps()) || EPS_RESPALDO })
  })

  /* Opciones de «jefe directo» del formulario (sin correos). */
  r.get('/solicitudes/jefes', async (_req, res) => {
    const cfg = await leerAprobadores()
    res.set('Cache-Control', 'no-store')
    res.json({ jefes: cfg.jefes.map(({ id, nombre }) => ({ id, nombre })) })
  })

  /* El administrador elige en qué formato llegan los documentos por correo. */
  r.get('/admin/ajustes-solicitudes', requireAuth, requireAdmin, async (_req, res) => {
    res.set('Cache-Control', 'no-store')
    res.json({ ...(await leerAjustes()), formatos: FORMATOS_DOCUMENTO })
  })
  r.put('/admin/ajustes-solicitudes', requireAuth, requireAdmin, async (req, res) => {
    const formatoDocumentos = String(req.body?.formatoDocumentos || '')
    if (!FORMATOS_DOCUMENTO.includes(formatoDocumentos)) return res.status(400).json({ error: 'Elige Excel, PDF o ambos.' })
    res.json({ ...(await guardarAjustes({ formatoDocumentos }, req.user.name || req.user.username)), formatos: FORMATOS_DOCUMENTO })
  })

  /* TI (y el administrador) decide a quién le llega cada tipo de solicitud: apaga los de por defecto o suma otros correos. */
  r.get('/admin/correos', requireAuth, requireTi, (_req, res) => {
    res.set('Cache-Control', 'no-store')
    res.json(vistaCorreos())
  })
  r.put('/admin/correos/:ruta', requireAuth, requireTi, async (req, res) => {
    const { valor, error } = validarRuta(req.params.ruta, req.body)
    if (error) return res.status(400).json({ error })
    res.json(await guardarRuta(req.params.ruta, valor, req.user.name || req.user.username))
  })

  /* ---------- Perfil de incapacidades: seguimiento de lo que llega por la intranet y lectura de la matriz FT-OP-35 ---------- */
  const errorMatriz = (res, e) => res.status(e.status || 502).json({ error: e.status ? e.message : `No se pudo leer la matriz: ${e.message}` })
  const anioDe = (v) => (/^\d{4}$/.test(String(v)) ? String(v) : String(new Date().getFullYear()))

  r.get('/incapacidades/matriz', requireAuth, requireIncapacidades, async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      res.json(await listaMatriz(anioDe(req.query.anio), { refrescar: req.query.refrescar === '1' }))
    } catch (e) {
      errorMatriz(res, e)
    }
  })
  r.get('/incapacidades/matriz/:anio/:fila', requireAuth, requireIncapacidades, async (req, res) => {
    res.set('Cache-Control', 'no-store')
    if (!/^\d{1,5}$/.test(req.params.fila)) return res.status(400).json({ error: 'Fila no válida.' })
    try {
      res.json(await detalleMatriz(anioDe(req.params.anio), req.params.fila))
    } catch (e) {
      errorMatriz(res, e)
    }
  })

  /* Las incapacidades enviadas por la intranet, cada una con lo que dice hoy su fila de la matriz. */
  r.get('/incapacidades/solicitudes', requireAuth, requireIncapacidades, async (_req, res) => {
    res.set('Cache-Control', 'no-store')
    const { items } = await readJson(FILE, VACIO)
    const propias = items.filter((s) => s.tipo === 'incapacidad').reverse()
    const salida = []
    for (const s of propias) {
      const v = vistaGestion(s)
      const anio = String(s.matriz?.pestana || '').match(/(\d{4})/)?.[1]
      v.enMatriz = s.matriz?.fila && anio ? await resumenFila(anio, s.matriz.fila) : null
      salida.push(v)
    }
    res.json(salida)
  })
  r.post('/incapacidades/solicitudes/:id/notas', requireAuth, requireIncapacidades, async (req, res) => {
    const texto = String(req.body?.texto || '').replace(/\s+\n/g, '\n').trim().slice(0, 600)
    if (texto.length < 2) return res.status(400).json({ error: 'Escribe la nota de seguimiento.' })
    const sol = await update(FILE, VACIO, (db) => {
      const s = db.items.find((x) => x.id === req.params.id && x.tipo === 'incapacidad')
      if (!s) return null
      const fecha = new Date().toISOString()
      s.actualizada = fecha
      s.historial.push({ estado: s.estado, fecha, comentario: texto, por: req.user.name || req.user.username, nota: true })
      return s
    })
    if (!sol) return res.status(404).json({ error: 'La incapacidad no existe.' })
    res.json(vistaGestion(sol))
  })

  /* El administrador gestiona los correos de los jefes directos y de la gerencia. */
  r.get('/admin/aprobadores', requireAuth, requireAdmin, async (_req, res) => {
    res.set('Cache-Control', 'no-store')
    res.json(await leerAprobadores())
  })
  r.put('/admin/aprobadores', requireAuth, requireAdmin, async (req, res) => {
    const { valor, fields } = validarAprobadores(req.body)
    if (fields) return res.status(400).json({ error: 'Revisa los campos marcados.', fields })
    res.json(await guardarAprobadores(valor, req.user.name || req.user.username))
  })

  /* ---------- Aprobación de permisos (enlace personal que llega en el correo del jefe directo y de la gerencia) ---------- */
  const aprobLimite = limitador({ ventana: 10 * 60e3, max: 80 })
  const buscarAprobacion = async (token) => {
    if (!TOKEN.test(String(token))) return {}
    const sol = (await readJson(FILE, VACIO)).items.find((x) => x.aprobaciones?.some((a) => a.token === token))
    return { sol, ap: sol?.aprobaciones.find((a) => a.token === token) }
  }

  r.get('/aprobaciones/:token', aprobLimite, async (req, res) => {
    const { sol, ap } = await buscarAprobacion(req.params.token)
    if (!sol) return res.status(404).json({ error: 'Este enlace no es válido o ya no está disponible.' })
    res.set('Cache-Control', 'no-store')
    res.json(vistaAprobador(sol, ap))
  })

  r.get('/aprobaciones/:token/anexos/:n', aprobLimite, async (req, res) => {
    const { sol } = await buscarAprobacion(req.params.token)
    const a = sol?.datos?.anexos?.[Number(req.params.n)]
    if (!a) return res.status(404).json({ error: 'El anexo no existe.' })
    const blob = await readBlob(`solicitudes/anexos/${a.ruta}`)
    if (!blob) return res.status(404).json({ error: 'El anexo ya no está disponible.' })
    res.set({ 'Content-Type': a.mime || 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(a.nombre)}`, 'X-Content-Type-Options': 'nosniff' })
    res.send(blob.data)
  })

  r.post('/aprobaciones/:token', aprobLimite, async (req, res) => {
    const token = String(req.params.token)
    if (!TOKEN.test(token)) return res.status(404).json({ error: 'Este enlace no es válido o ya no está disponible.' })
    const decision = String(req.body?.decision || '')
    if (decision !== 'aprobada' && decision !== 'rechazada') return res.status(400).json({ error: 'Elige Aprobar o Rechazar.' })
    const comentario = String(req.body?.comentario || '').trim().slice(0, 400)
    if (decision === 'rechazada' && comentario.length < 5) return res.status(400).json({ error: 'Cuéntanos brevemente el motivo del rechazo.', fields: { comentario: 'Escribe el motivo (mínimo 5 caracteres).' } })

    /* La decisión se registra dentro de la actualización atómica: dos clics o dos personas a la vez no se pisan. */
    const r1 = await update(FILE, VACIO, (db) => {
      const sol = db.items.find((x) => x.aprobaciones?.some((a) => a.token === token))
      if (!sol) return { error: [404, 'Este enlace no es válido o ya no está disponible.'] }
      const ap = sol.aprobaciones.find((a) => a.token === token)
      if (ap.estado !== 'pendiente') return { error: [409, 'Ya registraste tu decisión en esta solicitud.'], sol, ap }
      if (estadoGlobal(sol.aprobaciones) === 'rechazada') return { error: [409, 'Esta solicitud ya fue rechazada, por lo que no necesita más decisiones.'], sol, ap }
      const fecha = new Date().toISOString()
      ap.estado = decision
      ap.fecha = fecha
      ap.comentario = comentario
      const global = estadoGlobal(sol.aprobaciones)
      sol.estado = global === 'pendiente' ? 'en_proceso' : global
      sol.actualizada = fecha
      const quien = `${ap.etiqueta}${ap.area ? ` (${ap.area})` : ''}`
      sol.historial.push({
        estado: sol.estado,
        fecha,
        comentario: `${quien} ${decision === 'aprobada' ? 'aprobó' : 'rechazó'} el permiso${comentario ? `: ${comentario}` : '.'}${global === 'pendiente' ? ' Falta la decisión de la otra persona.' : ''}`,
        por: ap.etiqueta,
      })
      return { sol, ap, final: global !== 'pendiente' }
    })
    if (r1.error && !r1.sol) return res.status(r1.error[0]).json({ error: r1.error[1] })
    if (r1.error) return res.status(r1.error[0]).json({ error: r1.error[1], ...vistaAprobador(r1.sol, r1.ap) })

    if (hojaActiva) actualizarCelda(PESTANA[r1.sol.tipo], r1.sol.numero, COL_ESTADO, ESTADOS[r1.sol.estado].label).catch((e) => console.warn('[hoja] no se actualizó el estado:', e.message))
    if (r1.final) await notificarResultado(r1.sol.id).catch((e) => console.error('[solicitudes] no se pudo enviar el resultado', r1.sol.numero, e.message))
    res.json(vistaAprobador(r1.sol, r1.ap))
  })

  /* ---------- Gestión (requiere sesión) ---------- */
  /* Cada perfil gestiona solo lo que le llega: TI y administradores todas; Comunicaciones las de comunicaciones;
     Incapacidades las de incapacidad (datos de salud: nadie más las ve). */
  const TIPOS_DE_ROL = { gestor: ['comunicaciones'], incapacidades: ['incapacidad'] }
  const rolDeGestion = (u) => (['gestor', 'ti', 'admin', 'incapacidades'].includes(u?.role) ? u.role : 'gestor')
  const puedeGestionar = (u, sol) => {
    const rol = rolDeGestion(u)
    return rol === 'ti' || rol === 'admin' || Boolean(sol && TIPOS_DE_ROL[rol]?.includes(sol.tipo))
  }
  /* Guarda para las rutas que actúan sobre una solicitud concreta (:id). */
  async function gestionaEstaSolicitud(req, res, next) {
    const { items } = await readJson(FILE, VACIO)
    const sol = items.find((s) => s.id === req.params.id)
    if (!sol) return res.status(404).json({ error: 'La solicitud no existe.' })
    if (!puedeGestionar(req.user, sol)) return res.status(403).json({ error: 'Tu perfil no gestiona esta solicitud.' })
    return next()
  }

  r.get('/admin/solicitudes', requireAuth, requireGestion, async (req, res) => {
    const { items } = await readJson(FILE, VACIO)
    res.json([...items].reverse().filter((s) => puedeGestionar(req.user, s)).map(vistaGestion))
  })

  r.patch('/admin/solicitudes/:id/estado', requireAuth, gestionaEstaSolicitud, async (req, res) => {
    const estado = String(req.body?.estado || '')
    if (!ESTADOS[estado]) return res.status(400).json({ error: 'Estado no válido.' })
    const comentario = String(req.body?.comentario || '').trim().slice(0, 400)
    const sol = await update(FILE, VACIO, (db) => {
      const s = db.items.find((x) => x.id === req.params.id)
      if (!s) return null
      const fecha = new Date().toISOString()
      s.estado = estado
      s.actualizada = fecha
      s.historial.push({ estado, fecha, comentario, por: req.user.name || req.user.username })
      return s
    })
    if (!sol) return res.status(404).json({ error: 'La solicitud no existe.' })
    if (hojaActiva && sol.tipo !== 'prestamo_equipos') actualizarCelda(PESTANA[sol.tipo], sol.numero, COL_ESTADO, ESTADOS[estado].label).catch((e) => console.warn('[hoja] no se actualizó el estado:', e.message))
    res.json(vistaGestion(sol))
  })

  r.post('/admin/solicitudes/:id/reenviar', requireAuth, requireGestion, gestionaEstaSolicitud, async (req, res) => {
    const { items } = await readJson(FILE, VACIO)
    if (!items.some((s) => s.id === req.params.id)) return res.status(404).json({ error: 'La solicitud no existe.' })
    try {
      res.json(vistaGestion(await procesar(req.params.id, { reenviarAprobaciones: true })))
    } catch (e) {
      res.status(500).json({ error: `No se pudo regenerar: ${e.message}` })
    }
  })

  r.get('/admin/solicitudes/:id/anexos/:n', requireAuth, gestionaEstaSolicitud, async (req, res) => {
    const { items } = await readJson(FILE, VACIO)
    const a = items.find((s) => s.id === req.params.id)?.datos?.anexos?.[Number(req.params.n)]
    if (!a) return res.status(404).json({ error: 'El anexo no existe.' })
    const blob = await readBlob(`solicitudes/anexos/${a.ruta}`)
    if (!blob) return res.status(404).json({ error: 'El anexo ya no está disponible.' })
    res.set({ 'Content-Type': a.mime || 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(a.nombre)}`, 'X-Content-Type-Options': 'nosniff' })
    res.send(blob.data)
  })

  r.get('/admin/solicitudes/:id/archivo', requireAuth, requireGestion, gestionaEstaSolicitud, async (req, res) => {
    const { items } = await readJson(FILE, VACIO)
    const sol = items.find((s) => s.id === req.params.id)
    if (!sol?.archivo) return res.status(404).json({ error: 'Esta solicitud no tiene archivo.' })
    const pdf = req.query.formato === 'pdf'
    const f = pdf ? sol.archivo.pdf : sol.archivo
    if (!f) return res.status(404).json({ error: 'Esta solicitud no tiene PDF. Usa «reenviar» para regenerarlo.' })
    const blob = await readBlob(`solicitudes/${f.ruta}`)
    if (!blob) return res.status(404).json({ error: 'El archivo ya no está disponible. Usa «reenviar» para regenerarlo.' })
    res.set({
      'Content-Type': pdf ? 'application/pdf' : MIME_XLSX,
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.nombre)}`,
    })
    res.send(blob.data)
  })

  return r
}
