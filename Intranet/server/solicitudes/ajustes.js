/* Ajustes de las solicitudes que gestiona el administrador (hoy: en qué formato llegan los documentos por correo). */
import { dataPath, readJson, update } from '../store.js'

const FILE = dataPath('ajustes-solicitudes.json')
export const FORMATOS_DOCUMENTO = ['excel', 'pdf', 'ambos']
const porDefecto = () => {
  const env = String(process.env.FORMATO_DOCUMENTOS || '').trim().toLowerCase()
  return FORMATOS_DOCUMENTO.includes(env) ? env : 'ambos'
}

export async function leerAjustes() {
  const g = await readJson(FILE, {})
  return { formatoDocumentos: FORMATOS_DOCUMENTO.includes(g.formatoDocumentos) ? g.formatoDocumentos : porDefecto(), actualizado: g.actualizado || null, por: g.por || null }
}

export async function guardarAjustes({ formatoDocumentos }, por) {
  await update(FILE, {}, (db) => Object.assign(db, { formatoDocumentos, actualizado: new Date().toISOString(), por }))
  return leerAjustes()
}

export const etiquetaFormato = (f) => (f === 'pdf' ? 'en PDF' : f === 'excel' ? 'en Excel' : 'en Excel y PDF')
