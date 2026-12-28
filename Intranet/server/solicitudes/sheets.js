/* Registro de solicitudes en una hoja de Google Sheets (en lugar del correo).
   Usa la misma cuenta de servicio que Gmail (GOOGLE_SERVICE_ACCOUNT_JSON), pero sin delegación en el dominio:
   basta con compartir la hoja con el correo de la cuenta de servicio como «Editor».

   Configuración (variables de entorno, solo en el servidor):
   - GOOGLE_SERVICE_ACCOUNT_JSON  el JSON de la cuenta de servicio (texto completo o en base64).
   - SHEET_ID                     el identificador de la hoja: lo que va entre /d/ y /edit en su dirección.

   Cada tipo de solicitud tiene su propia pestaña (se crea sola con sus encabezados). Los valores se escriben
   como texto (RAW), así que nada de lo que escriba un solicitante se interpreta como fórmula. */
import crypto from 'node:crypto'

const API = process.env.SHEETS_API_URL || 'https://sheets.googleapis.com/v4/spreadsheets'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets'
const b64u = (v) => Buffer.from(v).toString('base64url')

function leerCuenta() {
  const bruto = process.env.GOOGLE_SERVICE_ACCOUNT_JSON || process.env.GMAIL_SERVICE_ACCOUNT_JSON
  if (!bruto) return null
  try {
    const c = JSON.parse(bruto.trim().startsWith('{') ? bruto : Buffer.from(bruto, 'base64').toString('utf8'))
    return c.client_email && c.private_key ? { email: c.client_email, clave: c.private_key } : null
  } catch {
    console.error('[hoja] GOOGLE_SERVICE_ACCOUNT_JSON no es un JSON válido (¿está cortado? debe ir completo, en una sola línea): las hojas de Google quedan desactivadas.')
    return null
  }
}
const cuenta = leerCuenta()
const hojaId = String(process.env.SHEET_ID || '').trim().replace(/^.*\/d\//, '').replace(/\/.*$/, '')
export const hojaActiva = Boolean(cuenta && hojaId)
export const correoCuentaHoja = cuenta?.email || ''

/* Los préstamos de equipos van a su propio libro de Google Sheets (el de TI), en una pestaña que ya existe (por su gid).
   SHEET_ID_PRESTAMOS y SHEET_GID_PRESTAMOS lo cambian sin tocar el código. */
const idDeHoja = (v) => String(v || '').trim().replace(/^.*\/d\//, '').replace(/\/.*$/, '')
export const LIBRO_PRESTAMOS = {
  id: idDeHoja(process.env.SHEET_ID_PRESTAMOS) || '1baGzADgGnI_SB22TYUkCJxsDonA2UMDUFLrodV2xEP8',
  gid: Number(process.env.SHEET_GID_PRESTAMOS || 1259935553),
}
export const hojaPrestamosActiva = Boolean(cuenta)

/* Un token por permiso (Sheets, o Drive solo lectura para las fotos de cumpleaños). */
const tokens = new Map()
export const cuentaGoogleActiva = Boolean(cuenta)
export async function tokenGoogle(scope = SCOPE) {
  return accessToken(scope)
}
export function olvidarTokenGoogle(scope = SCOPE) {
  tokens.delete(scope)
}
async function accessToken(scope = SCOPE) {
  if (!cuenta) throw new Error('Falta GOOGLE_SERVICE_ACCOUNT_JSON en el servidor.')
  const guardado = tokens.get(scope)
  if (guardado && Date.now() < guardado.vence - 60_000) return guardado.valor
  const ahora = Math.floor(Date.now() / 1000)
  const cabecera = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const cuerpo = b64u(JSON.stringify({ iss: cuenta.email, scope, aud: TOKEN_URL, iat: ahora, exp: ahora + 3600 }))
  const firma = crypto.createSign('RSA-SHA256').update(`${cabecera}.${cuerpo}`).sign(cuenta.clave).toString('base64url')
  const r = await fetch(process.env.SHEETS_TOKEN_URL || TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${cabecera}.${cuerpo}.${firma}` }),
    signal: AbortSignal.timeout(15_000),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok || !d.access_token) {
    console.error(`[hoja] token: ${d.error || r.status} ${d.error_description || ''}`)
    throw new Error(`No se pudo autenticar con Google (${d.error || r.status}).`)
  }
  const nuevo = { valor: d.access_token, vence: Date.now() + (d.expires_in || 3600) * 1000 }
  tokens.set(scope, nuevo)
  return nuevo.valor
}

async function llamar(ruta, { method = 'GET', cuerpo, libro = hojaId } = {}) {
  const t = await accessToken()
  const r = await fetch(`${API}/${libro}${ruta}`, {
    method,
    headers: { Authorization: `Bearer ${t}`, ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    signal: AbortSignal.timeout(20_000),
  })
  const d = await r.json().catch(() => ({}))
  if (!r.ok) {
    if (r.status === 401) tokens.delete(SCOPE)
    console.error(`[hoja] ${method} ${ruta.split('?')[0]}: ${r.status} ${d.error?.message || ''}`)
    const e = new Error(
      r.status === 403 || r.status === 404
        ? `La hoja no está disponible: compártela como «Editor» con ${cuenta.email} y revisa su identificador.`
        : `Google Sheets rechazó la operación (${d.error?.status || r.status}).`,
    )
    throw e
  }
  return d
}

/* Un solo escritor a la vez dentro de este proceso: evita crear dos veces la misma pestaña. */
let cola = Promise.resolve()
const enCola = (fn) => {
  const run = cola.then(fn)
  cola = run.catch(() => {})
  return run
}

const rango = (pestana, celdas) => encodeURIComponent(`'${pestana.replace(/'/g, "''")}'!${celdas}`)
const letra = (n) => { let s = ''; for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s }
const existentes = new Set()

async function asegurarPestana(pestana, encabezados) {
  if (existentes.has(pestana)) return
  const { sheets = [] } = await llamar('?fields=sheets.properties.title')
  if (!sheets.some((s) => s.properties.title === pestana)) {
    await llamar(':batchUpdate', { method: 'POST', cuerpo: { requests: [{ addSheet: { properties: { title: pestana, gridProperties: { frozenRowCount: 1 } } } }] } })
    await llamar(`/values/${rango(pestana, `A1:${letra(encabezados.length - 1)}1`)}?valueInputOption=RAW`, { method: 'PUT', cuerpo: { values: [encabezados] } })
  }
  existentes.add(pestana)
}

/* Escribe la fila de la solicitud. Si el número ya está en la columna A (reenvío) la reemplaza; si no, la agrega.
   `encabezados` y `fila` son listas de texto; la primera columna es siempre el número de solicitud. */
export function registrarFila(pestana, encabezados, fila) {
  return enCola(async () => {
    await asegurarPestana(pestana, encabezados)
    const valores = [fila.map((v) => String(v ?? ''))]
    const { values = [] } = await llamar(`/values/${rango(pestana, 'A:A')}`)
    const i = values.findIndex((f) => f[0] === valores[0][0])
    if (i > 0) {
      await llamar(`/values/${rango(pestana, `A${i + 1}:${letra(fila.length - 1)}${i + 1}`)}?valueInputOption=RAW`, { method: 'PUT', cuerpo: { values: valores } })
      return { fila: i + 1, accion: 'actualizada' }
    }
    await llamar(`/values/${rango(pestana, 'A1')}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: 'POST', cuerpo: { values: valores } })
    return { accion: 'agregada' }
  })
}

/* Cambia una celda de la fila de una solicitud (por ejemplo el estado). No falla si la fila no existe. */
export function actualizarCelda(pestana, numero, columna, valor) {
  return enCola(async () => {
    const { values = [] } = await llamar(`/values/${rango(pestana, 'A:A')}`)
    const i = values.findIndex((f) => f[0] === numero)
    if (i < 1) return false
    await llamar(`/values/${rango(pestana, `${letra(columna)}${i + 1}`)}?valueInputOption=RAW`, { method: 'PUT', cuerpo: { values: [[String(valor ?? '')]] } })
    return true
  })
}

/* ---------- Libro de préstamos (hoja de respuestas del formulario FT-GCO-02) ---------- */
const norm = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim()
/* Fecha o fecha y hora (hora de Colombia) como número de serie de Excel/Sheets: la celda conserva el formato de fecha de la columna. */
const serie = (iso, conHora = false) => {
  if (!iso) return ''
  if (conHora) return (new Date(iso).getTime() - 5 * 3600e3) / 86400e3 + 25569
  const [y, m, d] = String(iso).split('-').map(Number)
  return Date.UTC(y, m - 1, d) / 86400e3 + 25569
}
/* Equivalencia con las opciones que ya usa la hoja en «Seleccione Insumo». */
const INSUMO = { 'Parlante + micrófono + cava 30 litros': 'Parlante + microfóno', 'Pendón': 'Pendon' }

/* Columnas de la hoja de respuestas → dato (por el texto del encabezado). Las demás (prioridad, responsable, estado…) las llena
   el equipo después, a mano. Cada elemento prestado ocupa una fila, como en el formulario. */
function filaFormulario(cabecera, r, item) {
  const vistos = new Set()
  return cabecera.map((c) => {
    const n = norm(c)
    if (vistos.has(n)) return ''  // el formulario repite algunos encabezados (los de la 2.ª ronda llevan «2»)
    let v
    switch (n) {
      case 'marca temporal': v = serie(r.marca, true); break
      case 'direccion de correo electronico': v = r.correo; break
      case 'fecha solicitud': v = serie(r.fechaSolicitud); break
      case 'nombre del solicitante': v = r.nombre; break
      case 'cargo': v = r.cargo; break
      case 'area o proyecto': v = r.area; break
      case 'identifique la necesidad': v = 'Préstamo de Activo Fijo o Elemento'; break
      case 'descripcion de la necesidad': v = r.descripcion; break
      case 'cantidad': v = Number(item.cantidad) || item.cantidad; break
      case 'fecha inicio prestamo': v = serie(r.desde); break
      case 'fecha devolucion activo': v = serie(r.hasta); break
      case 'seleccione insumo': v = INSUMO[item.tipo] || item.tipo; break
      default: return ''
    }
    vistos.add(n)
    return v ?? ''
  })
}

/* Agrega al libro de préstamos una fila por elemento. Si la pestaña no tiene los encabezados del formulario, usa sus propios. */
export function registrarPrestamo(r) {
  const libro = LIBRO_PRESTAMOS.id
  return enCola(async () => {
    const { sheets = [] } = await llamar('?fields=sheets.properties(sheetId,title,gridProperties)', { libro })
    const pestana = sheets.find((x) => x.properties.sheetId === LIBRO_PRESTAMOS.gid)?.properties
    if (!pestana) throw new Error('La pestaña de préstamos (gid) no existe en ese libro. Revisa SHEET_GID_PRESTAMOS.')
    const titulo = pestana.title
    const { values = [] } = await llamar(`/values/${rango(titulo, '1:1')}`, { libro })
    const cabecera = (values[0] || []).map((c) => String(c ?? ''))
    const esFormulario = cabecera.some((c) => norm(c) === 'seleccione insumo') && cabecera.some((c) => norm(c) === 'nombre del solicitante')
    let filas
    if (esFormulario) {
      filas = r.items.map((it) => filaFormulario(cabecera, r, it))
    } else {
      const propios = ['Solicitud No.', 'Marca temporal', 'Nombre', 'Cargo', 'Correo', 'Área', 'Insumo', 'Cantidad', 'Fecha inicio préstamo', 'Fecha devolución', 'Descripción']
      if (!cabecera.some((c) => c.trim())) await llamar(`/values/${rango(titulo, `A1:${letra(propios.length - 1)}1`)}?valueInputOption=RAW`, { method: 'PUT', cuerpo: { values: [propios] }, libro })
      filas = r.items.map((it) => [r.numero, r.marca, r.nombre, r.cargo, r.correo, r.area, it.tipo, it.cantidad, r.desde, r.hasta, r.descripcion])
    }
    /* La fila de destino es la siguiente a la última respuesta real (última con dato en la columna A). El «agregar al final» de Google
       cuenta también las filas vacías con formato que hay debajo y escribía muy lejos de las respuestas. */
    const { values: colA = [] } = await llamar(`/values/${rango(titulo, 'A:A')}`, { libro })
    const primera = Math.max(colA.length, 1) + 1
    const ultima = primera + filas.length - 1
    if (ultima > pestana.gridProperties.rowCount) {
      await llamar(':batchUpdate', { method: 'POST', libro, cuerpo: { requests: [{ appendDimension: { sheetId: LIBRO_PRESTAMOS.gid, dimension: 'ROWS', length: ultima - pestana.gridProperties.rowCount + 20 } }] } })
    }
    await llamar(`/values/${rango(titulo, `A${primera}`)}?valueInputOption=RAW`, { method: 'PUT', cuerpo: { values: filas.map((f) => f.map((v) => v ?? '')) }, libro })
    /* Las filas nuevas no heredan el formato de fecha: se copia el de la primera respuesta de la hoja (solo formato, no datos). */
    if (esFormulario) {
      const ancho = cabecera.length
      await llamar(':batchUpdate', { method: 'POST', libro, cuerpo: { requests: [{ copyPaste: {
        source: { sheetId: LIBRO_PRESTAMOS.gid, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: ancho },
        destination: { sheetId: LIBRO_PRESTAMOS.gid, startRowIndex: primera - 1, endRowIndex: ultima, startColumnIndex: 0, endColumnIndex: ancho },
        pasteType: 'PASTE_FORMAT',
      } }] } }).catch((e) => console.warn('[hoja] no se pudo copiar el formato de fecha:', e.message))
    }
    return { pestana: titulo, fila: primera, filas: filas.length }
  })
}

/* ---------- Matriz de seguimiento de incapacidades y licencias (FT-OP-35) ----------
   Libro de la persona que lleva las incapacidades. Cada pestaña es un año («AÑO 2026»); la hoja ya trae filas numeradas
   y con fórmulas debajo de la última incapacidad, así que solo se llenan las celdas pedidas de la primera fila libre
   (sin tocar el resto) y el formato de la hoja se conserva tal cual.
   SHEET_ID_INCAPACIDADES / SHEET_GID_INCAPACIDADES cambian el libro sin tocar el código (por defecto, el libro de pruebas). */
export const LIBRO_INCAPACIDADES = {
  id: idDeHoja(process.env.SHEET_ID_INCAPACIDADES) || '112LtwHhFwrhzSdmNQXHzzw7r_T_uCcvmwlAkHtROM50',
  gid: Number(process.env.SHEET_GID_INCAPACIDADES || 1044008309),
}
export const matrizIncapacidadesActiva = Boolean(cuenta)
const MESES_HOJA = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
export const EMPRESA_USUARIA = 'GESTION Y SERVICIOS ADMIN'
export const ARL_FIJA = 'ARL SEGUROS BOLIVAR'
/* Tipo de IT de la matriz según el caso del formulario: EG = general y tránsito, AT = laboral, MA = maternidad y paternidad. */
export const TIPO_IT = { general: 'EG-A', transito: 'EG-A', laboral: 'AT-A', maternidad: 'MA-A', paternidad: 'MA-A' }

let epsCache = { lista: null, vence: 0 }
/* EPS que acepta la hoja (lista «DATOS BASICOS», B2:B20), guardada una hora. Devuelve null si no se pudo leer. */
export async function listarEps() {
  if (epsCache.lista && Date.now() < epsCache.vence) return epsCache.lista
  try {
    const { values = [] } = await llamar(`/values/${rango('DATOS BASICOS', 'B2:B40')}`, { libro: LIBRO_INCAPACIDADES.id })
    const lista = values.map((f) => String(f[0] ?? '').trim()).filter(Boolean)
    if (lista.length) epsCache = { lista, vence: Date.now() + 3600e3 }
    return lista.length ? lista : null
  } catch (e) {
    console.warn('[hoja] no se pudo leer la lista de EPS:', e.message)
    return epsCache.lista
  }
}

/* r: { cedula, nombre, caso, eps, fecha (ISO) }. Devuelve { pestana, fila, no }. */
export function registrarIncapacidadMatriz(r) {
  const libro = LIBRO_INCAPACIDADES.id
  return enCola(async () => {
    const hora = new Date(new Date(r.fecha).getTime() - 5 * 3600e3) // hora de Colombia
    const anio = hora.getUTCFullYear()
    const mes = MESES_HOJA[hora.getUTCMonth()]
    const { sheets = [] } = await llamar('?fields=sheets.properties(sheetId,title,gridProperties)', { libro })
    const delAnio = sheets.find((x) => norm(x.properties.title) === `ano ${anio}`)
    const pest = (delAnio || sheets.find((x) => x.properties.sheetId === LIBRO_INCAPACIDADES.gid))?.properties
    if (!pest) throw new Error('No se encontró la pestaña de incapacidades del año. Revisa SHEET_GID_INCAPACIDADES.')
    if (!delAnio) console.warn(`[hoja] no hay pestaña «AÑO ${anio}» en la matriz de incapacidades; se usa «${pest.title}».`)
    const t = pest.title

    /* Columnas A:B de toda la pestaña: la última cédula escrita marca dónde sigue. Las filas siguientes ya están numeradas (solo columna A). */
    const { values = [] } = await llamar(`/values/${rango(t, 'A1:B')}?valueRenderOption=UNFORMATTED_VALUE`, { libro })
    let ultima = 4
    values.forEach((f, i) => { if (i >= 4 && String(f[1] ?? '').trim() !== '') ultima = i + 1 })
    const fila = ultima + 1
    const actual = values[fila - 1]?.[0]
    let no = typeof actual === 'number' ? actual : null
    if (no === null) {
      let previo = 0
      for (let i = fila - 2; i >= 4; i--) if (typeof values[i]?.[0] === 'number') { previo = values[i][0]; break }
      no = previo + 1
    }
    if (fila > pest.gridProperties.rowCount) {
      await llamar(':batchUpdate', { method: 'POST', libro, cuerpo: { requests: [{ appendDimension: { sheetId: pest.sheetId, dimension: 'ROWS', length: fila - pest.gridProperties.rowCount + 20 } }] } })
    }

    const cedula = String(r.cedula || '').replace(/[.\s-]/g, '')
    const nombre = String(r.nombre || '').replace(/\s+/g, ' ').replace(/^[=+\-@]+/, '').trim().toUpperCase()
    const ref = `'${t.replace(/'/g, "''")}'`
    const data = [
      { range: `${ref}!B${fila}:C${fila}`, values: [[/^\d+$/.test(cedula) ? Number(cedula) : cedula, nombre]] },
      { range: `${ref}!F${fila}:H${fila}`, values: [[EMPRESA_USUARIA, mes, anio]] },
      { range: `${ref}!R${fila}:T${fila}`, values: [[TIPO_IT[r.caso] || '', r.eps || '', ARL_FIJA]] },
    ]
    if (actual === undefined || actual === '') data.push({ range: `${ref}!A${fila}`, values: [[no]] })
    await llamar('/values:batchUpdate', { method: 'POST', libro, cuerpo: { valueInputOption: 'RAW', data } })

    /* Si la fila es nueva (más allá de las numeradas), toma el formato de la anterior. Las que ya existían conservan el suyo. */
    if (values.length < fila) {
      await llamar(':batchUpdate', { method: 'POST', libro, cuerpo: { requests: [{ copyPaste: {
        source: { sheetId: pest.sheetId, startRowIndex: fila - 2, endRowIndex: fila - 1, startColumnIndex: 0, endColumnIndex: 22 },
        destination: { sheetId: pest.sheetId, startRowIndex: fila - 1, endRowIndex: fila, startColumnIndex: 0, endColumnIndex: 22 },
        pasteType: 'PASTE_FORMAT',
      } }] } }).catch((e) => console.warn('[hoja] no se pudo copiar el formato:', e.message))
    }
    return { pestana: t, fila, no }
  })
}

/* Solo lectura: valores de un rango de la matriz de incapacidades (libro y pestañas). Sirve para mostrar el seguimiento. */
export async function leerMatrizBruta({ libro = LIBRO_INCAPACIDADES.id, pestana, celdas }) {
  return llamar(`/values/${rango(pestana, celdas)}?valueRenderOption=FORMATTED_VALUE`, { libro })
}
export async function pestanasMatriz(libro = LIBRO_INCAPACIDADES.id) {
  const { sheets = [] } = await llamar('?fields=sheets.properties(sheetId,title,gridProperties)', { libro })
  return sheets.map((s) => ({ id: s.properties.sheetId, titulo: s.properties.title, filas: s.properties.gridProperties?.rowCount, columnas: s.properties.gridProperties?.columnCount }))
}
