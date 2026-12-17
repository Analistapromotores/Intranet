/* API de Solicitudes: registro público, consulta por el solicitante y gestión con sesión. */
import express from 'express'
import crypto from 'node:crypto'
import { MAIL, URL_GLPI, destinatario, divertir } from '../config.js'
import { dataPath, readBlob, readJson, saveBlob, update } from '../store.js'
import { ESTADOS, TIPOS, validar } from '../../shared/solicitudes.js'
import { GENERADORES } from './documents.js'
import { componerCorreo, resumen } from './email.js'
import { limitador } from '../seguridad.js'
import { MOTIVOS } from '../../shared/salas.js'
import { CASOS_INCAPACIDAD, MIME_POR_EXTENSION, extensionDe } from '../../shared/incapacidades.js'
import { enviar, smtpActivo } from './mailer.js'
import { TOKEN, correoAprobacion, correoResultado, crearAprobaciones, estadoGlobal, vistaAprobaciones } from './aprobaciones.js'
import { resumen as resumenSolicitud } from './email.js'
import { guardarAprobadores, jefeValido, leerAprobadores, resolverJefe, validarAprobadores } from './aprobadores.js'
import { actualizarCelda, hojaActiva, hojaPrestamosActiva, registrarFila, registrarPrestamo } from './sheets.js'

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
  if (sol.tipo === 'ausentismo') return `${MOTIVOS.find(([k]) => k === d.motivo)?.[1] || 'Ausentismo'} · ${(d.colaboradores || []).map((c) => c.nombre).join(', ')}`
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
  correo: s.correo ? { estado: s.correo.estado, fecha: s.correo.fecha, canal: s.correo.canal } : null,
  historial: s.historial.map(({ estado, fecha, comentario }) => ({ estado, fecha, comentario })),
  ...(s.aprobaciones ? { aprobaciones: vistaAprobaciones(s) } : {}),
})

const vistaGestion = (s) => {
  const datos = { ...s.datos }
  delete datos.firma
  datos.anexos = (datos.anexos || []).map(({ nombre, tamano }) => ({ nombre, tamano }))
  if (!datos.anexos.length) delete datos.anexos
  return { ...vistaPublica(s), solicitante: solicitanteDe(s), correoSolicitante: correoDe(s), datos, archivo: Boolean(s.archivo), correo: s.correo ? { estado: s.correo.estado, fecha: s.correo.fecha, canal: s.correo.canal, detalle: s.correo.detalle } : null, historial: s.historial }
}

