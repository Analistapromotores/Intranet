/* API de Reserva de salas y del formato de Ausentismo laboral (FT-OP-76). */
import express from 'express'
import crypto from 'node:crypto'
import ExcelJS from 'exceljs'
import path from 'node:path'
import { ROOT } from '../config.js'
import { dataPath, readJson, update } from '../store.js'
import { limitador } from '../seguridad.js'
import { leerAprobadores, resolverJefe } from '../solicitudes/aprobadores.js'
import { MAX_COLABORADORES, etiquetaJefe, motivoEtiqueta, SALAS, minutos, seCruzan, validarAusentismo, validarEvento, validarReserva } from '../../shared/salas.js'

const FILE = dataPath('reservas.json')

/* Fecha de hoy en Colombia (YYYY-MM-DD), sin importar la zona horaria del servidor. */
const hoyBogota = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date())
const limpio = (v, max) => String(v ?? '').trim().slice(0, max)

/* El calendario es público: sin sesión el correo de quien reservó se muestra parcialmente (a***@dominio). */
const ocultarCorreo = (c) => String(c || '').replace(/^(.).*(@.*)$/, '$1***$2')
/* Estado según la hora de Colombia: programada, en curso o finalizada. */
const horaBogota = () => {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Bogota', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date()).split(':').map(Number)
  return h * 60 + m
}
const estadoDe = (r) => {
  const hoy = hoyBogota()
  if (r.fecha < hoy) return 'finalizada'
  if (r.fecha > hoy) return 'programada'
  const ahora = horaBogota()
  return ahora >= minutos(r.fin) ? 'finalizada' : ahora >= minutos(r.inicio) ? 'en_curso' : 'programada'
}
const vista = (r, completo = true) => ({
  id: r.id,
  tipo: r.tipo || 'reserva',
  sala: r.sala || '',
  lugar: r.lugar || '',
  fecha: r.fecha,
  inicio: r.inicio,
  fin: r.fin,
  descripcion: r.descripcion,
  nombre: r.nombre,
  colaborador: completo ? r.colaborador : ocultarCorreo(r.colaborador),
  estado: estadoDe(r),
  creada: r.creada,
})

/* ---------- Excel FT-OP-76: el formato trae dos copias en la misma hoja ---------- */
/* La plantilla trae el formato dos veces en la misma hoja (filas 1-27 y 34-60): solo se usa la primera y se borra el resto. */
const COPIAS = [0]
const ULTIMA_FILA = 27
const CASILLA_MOTIVO = { cita: 'C', diligencia: 'F', calamidad: 'I', empresarial: 'K', ausentismo: 'M', licencia: 'M' }
const fechaExcel = (iso) => {
  const [y, m, d] = String(iso).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}
const fechaTexto = (iso) => { const [y, m, d] = String(iso).split('-'); return `${d}/${m}/${y}` }

/* Líneas «Aprobado por …» para la firma del formato. */
const fechaHora = (iso) => new Date(iso).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'short', timeStyle: 'short' })
const lineasAprobacion = (aprobaciones = []) => aprobaciones.map((a) => `${a.etiqueta}: ${a.estado === 'aprobada' ? 'APROBADO' : a.estado === 'rechazada' ? 'RECHAZADO' : 'Pendiente'}${a.fecha ? ` · ${fechaHora(a.fecha)}` : ''} · ${a.correo}`)

