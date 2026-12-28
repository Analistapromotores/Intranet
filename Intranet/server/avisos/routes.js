/* Avisos emergentes («modales» de una sola vez): un mensaje con video o foto que se abre la primera vez que cada persona
   entra desde su navegador. Los publica y programa el perfil de Comunicaciones desde el panel de la intranet. */
import crypto from 'node:crypto'
import express from 'express'
import { dataPath, deleteBlob, readBlob, readJson, saveBlob, update } from '../store.js'
import { firmaDeImagen } from '../seguridad.js'

const FILE = dataPath('avisos.json')
const MAX_IMAGEN = 6 * 1024 * 1024
const MAX_VIDEO = 60 * 1024 * 1024
const TIPOS = {
  'video/mp4': { ext: 'mp4', tipo: 'video' },
  'video/webm': { ext: 'webm', tipo: 'video' },
  'image/webp': { ext: 'webp', tipo: 'imagen' },
  'image/jpeg': { ext: 'jpg', tipo: 'imagen' },
  'image/png': { ext: 'png', tipo: 'imagen' },
}
const MIME_POR_EXT = Object.fromEntries(Object.entries(TIPOS).map(([mime, v]) => [v.ext, mime]))

const clean = (v, max) => String(v ?? '').trim().slice(0, max)
const FECHA = /^\d{4}-\d{2}-\d{2}$/
const hoyBogota = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date())

