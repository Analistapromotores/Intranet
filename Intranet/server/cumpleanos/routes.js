/* Traer los cumpleaños desde la hoja de Google y las fotos desde Drive, para gestionarlos en la plataforma.
   La plataforma es la fuente de verdad: la hoja y la carpeta solo se leen; lo que se aplique aquí se edita luego en el panel. */
import crypto from 'node:crypto'
import express from 'express'
import { readJson, update } from '../store.js'
import { CARPETA_FOTOS, LIBRO_CUMPLEANOS, correoCuentaHoja, imagenDeFoto, leerFilasHoja, listarFotos, origenActivo } from './origen.js'
import { emparejarFotos, mismaPersona } from './nombres.js'

export function cumpleanosRouter({ requireAuth, requireGestion, peopleFile, parsePerson, savePhoto, removePhoto }) {
  const r = express.Router()
  const guardia = [requireAuth, requireGestion]

  /* Vista previa: qué dice la hoja, qué ya está registrado y qué foto corresponde a cada quien. No cambia nada. */
  r.get('/admin/cumpleanos/hoja', ...guardia, async (req, res) => {
    if (!origenActivo) return res.status(503).json({ error: 'Falta GOOGLE_SERVICE_ACCOUNT_JSON en el servidor.' })
    try {
      const refrescar = req.query.refrescar === '1'
      const [filasHoja, fotos, personas] = await Promise.all([leerFilasHoja(), listarFotos({ refrescar }), readJson(peopleFile, [])])
      const cruce = emparejarFotos(filasHoja, fotos)

      const filas = filasHoja.map((f) => {
        const c = cruce.get(f.clave)
        const existente = personas.find((p) => mismaPersona(p.name, f.nombre)) || null
        const avisos = [...f.avisos]
        const repetida = filasHoja.some((o) => o.clave !== f.clave && mismaPersona(o.nombre, f.nombre))
        if (repetida) avisos.push('Aparece más de una vez en la hoja.')

        const cambios = []
        if (existente && f.fechaOk && (existente.month !== f.month || existente.day !== f.day)) cambios.push('fecha')
        if (existente && f.area && existente.area !== f.area) cambios.push('área')
        if (existente && !existente.photo && c.foto) cambios.push('foto')
        let accion = 'crear'
        if (!f.fechaOk) accion = 'revisar'
        else if (existente) accion = cambios.length ? 'actualizar' : 'igual'

        const dudoso = avisos.length > 0 || c.confianza === 'dudosa' || !f.fechaOk
        return {
          clave: f.clave,
          pestana: f.pestana,
          fila: f.fila,
          fechaTexto: f.fechaTexto,
          nombre: f.nombre,
          area: f.area,
          month: f.month,
          day: f.day,
          avisos,
          accion,
          cambios,
          existente: existente
            ? { id: existente.id, name: existente.name, month: existente.month, day: existente.day, area: existente.area, tieneFoto: Boolean(existente.photo), published: existente.published }
            : null,
          foto: c.foto,
          confianza: c.confianza,
          candidatas: c.candidatas,
          /* Lo dudoso entra oculto hasta que alguien lo revise; lo seguro se publica solo. */
          publicar: existente ? existente.published : !dudoso,
        }
      })
      const usadas = new Set(filas.map((f) => f.foto?.id).filter(Boolean))
      res.set('Cache-Control', 'no-store')
      res.json({
        hoja: { libro: LIBRO_CUMPLEANOS, carpeta: CARPETA_FOTOS, cuenta: correoCuentaHoja },
        filas,
        fotos: fotos.map((f) => ({ id: f.id, nombre: f.nombre, usada: usadas.has(f.id) })),
      })
    } catch (e) {
      res.status(502).json({ error: e.message })
    }
  })

  /* Miniatura (o imagen mediana) de una foto de la carpeta: el navegador no tiene acceso a Drive, lo hace el servidor. */
  r.get('/admin/cumpleanos/foto/:id', ...guardia, async (req, res) => {
    try {
      const ancho = Number(req.query.w) || 400
      const img = await imagenDeFoto(String(req.params.id), ancho)
      if (!img) return res.status(404).end()
      res.set({ 'Content-Type': img.mime, 'Cache-Control': 'private, max-age=3600' })
      res.send(img.data)
    } catch (e) {
      console.error(`[cumpleaños] foto: ${e.message}`)
      res.status(502).end()
    }
  })

  /* Aplica lo que el gestor revisó: crea a quienes faltan y completa a quienes ya estaban. Se llama en tandas pequeñas. */
  r.post('/admin/cumpleanos/aplicar', ...guardia, async (req, res) => {
    const filas = Array.isArray(req.body?.filas) ? req.body.filas.slice(0, 40) : []
    const resultado = { creadas: 0, actualizadas: 0, errores: [] }
    // Las fotos se guardan antes de tocar la lista de personas, para escribir el archivo una sola vez.
    const preparadas = []
    for (const f of filas) {
      const { errors, value } = parsePerson({ ...f, published: f.publicar !== false })
      if (Object.keys(errors).length) {
        resultado.errores.push({ clave: f.clave, error: Object.values(errors).join(' ') })
        continue
      }
      let foto = null
      try {
        if (f.photo) foto = await savePhoto(f.photo)
      } catch (e) {
        resultado.errores.push({ clave: f.clave, error: e.message })
        continue
      }
      preparadas.push({ f, value, foto })
    }
    const fotosViejas = []
    const sobrantes = []
    await update(peopleFile, [], (personas) => {
      for (const { f, value, foto } of preparadas) {
        const ahora = new Date().toISOString()
        const p = f.id ? personas.find((x) => x.id === f.id) : null
        if (f.id && !p) {
          resultado.errores.push({ clave: f.clave, error: 'La persona ya no existe.' })
          if (foto) sobrantes.push(foto)
          continue
        }
        if (p) {
          if (foto) { if (p.photo) fotosViejas.push(p.photo); p.photo = foto }
          Object.assign(p, { month: value.month, day: value.day, area: value.area || p.area, published: value.published, updatedAt: ahora })
          if (f.fotoDrive) p.fotoDrive = String(f.fotoDrive).slice(0, 80)
          resultado.actualizadas++
        } else {
          personas.push({
            id: crypto.randomUUID(), ...value, photo: foto, origen: 'hoja',
            ...(f.fotoDrive ? { fotoDrive: String(f.fotoDrive).slice(0, 80) } : {}),
            createdAt: ahora, updatedAt: ahora,
          })
          resultado.creadas++
        }
      }
    })
    for (const v of [...fotosViejas, ...sobrantes]) await removePhoto(v)
    res.json(resultado)
  })

  return r
}