export async function excelAusentismo(d, aprobaciones = []) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(path.join(ROOT, 'server', 'templates', 'ausentismo.xlsx'))
  const ws = wb.worksheets[0]
  /* Se quita todo lo que está debajo del formato: celdas combinadas, filas y la imagen (logo) de la segunda copia. */
  for (const rango of [...(ws.model.merges || [])]) {
    if (Number(/\d+/.exec(rango)?.[0]) > ULTIMA_FILA) ws.unMergeCells(rango)
  }
  ws._rows.length = Math.min(ws._rows.length, ULTIMA_FILA)
  if (Array.isArray(ws._media)) ws._media = ws._media.filter((m) => (m.range?.tl?.nativeRow ?? m.range?.tl?.row ?? 0) < ULTIMA_FILA)
  for (const o of COPIAS) {
    const set = (col, fila, valor) => { ws.getCell(`${col}${fila + o}`).value = valor }
    const fecha = (col, fila, iso) => { const c = ws.getCell(`${col}${fila + o}`); c.value = fechaExcel(iso); c.numFmt = 'dd/mm/yyyy' }
    fecha('L', 5, d.fechaSolicitud)
    set(CASILLA_MOTIVO[d.motivo], 7, 'X')
    /* La casilla «Licencia» del formato se renombra a «Ausentismo laboral» (las solicitudes antiguas con licencia conservan su rótulo). */
    const rotulo = ws.getCell(`L${7 + o}`)
    rotulo.value = d.motivo === 'licencia' ? 'Licencia' : 'Ausentismo\nlaboral'
    rotulo.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true }
    rotulo.font = { ...(rotulo.font || {}), size: 8 }
    ws.getRow(7 + o).height = 24
    set('C', 8, d.descripcion)
    set(d.soporte === 'si' ? 'L' : 'M', 9, 'X')
    fecha('C', 10, d.fechaInicio)
    set('G', 10, d.horaInicio || '')
    fecha('J', 10, d.fechaFin)
    set('L', 10, d.horaFin || '')
    set('C', 11, d.empresa)
    d.colaboradores.slice(0, MAX_COLABORADORES).forEach((c, i) => {
      const f = 15 + i
      set('A', f, i + 1)
      set('B', f, c.nombre)
      set('G', f, String(c.identificacion))
      set('I', f, c.cargo)
      /* K: firma del colaborador, se firma a mano al imprimir. */
    })
    set('A', 22, d.observaciones || '')
    /* A26: jefe directo y, si ya decidieron, quién aprobó (jefe directo y gerencia). H26: Talento Humano queda en blanco para su firma. */
    const celdaJefe = ws.getCell(`A${26 + o}`)
    celdaJefe.value = [etiquetaJefe(d) && `Área: ${etiquetaJefe(d)}`, ...lineasAprobacion(aprobaciones)].filter(Boolean).join('\n')
    celdaJefe.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true }
    /* La plantilla trae esta celda con letra casi blanca (F2F2F2): se fuerza negro para que se lean las aprobaciones. */
    celdaJefe.font = { ...(celdaJefe.font || {}), size: 9, color: { argb: 'FF000000' } }
  }
  return Buffer.from(await wb.xlsx.writeBuffer())
}

/* Límites simples contra abusos. */
const golpes = new Map()
function limitado(ip, max) {
  const now = Date.now()
  const list = (golpes.get(ip) || []).filter((x) => now - x < 3600e3)
  list.push(now)
  golpes.set(ip, list)
  return list.length > max
}

