/* Lee los cumpleaños de la hoja de Google (una pestaña por mes) y las fotos de la carpeta de Drive.
   Solo lectura: la plataforma nunca escribe en la hoja ni en Drive.

   Variables de entorno (opcionales, ya traen los valores de Gestión y Servicios):
   - SHEET_ID_CUMPLEANOS      libro con una pestaña por mes (ENERO … DICIEMBRE): encabezado «Fecha | Nombre | Área».
   - DRIVE_FOLDER_CUMPLEANOS  carpeta de Drive con las fotos de los colaboradores.
   Ambos se comparten con la cuenta de servicio (GOOGLE_SERVICE_ACCOUNT_JSON): Sheet y carpeta como lector basta. */
import { pestanasMatriz, leerMatrizBruta, tokenGoogle, olvidarTokenGoogle, correoCuentaHoja, cuentaGoogleActiva } from '../solicitudes/sheets.js'
import { interpretarFecha, mesDePestana } from './fechas.js'
import { areaDeHoja, separarNombre } from './nombres.js'

const idDe = (v) => String(v || '').trim().replace(/^.*\/(?:d|folders)\//, '').replace(/[/?].*$/, '')
export const LIBRO_CUMPLEANOS = idDe(process.env.SHEET_ID_CUMPLEANOS) || '1Ic19gm4vAxoUPVk-5vMOh_EqmuwahqekCr2kzSkLOTY'
export const CARPETA_FOTOS = idDe(process.env.DRIVE_FOLDER_CUMPLEANOS) || '1YcF2qj-OWOOyVX2hrxDlbhFOfmT32Nma'
export const origenActivo = cuentaGoogleActiva
export { correoCuentaHoja }

const SCOPE_DRIVE = 'https://www.googleapis.com/auth/drive.readonly'
const DRIVE = 'https://www.googleapis.com/drive/v3/files'

/* Filas de todas las pestañas de mes, con la fecha ya interpretada. */
export async function leerFilasHoja() {
  const pestanas = (await pestanasMatriz(LIBRO_CUMPLEANOS)).filter((p) => mesDePestana(p.titulo))
  const filas = []
  for (const p of pestanas) {
    const mes = mesDePestana(p.titulo)
    const { values = [] } = await leerMatrizBruta({ libro: LIBRO_CUMPLEANOS, pestana: p.titulo, celdas: 'A1:F300' })
    values.forEach((celdas, i) => {
      const [fechaTexto = '', nombreTexto = '', areaTexto = ''] = celdas.map((c) => String(c ?? '').trim())
      if (!nombreTexto) return // vacía, o la fila del título del mes
      if (/^fecha$/i.test(fechaTexto) && /^nombre/i.test(nombreTexto)) return // encabezado
      const f = interpretarFecha(fechaTexto, mes)
      const { nombre, area: areaDelNombre } = separarNombre(nombreTexto)
      filas.push({
        clave: `${p.titulo}:${i + 1}`,
        pestana: p.titulo,
        fila: i + 1,
        mesPestana: mes,
        fechaTexto,
        nombre,
        area: areaDeHoja(areaTexto) || areaDelNombre,
        month: f.ok ? f.month : null,
        day: f.ok ? f.day : null,
        fechaOk: f.ok,
        avisos: f.avisos,
      })
    })
  }
  return filas
}

/* Fotos de la carpeta (solo imágenes). Se guarda unos minutos para no consultar a Drive en cada pantalla. */
let cache = { fotos: null, hasta: 0 }
export async function listarFotos({ refrescar = false } = {}) {
  if (!refrescar && cache.fotos && Date.now() < cache.hasta) return cache.fotos
  const fotos = []
  let pagina = ''
  do {
    const q = encodeURIComponent(`'${CARPETA_FOTOS}' in parents and trashed=false`)
    const campos = encodeURIComponent('nextPageToken,files(id,name,mimeType,size,thumbnailLink)')
    const url = `${DRIVE}?q=${q}&pageSize=200&fields=${campos}&supportsAllDrives=true&includeItemsFromAllDrives=true${pagina ? `&pageToken=${pagina}` : ''}`
    const d = await driveJson(url)
    for (const f of d.files || []) if (/^image\//.test(f.mimeType)) fotos.push({ id: f.id, nombre: f.name, thumb: f.thumbnailLink || '' })
    pagina = d.nextPageToken || ''
  } while (pagina)
  fotos.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  cache = { fotos, hasta: Date.now() + 5 * 60e3 }
  return fotos
}

async function driveJson(url) {
  const t = await tokenGoogle(SCOPE_DRIVE)
  const r = await fetch(url, { headers: { Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(20_000) })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) {
    if (r.status === 401) olvidarTokenGoogle(SCOPE_DRIVE)
    console.error(`[cumpleaños] Drive: ${r.status} ${d.error?.message || ''}`)
    throw new Error(
      r.status === 403 || r.status === 404
        ? `La carpeta de fotos no está disponible: compártela con ${correoCuentaHoja} y revisa que la API de Drive esté habilitada.`
        : `Google Drive rechazó la consulta (${r.status}).`,
    )
  }
  return d
}

/* Imagen reducida de una foto de la carpeta (para la vista previa y para guardarla). Solo sirve fotos de esa carpeta. */
export async function imagenDeFoto(id, ancho = 400) {
  const fotos = await listarFotos()
  const foto = fotos.find((f) => f.id === id)
  if (!foto) return null
  const url = foto.thumb ? foto.thumb.replace(/=s\d+(-[a-z]+)?$/i, `=s${Math.min(Math.max(ancho, 64), 1280)}`) : ''
  if (url) {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000) })
    if (r.ok) return { data: Buffer.from(await r.arrayBuffer()), mime: r.headers.get('content-type') || 'image/jpeg' }
  }
  // Sin miniatura (o caducó el enlace): se baja el archivo.
  const t = await tokenGoogle(SCOPE_DRIVE)
  const r = await fetch(`${DRIVE}/${encodeURIComponent(id)}?alt=media&supportsAllDrives=true`, { headers: { Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(40_000) })
  if (!r.ok) return null
  return { data: Buffer.from(await r.arrayBuffer()), mime: r.headers.get('content-type') || 'image/jpeg' }
}