/* ---------- Registro en Google Sheets (reemplaza al correo cuando hay hoja configurada) ---------- */
const PESTANA = { informe_ingreso: 'Informe de Ingreso', orden_servicio: 'Orden de Servicio', prestamo_equipos: 'Prestamo de equipos', ausentismo: 'Ausentismo', incapacidad: 'Incapacidades' }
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
async function guardarAnexos(id, anexos) {
  const guardados = []
  for (const [i, a] of (anexos || []).entries()) {
    const ext = extensionDe(a.nombre)
    const buf = Buffer.from(String(a.datos), 'base64')
    if (!FIRMAS[FIRMA_DE[ext]]?.(buf)) {
      const e = new Error('Archivo no válido')
      e.fields = { anexos: `«${a.nombre}» no parece ser un archivo ${ext.toUpperCase()} válido.` }
      throw e
    }
    const ruta = `${id}-${i}-${nombreSeguro(a.nombre)}`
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

/* Genera documento y registro (hoja o correo); guarda el resultado en la solicitud. */
async function procesar(id, { reenviarAprobaciones = false } = {}) {
  const items = (await readJson(FILE, VACIO)).items
  const sol = items.find((s) => s.id === id)
  const tipo = TIPOS[sol.tipo]
  const attachments = []
  let archivo = sol.archivo

  if (tipo.documento) {
    const gen = GENERADORES[sol.tipo]
    const buffer = await gen.fn(sol)
    archivo = { nombre: gen.nombre(sol), ruta: `${sol.id}.xlsx` }
    await saveBlob(`solicitudes/${archivo.ruta}`, buffer, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    attachments.push({ filename: archivo.nombre, content: buffer, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  }

  /* Ausentismo e incapacidades siempre van por correo al buzón de incapacidades (con anexos); si hay hoja, además se anotan allí. */
  let correo
  if (sol.tipo === 'prestamo_equipos') {
    /* Va a la hoja de control de activos fijos Y por correo al responsable de activos fijos. */
    /* Sin cuenta de Google válida no se puede escribir en la hoja: se marca como error (visible en Gestión) en vez de omitirlo. */
    const hoja = hojaPrestamosActiva ? await registrarPrestamoEnHoja(sol) : { estado: 'error', detalle: 'No hay una cuenta de Google válida configurada (GOOGLE_SERVICE_ACCOUNT_JSON), así que no se pudo llenar la hoja de préstamos.' }
    const mail = await enviar({ id: sol.numero, to: destinatario(sol.tipo), replyTo: correoDe(sol), attachments, ...componerCorreo(sol, { modo: MAIL.modo }) })
    correo = { ...mail, estado: hoja?.estado === 'error' ? 'error' : mail.estado, detalle: [hoja?.detalle && `Hoja: ${hoja.detalle}`, mail.detalle].filter(Boolean).join(' · ') || undefined }
  } else if (tipo.anexos) {
    for (const a of sol.datos.anexos || []) {
      const blob = await readBlob(`solicitudes/anexos/${a.ruta}`)
      if (blob) attachments.push({ filename: a.nombre, content: blob.data, contentType: a.mime })
    }
    const texto = componerCorreo(sol, { modo: MAIL.modo })
    const enlaces = (sol.datos.enlaces || []).map((u) => String(u).trim())
    if (enlaces.length) {
      texto.text += `\n\nEnlaces:\n${enlaces.join('\n')}`
      texto.html = texto.html.replace('</body>', `<p style="font-family:Segoe UI,Arial,sans-serif;font-size:14px;padding:0 24px 24px"><b>Enlaces:</b><br>${enlaces.map((u) => `<a href="${u.replace(/"/g, '%22')}">${u.replace(/</g, '&lt;')}</a>`).join('<br>')}</p></body>`)
    }
    correo = await enviar({ id: sol.numero, to: destinatario(sol.tipo), replyTo: correoDe(sol), attachments, ...texto })
    if (hojaActiva) await registrarEnHoja(sol).catch(() => {})
  } else {
    correo = await enviar({ id: sol.numero, to: destinatario(sol.tipo), replyTo: correoDe(sol), attachments, ...componerCorreo(sol, { modo: MAIL.modo }) })
    if (hojaActiva) await registrarEnHoja(sol).catch(() => {})
  }

  /* Permisos: el jefe directo y la gerencia reciben su correo con los botones Aprobar / Rechazar. */
  const envios = sol.tipo === 'ausentismo' ? await notificarAprobadores(sol, reenviarAprobaciones) : {}

  return update(FILE, VACIO, (db) => {
    const s = db.items.find((x) => x.id === id)
    s.archivo = archivo
    s.correo = correo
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
  const gen = GENERADORES.ausentismo
  const buffer = await gen.fn(sol)
  const archivo = { nombre: gen.nombre(sol), ruta: `${sol.id}.xlsx` }
  await saveBlob(`solicitudes/${archivo.ruta}`, buffer, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  const para = [...new Set([divertir(correoDe(sol)), destinatario('ausentismo')])].join(', ')
  const mail = await enviar({ id: `${sol.numero}-resultado`, to: para, attachments: [{ filename: archivo.nombre, content: buffer, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }], ...correoResultado(sol, { modo: MAIL.modo }) })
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

export function solicitudesRouter({ requireAuth, requireAdmin }) {
  const r = express.Router()

  r.get('/solicitudes/config', (_req, res) => {
    res.json({ glpiUrl: URL_GLPI, canal: 'correo', modoCorreo: MAIL.modo, smtp: smtpActivo })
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

  /* Opciones de «jefe directo» del formulario (sin correos). */
  r.get('/solicitudes/jefes', async (_req, res) => {
    const cfg = await leerAprobadores()
    res.set('Cache-Control', 'no-store')
    res.json({ jefes: cfg.jefes.map(({ id, nombre }) => ({ id, nombre })) })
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
  r.get('/admin/solicitudes', requireAuth, async (_req, res) => {
    const { items } = await readJson(FILE, VACIO)
    res.json([...items].reverse().map(vistaGestion))
  })

  r.patch('/admin/solicitudes/:id/estado', requireAuth, async (req, res) => {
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

  r.post('/admin/solicitudes/:id/reenviar', requireAuth, async (req, res) => {
    const { items } = await readJson(FILE, VACIO)
    if (!items.some((s) => s.id === req.params.id)) return res.status(404).json({ error: 'La solicitud no existe.' })
    try {
      res.json(vistaGestion(await procesar(req.params.id, { reenviarAprobaciones: true })))
    } catch (e) {
      res.status(500).json({ error: `No se pudo regenerar: ${e.message}` })
    }
  })

  r.get('/admin/solicitudes/:id/anexos/:n', requireAuth, async (req, res) => {
    const { items } = await readJson(FILE, VACIO)
    const a = items.find((s) => s.id === req.params.id)?.datos?.anexos?.[Number(req.params.n)]
    if (!a) return res.status(404).json({ error: 'El anexo no existe.' })
    const blob = await readBlob(`solicitudes/anexos/${a.ruta}`)
    if (!blob) return res.status(404).json({ error: 'El anexo ya no está disponible.' })
    res.set({ 'Content-Type': a.mime || 'application/octet-stream', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(a.nombre)}`, 'X-Content-Type-Options': 'nosniff' })
    res.send(blob.data)
  })

  r.get('/admin/solicitudes/:id/archivo', requireAuth, async (req, res) => {
    const { items } = await readJson(FILE, VACIO)
    const sol = items.find((s) => s.id === req.params.id)
    if (!sol?.archivo) return res.status(404).json({ error: 'Esta solicitud no tiene archivo.' })
    const blob = await readBlob(`solicitudes/${sol.archivo.ruta}`)
    if (!blob) return res.status(404).json({ error: 'El archivo ya no está disponible. Usa «reenviar» para regenerarlo.' })
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(sol.archivo.nombre)}`,
    })
    res.send(blob.data)
  })

  return r
}
