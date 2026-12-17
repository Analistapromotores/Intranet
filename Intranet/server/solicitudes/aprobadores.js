/* Quién aprueba los permisos: las áreas con su jefe directo y la gerencia.
   El administrador las gestiona desde Administración; mientras no se guarde nada se usan los valores de config.js. */
import { APROBADORES } from '../config.js'
import { DOMINIO_CORREO, JEFES, JEFE_OTRO, etiquetaJefe } from '../../shared/salas.js'
import { dataPath, readJson, update } from '../store.js'

const FILE = dataPath('aprobadores.json')
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
export const MAX_AREAS = 15

export async function leerAprobadores() {
  const g = await readJson(FILE, {})
  if (g?.jefes?.length) return { jefes: g.jefes, gerencia: g.gerencia || APROBADORES.gerencia, personalizado: true }
  return { jefes: JEFES.map(([id, nombre]) => ({ id, nombre, correo: APROBADORES.jefes[id] || '' })), gerencia: APROBADORES.gerencia, personalizado: false }
}

const slug = (n) => String(n).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'area'

/* Valida lo que envía el administrador y devuelve la lista limpia (con identificadores estables). */
export function validarAprobadores(b) {
  const fields = {}
  const jefes = []
  const usados = new Set([JEFE_OTRO])
  const lista = Array.isArray(b?.jefes) ? b.jefes : []
  if (!lista.length) fields.jefes = 'Agrega al menos un área con su jefe directo.'
  if (lista.length > MAX_AREAS) fields.jefes = `Máximo ${MAX_AREAS} áreas.`
  lista.slice(0, MAX_AREAS).forEach((j, i) => {
    const nombre = String(j?.nombre || '').trim()
    const correo = String(j?.correo || '').trim().toLowerCase()
    if (nombre.length < 2 || nombre.length > 60) fields[`jefes.${i}.nombre`] = 'Escribe el nombre del área (2 a 60 caracteres).'
    if (!EMAIL.test(correo)) fields[`jefes.${i}.correo`] = 'Correo no válido.'
    let id = /^[a-z0-9-]{1,30}$/.test(String(j?.id || '')) ? String(j.id) : slug(nombre)
    for (let n = 2; usados.has(id); n++) id = `${slug(nombre).slice(0, 20)}-${n}`
    usados.add(id)
    jefes.push({ id, nombre, correo })
  })
  const gerencia = String(b?.gerencia || '').trim().toLowerCase()
  if (!EMAIL.test(gerencia)) fields.gerencia = 'Escribe el correo de la gerencia.'
  return Object.keys(fields).length ? { fields } : { valor: { jefes, gerencia } }
}

export async function guardarAprobadores(valor, por) {
  await update(FILE, {}, (db) => Object.assign(db, valor, { actualizado: new Date().toISOString(), por }))
  return leerAprobadores()
}

/* Nombre del jefe según la lista vigente (o el que escribió quien solicita en «Otro»). */
export function resolverJefe(datos, cfg) {
  if (datos.jefeArea === JEFE_OTRO) return etiquetaJefe(datos)
  return cfg.jefes.find((j) => j.id === datos.jefeArea)?.nombre || ''
}

/* ¿La opción elegida existe? («Otro» siempre es válida si trae nombre y correo de la empresa.) */
export const jefeValido = (datos, cfg) => datos.jefeArea === JEFE_OTRO || cfg.jefes.some((j) => j.id === datos.jefeArea)
export { DOMINIO_CORREO }
