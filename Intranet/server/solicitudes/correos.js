/* Destinatarios de los correos de las solicitudes, configurables desde el panel de TI.
   Se guarda solo la diferencia con los de por defecto: cuáles se apagaron y qué correos se sumaron. */
import { CORREOS_CONFIGURADOS, MAIL, RUTAS_CORREO, correosDeRuta } from '../config.js'
import { dataPath, readJson, update } from '../store.js'

const FILE = dataPath('ajustes-solicitudes.json')
const CORREO = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/
const MAX_EXTRAS = 10

function aplicar(guardado = {}) {
  for (const ruta of Object.keys(RUTAS_CORREO)) {
    const g = guardado[ruta]
    if (g) CORREOS_CONFIGURADOS[ruta] = { desactivados: g.desactivados || [], extras: g.extras || [] }
    else delete CORREOS_CONFIGURADOS[ruta]
  }
}

/* Se llama al arrancar: los destinatarios guardados valen desde la primera solicitud. */
export async function cargarCorreos() {
  try {
    aplicar((await readJson(FILE, {})).correos)
  } catch (e) {
    console.warn('[correos] no se pudieron leer los destinatarios guardados:', e.message)
  }
}

/* Vista para el panel: por ruta, los de por defecto (con su interruptor) y los añadidos. */
export function vistaCorreos() {
  return {
    modo: MAIL.modo,
    pruebas: MAIL.pruebas,
    rutas: Object.entries(RUTAS_CORREO).map(([id, r]) => {
      const cfg = CORREOS_CONFIGURADOS[id] || {}
      const apagados = new Set(cfg.desactivados || [])
      return {
        id,
        etiqueta: r.etiqueta,
        descripcion: r.descripcion,
        defecto: r.porDefecto().map((correo) => ({ correo, activo: !apagados.has(correo) })),
        extras: cfg.extras || [],
        efectivos: correosDeRuta(id),
      }
    }),
  }
}

/* body: { activos: { [correo]: boolean }, extras: [correo] } para una ruta. */
export function validarRuta(id, body) {
  const ruta = RUTAS_CORREO[id]
  if (!ruta) return { error: 'Ruta de correo desconocida.' }
  const defecto = ruta.porDefecto()
  const desactivados = defecto.filter((c) => body?.activos?.[c] === false)
  const extras = []
  for (const bruto of Array.isArray(body?.extras) ? body.extras : []) {
    const c = String(bruto).trim().toLowerCase()
    if (!c) continue
    if (!CORREO.test(c) || c.length > 120) return { error: `«${String(bruto).slice(0, 60)}» no es un correo válido.` }
    if (!extras.includes(c) && !defecto.includes(c)) extras.push(c)
  }
  if (extras.length > MAX_EXTRAS) return { error: `Máximo ${MAX_EXTRAS} correos adicionales por tipo de solicitud.` }
  if (defecto.length - desactivados.length + extras.length === 0) return { error: 'Debe quedar al menos un correo que reciba esta solicitud.' }
  return { valor: { desactivados, extras } }
}

export async function guardarRuta(id, valor, por) {
  await update(FILE, {}, (db) => {
    db.correos = db.correos || {}
    if (!valor.desactivados.length && !valor.extras.length) delete db.correos[id]
    else db.correos[id] = { ...valor, actualizado: new Date().toISOString(), por }
    aplicar(db.correos)
  })
  return vistaCorreos()
}