export function salasRouter({ sesionOpcional }) {
  const r = express.Router()

  r.get('/salas', (_req, res) => res.json({ salas: SALAS, hoy: hoyBogota() }))

  /* Reservas de un rango de fechas (para el calendario). */
  r.get('/salas/reservas', sesionOpcional, async (req, res) => {
    const desde = String(req.query.desde || '')
    const hasta = String(req.query.hasta || '')
    const { items } = await readJson(FILE, { items: [] })
    res.set('Cache-Control', 'no-store')
    res.json(items.filter((x) => (!desde || x.fecha >= desde) && (!hasta || x.fecha <= hasta)).map((x) => vista(x, Boolean(req.user))))
  })

  r.post('/salas/reservas', sesionOpcional, async (req, res) => {
    if (limitado(req.ip, 60)) return res.status(429).json({ error: 'Demasiadas reservas seguidas. Intenta más tarde.' })
    const b = req.body || {}
    /* Reunión o evento del calendario: solo administradores. */
    if (b.tipo === 'evento') {
      if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Solo los administradores pueden crear reuniones en el calendario.' })
      const ev = {
        sala: limpio(b.sala, 30),
        lugar: limpio(b.lugar, 80),
        fecha: limpio(b.fecha, 10),
        inicio: limpio(b.inicio, 5),
        fin: limpio(b.fin, 5),
        descripcion: limpio(b.descripcion, 200),
      }
      const fallos = validarEvento(ev, hoyBogota())
      if (Object.keys(fallos).length) return res.status(400).json({ error: 'Revisa los campos marcados.', fields: fallos })
      const hecho = await update(FILE, { items: [] }, (db) => {
        const choque = ev.sala && db.items.find((x) => seCruzan(x, ev))
        if (choque) return { choque }
        const nueva = { id: crypto.randomUUID(), key: crypto.randomBytes(16).toString('hex'), tipo: 'evento', colaborador: '', nombre: req.user.name || req.user.username, ...ev, creada: new Date().toISOString() }
        db.items.push(nueva)
        return { nueva }
      })
      if (hecho.choque) return res.status(409).json({ error: `La sala ya está ocupada de ${hecho.choque.inicio} a ${hecho.choque.fin} (${hecho.choque.descripcion}).`, fields: { inicio: 'Horario ocupado.' } })
      return res.status(201).json(vista(hecho.nueva))
    }
    const d = {
      colaborador: limpio(b.colaborador, 120).toLowerCase(),
      nombre: limpio(b.nombre, 80),
      sala: limpio(b.sala, 30),
      fecha: limpio(b.fecha, 10),
      inicio: limpio(b.inicio, 5),
      fin: limpio(b.fin, 5),
      descripcion: limpio(b.descripcion, 200),
    }
    const errores = validarReserva(d, hoyBogota())
    if (Object.keys(errores).length) return res.status(400).json({ error: 'Revisa los campos marcados.', fields: errores })
    const resultado = await update(FILE, { items: [] }, (db) => {
      const choque = db.items.find((x) => seCruzan(x, d))
      if (choque) return { choque }
      const nueva = { id: crypto.randomUUID(), key: crypto.randomBytes(16).toString('hex'), ...d, creada: new Date().toISOString() }
      db.items.push(nueva)
      return { nueva }
    })
    if (resultado.choque) {
      const c = resultado.choque
      return res.status(409).json({ error: `La sala ya está reservada de ${c.inicio} a ${c.fin} (${c.descripcion}).`, fields: { inicio: 'Horario ocupado.' } })
    }
    res.status(201).json({ ...vista(resultado.nueva), key: resultado.nueva.key })
  })

  /* Cancelar: quien reservó (con su llave) o un gestor/admin con sesión. */
  r.delete('/salas/reservas/:id', limitador({ ventana: 10 * 60e3, max: 40 }), sesionOpcional, async (req, res) => {
    const key = String(req.body?.key || req.query.key || '')
    const ok = await update(FILE, { items: [] }, (db) => {
      const i = db.items.findIndex((x) => x.id === req.params.id)
      if (i === -1) return 'no'
      const r0 = db.items[i]
      /* Las reuniones del calendario solo las cancela un administrador; las reservas, su dueño (con la llave) o cualquier usuario con sesión. */
      if (r0.tipo === 'evento') {
        if (req.user?.role !== 'admin') return 'prohibido'
      } else {
        const dueño = key && key.length === r0.key.length && crypto.timingSafeEqual(Buffer.from(key), Buffer.from(r0.key))
        if (!dueño && !req.user) return 'prohibido'
      }
      db.items.splice(i, 1)
      return 'ok'
    })
    if (ok === 'no') return res.status(404).json({ error: 'La reserva ya no existe.' })
    if (ok === 'prohibido') return res.status(403).json({ error: 'No tienes permiso para cancelar esta reserva.' })
    res.json({ ok: true })
  })

  /* Ausentismo: genera el FT-OP-76 diligenciado y lo devuelve para descargar. No se guarda. */
  r.post('/documentos/ausentismo', async (req, res) => {
    if (limitado(req.ip, 120)) return res.status(429).json({ error: 'Demasiadas solicitudes seguidas. Intenta más tarde.' })
    const b = req.body || {}
    const d = {
      fechaSolicitud: limpio(b.fechaSolicitud, 10),
      motivo: limpio(b.motivo, 20),
      descripcion: limpio(b.descripcion, 250),
      soporte: limpio(b.soporte, 2),
      fechaInicio: limpio(b.fechaInicio, 10),
      horaInicio: limpio(b.horaInicio, 5),
      fechaFin: limpio(b.fechaFin, 10),
      horaFin: limpio(b.horaFin, 5),
      empresa: limpio(b.empresa, 120),
      colaboradores: (Array.isArray(b.colaboradores) ? b.colaboradores : []).slice(0, MAX_COLABORADORES + 1).map((c) => ({ nombre: limpio(c?.nombre, 90), identificacion: limpio(c?.identificacion, 20), cargo: limpio(c?.cargo, 60) })),
      observaciones: limpio(b.observaciones, 400),
      jefeArea: limpio(b.jefeArea, 40),
      ...(b.jefeArea === 'otro' ? { jefeOtroNombre: limpio(b.jefeOtroNombre, 80), jefeOtroCorreo: limpio(b.jefeOtroCorreo, 120) } : {}),
    }
    const errores = validarAusentismo(d)
    if (Object.keys(errores).length) return res.status(400).json({ error: 'Revisa los campos marcados.', fields: errores })
    d.jefe = resolverJefe(d, await leerAprobadores())
    const buffer = await excelAusentismo(d)
    const motivo = motivoEtiqueta(d.motivo)
    const nombre = `FT-OP-76 Ausentismo ${motivo} ${fechaTexto(d.fechaInicio).replace(/\//g, '-')}.xlsx`
    res.set({
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(nombre)}`,
    })
    res.send(buffer)
  })

  return r
}