/* mp4 lleva «ftyp» en los bytes 4-8; webm empieza con la marca EBML. */
function firmaDeVideo(buf) {
  if (buf.length > 12 && buf.toString('ascii', 4, 8) === 'ftyp') return 'video/mp4'
  if (buf.length > 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'video/webm'
  return null
}

function parsear(body) {
  const errors = {}
  const titulo = clean(body?.titulo, 90)
  if (titulo.length < 3) errors.titulo = 'Escribe un título de al menos 3 letras.'
  const botonTexto = clean(body?.boton?.texto, 30)
  const botonEnlace = clean(body?.boton?.enlace, 300)
  if ((botonTexto || botonEnlace) && (!botonTexto || !botonEnlace)) errors.boton = 'El botón necesita texto y enlace, o déjalos vacíos.'
  else if (botonEnlace && !/^(https?:\/\/[^\s]+|#[\w-]+)$/i.test(botonEnlace)) errors.boton = 'El enlace debe empezar por https:// o por # (una sección de la intranet).'
  const desde = clean(body?.desde, 10)
  const hasta = clean(body?.hasta, 10)
  if (desde && !FECHA.test(desde)) errors.desde = 'Fecha no válida.'
  if (hasta && !FECHA.test(hasta)) errors.hasta = 'Fecha no válida.'
  if (!errors.desde && !errors.hasta && desde && hasta && hasta < desde) errors.hasta = 'No puede ser anterior a la fecha de inicio.'
  return {
    errors,
    value: {
      titulo,
      subtitulo: clean(body?.subtitulo, 240),
      etiqueta: clean(body?.etiqueta, 30) || 'Aviso',
      boton: botonTexto && botonEnlace ? { texto: botonTexto, enlace: botonEnlace } : null,
      desde,
      hasta,
      activo: body?.activo !== false,
    },
  }
}

function estadoDe(a, hoy = hoyBogota()) {
  if (!a.activo) return 'pausado'
  if (a.desde && hoy < a.desde) return 'programado'
  if (a.hasta && hoy > a.hasta) return 'vencido'
  return 'activo'
}
const urlMedio = (a) => (a.medio ? `/api/avisos/medio/${a.medio.archivo}` : null)
const vistaAdmin = (a) => ({
  id: a.id, version: a.version, titulo: a.titulo, subtitulo: a.subtitulo, etiqueta: a.etiqueta, boton: a.boton, desde: a.desde, hasta: a.hasta, activo: a.activo,
  estado: estadoDe(a), tipo: a.medio?.tipo || 'texto', medio: urlMedio(a), tamano: a.medio?.tamano || 0, actualizado: a.actualizado,
})
const vistaPublica = (a) => ({ id: a.id, version: a.version, titulo: a.titulo, subtitulo: a.subtitulo, etiqueta: a.etiqueta, boton: a.boton, tipo: a.medio?.tipo || 'texto', medio: urlMedio(a) })

/* Los últimos videos servidos se guardan en memoria: con la base de datos cada petición de rango leería el archivo completo. */
const recientes = new Map()
async function leerMedio(archivo) {
  if (recientes.has(archivo)) return recientes.get(archivo)
  const blob = await readBlob(`avisos/${archivo}`)
  if (!blob) return null
  recientes.set(archivo, blob)
  while (recientes.size > 3) recientes.delete(recientes.keys().next().value)
  return blob
}

export function avisosRouter({ requireAuth, requireGestion }) {
  const r = express.Router()
  const guardia = [requireAuth, requireGestion]

  /* ----- Público ----- */
  r.get('/avisos', async (_req, res) => {
    const lista = await readJson(FILE, [])
    res.set('Cache-Control', 'no-store')
    res.json(lista.filter((a) => estadoDe(a) === 'activo').sort((a, b) => String(a.creado).localeCompare(String(b.creado))).map(vistaPublica))
  })

  /* El archivo (video o foto) del aviso, con soporte de rangos para poder adelantar el video. */
  r.get('/avisos/medio/:archivo', async (req, res) => {
    const archivo = String(req.params.archivo).replace(/[^\w.-]/g, '')
    const ext = archivo.split('.').pop().toLowerCase()
    if (!MIME_POR_EXT[ext]) return res.status(404).end()
    const blob = await leerMedio(archivo)
    if (!blob) return res.status(404).end()
    const total = blob.data.length
    res.set({ 'Content-Type': MIME_POR_EXT[ext], 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=31536000, immutable' })
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''))
    if (!m || (m[1] === '' && m[2] === '')) return res.send(blob.data)
    let inicio = m[1] === '' ? total - Number(m[2]) : Number(m[1])
    let fin = m[1] === '' || m[2] === '' ? total - 1 : Math.min(Number(m[2]), total - 1)
    inicio = Math.max(0, inicio)
    if (inicio > fin || inicio >= total) return res.status(416).set('Content-Range', `bytes */${total}`).end()
    fin = Math.min(fin, total - 1)
    res.status(206).set({ 'Content-Range': `bytes ${inicio}-${fin}/${total}`, 'Content-Length': fin - inicio + 1 })
    res.end(blob.data.subarray(inicio, fin + 1))
  })

  /* ----- Gestión (Comunicaciones, TI y administradores) ----- */
  r.get('/admin/avisos', ...guardia, async (_req, res) => {
    const lista = await readJson(FILE, [])
    res.set('Cache-Control', 'no-store')
    res.json(lista.slice().reverse().map(vistaAdmin))
  })

  r.post('/admin/avisos', ...guardia, async (req, res) => {
    const { errors, value } = parsear(req.body)
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Revisa los campos marcados.', fields: errors })
    const ahora = new Date().toISOString()
    const aviso = { id: crypto.randomUUID(), version: 1, ...value, medio: null, creado: ahora, actualizado: ahora, por: req.user.username }
    await update(FILE, [], (lista) => { lista.push(aviso) })
    res.status(201).json(vistaAdmin(aviso))
  })

  r.put('/admin/avisos/:id', ...guardia, async (req, res) => {
    const { errors, value } = parsear(req.body)
    if (Object.keys(errors).length) return res.status(400).json({ error: 'Revisa los campos marcados.', fields: errors })
    const aviso = await update(FILE, [], (lista) => {
      const a = lista.find((x) => x.id === req.params.id)
      if (!a) return null
      Object.assign(a, value, { actualizado: new Date().toISOString() })
      return a
    })
    if (!aviso) return res.status(404).json({ error: 'El aviso ya no existe.' })
    res.json(vistaAdmin(aviso))
  })

  /* «Mostrar de nuevo»: sube la versión, así quien ya lo vio lo vuelve a ver. */
  r.post('/admin/avisos/:id/reiniciar', ...guardia, async (req, res) => {
    const aviso = await update(FILE, [], (lista) => {
      const a = lista.find((x) => x.id === req.params.id)
      if (!a) return null
      a.version = (a.version || 1) + 1
      a.actualizado = new Date().toISOString()
      return a
    })
    if (!aviso) return res.status(404).json({ error: 'El aviso ya no existe.' })
    res.json(vistaAdmin(aviso))
  })

  r.delete('/admin/avisos/:id', ...guardia, async (req, res) => {
    const borrado = await update(FILE, [], (lista) => {
      const i = lista.findIndex((x) => x.id === req.params.id)
      return i === -1 ? null : lista.splice(i, 1)[0]
    })
    if (!borrado) return res.status(404).json({ error: 'El aviso ya no existe.' })
    if (borrado.medio) await deleteBlob(`avisos/${borrado.medio.archivo}`)
    res.json({ ok: true })
  })

  /* Subida del video o la foto: el cuerpo es el archivo tal cual (sin base64, para que quepan videos de decenas de MB). */
  r.put('/admin/avisos/:id/medio', ...guardia, express.raw({ type: Object.keys(TIPOS), limit: MAX_VIDEO }), async (req, res) => {
    const buf = req.body
    const declarado = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase()
    const info = TIPOS[declarado]
    if (!info || !Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ error: 'Sube un video MP4 o WebM, o una imagen JPG, PNG o WebP.' })
    if (info.tipo === 'imagen' && buf.length > MAX_IMAGEN) return res.status(400).json({ error: 'La imagen supera 6 MB.' })
    const real = info.tipo === 'imagen' ? (firmaDeImagen(buf) ? `image/${firmaDeImagen(buf)}` : null) : firmaDeVideo(buf)
    if (real !== declarado) return res.status(400).json({ error: 'El archivo no es del tipo que dice ser.' })
    const archivo = `${crypto.randomUUID()}.${info.ext}`
    await saveBlob(`avisos/${archivo}`, buf, declarado)
    let viejo = null
    const aviso = await update(FILE, [], (lista) => {
      const a = lista.find((x) => x.id === req.params.id)
      if (!a) return null
      viejo = a.medio
      a.medio = { archivo, tipo: info.tipo, tamano: buf.length }
      a.version = (a.version || 1) + 1 // otro contenido: se vuelve a mostrar
      a.actualizado = new Date().toISOString()
      return a
    })
    if (!aviso) {
      await deleteBlob(`avisos/${archivo}`)
      return res.status(404).json({ error: 'El aviso ya no existe.' })
    }
    if (viejo) await deleteBlob(`avisos/${viejo.archivo}`)
    res.json(vistaAdmin(aviso))
  })

  r.delete('/admin/avisos/:id/medio', ...guardia, async (req, res) => {
    let viejo = null
    const aviso = await update(FILE, [], (lista) => {
      const a = lista.find((x) => x.id === req.params.id)
      if (!a) return null
      viejo = a.medio
      a.medio = null
      a.actualizado = new Date().toISOString()
      return a
    })
    if (!aviso) return res.status(404).json({ error: 'El aviso ya no existe.' })
    if (viejo) await deleteBlob(`avisos/${viejo.archivo}`)
    res.json(vistaAdmin(aviso))
  })

  return r
}
