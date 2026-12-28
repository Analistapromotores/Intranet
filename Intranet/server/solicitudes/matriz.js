/* Lectura de la matriz de seguimiento de incapacidades (FT-OP-35, Google Sheets) para el perfil de incapacidades.
   Solo lectura: la hoja sigue siendo de quien la lleva; aquí se organiza lo que ya tiene para consultarlo y filtrarlo.

   Estructura de cada pestaña «AÑO 20xx» (encabezados en la fila 4, datos desde la 5):
   - A:W   la persona y su incapacidad (cédula, cargo, empresa, diagnóstico CIE-10, fechas, días, tipo de IT, EPS…).
   - X:AA  columnas calculadas por fórmulas (sin encabezado en la hoja; el de AA dice «NUMERO INCAPACIDAD» pero trae el estado de la radicación).
   - AB:AJ radicación en la EPS y derecho de petición.   AK:AS pago de la EPS o ARL y ESTADO general.
   - AT:BB nómina.   BC:BL contabilidad.   BM:BX días transcurridos y valores pendientes.   BY supervisión. */
import { leerMatrizBruta, matrizIncapacidadesActiva, pestanasMatriz, LIBRO_INCAPACIDADES } from './sheets.js'

const letraAIndice = (l) => [...l].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
const L = (l) => letraAIndice(l)

const TEXTO = (v) => String(v ?? '').replace(/\s+/g, ' ').trim()
const vacio = (v) => !v || /^(no\s*aplica|n\/a|#ref!?)$/i.test(v)
const PRIMERO = (v) => TEXTO(v).split('|')[0].trim()

/* dd/mm/aaaa, d/m/aa… → 'aaaa-mm-dd' (o '' si no es una fecha). */
export function fechaISO(v) {
  const m = TEXTO(v).match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (!m) return ''
  const anio = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
  return `${anio}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`
}
/* '$1.234.567' → 1234567 (0 si no es un valor). */
export function pesos(v) {
  const t = TEXTO(v).replace(/[^\d,.-]/g, '')
  if (!t || /[^\d.,-]/.test(t)) return 0
  const n = Number(t.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

/* Campos de la lista (los que se muestran en la tabla y sirven para filtrar). */
const LISTA = {
  no: 'A', cedula: 'B', nombre: 'C', sexo: 'D', cargo: 'E', empresa: 'F', mes: 'G', anio: 'H', cie: 'I', diagnostico: 'J',
  recibida: 'L', inicio: 'M', final: 'N', prorroga: 'O', dias: 'P', tipo: 'R', eps: 'S', observaciones: 'U', administradora: 'W',
  tramo: 'X', vigencia: 'Y', seguimiento: 'Z', radicacion: 'AA', numeroRadicado: 'AB', fechaRadicado: 'AC', fechaPago: 'AK',
  valorTotal: 'AO', valorPagado: 'AP', estado: 'AS',
}

/* Secciones del detalle de una fila. `titulo` es el de la hoja, salvo donde la hoja no lo trae. */
const SECCIONES = [
  ['La incapacidad', ['A:W']],
  ['Seguimiento automático', [['X', 'Rango de días y pago'], ['Y', 'Vigencia'], ['Z', 'Seguimiento y alertas'], ['AA', 'Estado de la radicación']]],
  ['Radicación en la EPS o ARL', ['AB:AJ']],
  ['Pago de la EPS o ARL', ['AK:AS']],
  ['Nómina', ['AT:BB']],
  ['Contabilidad', ['BC:BL']],
  ['Tiempos y valores pendientes', ['BM:BX']],
  ['Supervisión', ['BY:BY']],
]

const cache = new Map()
const VIGENCIA_MS = 90_000

function filaAObjeto(f, numeroFila) {
  const o = { fila: numeroFila }
  for (const [k, l] of Object.entries(LISTA)) o[k] = TEXTO(f[L(l)])
  o.vigenciaTipo = PRIMERO(f[L('Y')]).toUpperCase()
  o.vigenciaDetalle = TEXTO(f[L('Y')]).split('|').slice(1).map((x) => x.trim()).join(' · ')
  const seg = TEXTO(f[L('Z')]).split('|').map((x) => x.trim())
  o.seguimiento = seg[0] || ''
  o.alerta = seg.slice(1).join(' · ').replace(/^⚠️\s*/, '')
  o.fInicio = fechaISO(o.inicio)
  o.fFinal = fechaISO(o.final)
  o.fRecibida = fechaISO(o.recibida)
  o.total = pesos(f[L('AO')])
  o.pagado = pesos(f[L('AP')])
  o.porCobrar = pesos(f[L('BF')])
  return o
}

/* Qué cuenta como cada KPI (se explica en la pantalla). */
export function calcularKpis(filas) {
  const k = { total: filas.length, enCurso: 0, porRadicar: 0, radicadas: 0, pagadas: 0, mas180: 0, valorTotal: 0, valorPagado: 0 }
  for (const f of filas) {
    if (['ACTIVA', 'VENCE PRONTO', 'VENCE HOY'].includes(f.vigenciaTipo)) k.enCurso++
    const est = f.estado.toLowerCase()
    if (est === 'pendiente radicar' || /sin radicar/i.test(f.radicacion)) k.porRadicar++
    if (est === 'radicada') k.radicadas++
    if (est === 'pagada') k.pagadas++
    if (est.startsWith('superior a 180')) k.mas180++
    k.valorTotal += f.total
    k.valorPagado += f.pagado
  }
  return k
}

async function cargarAnio(anio, { refrescar = false } = {}) {
  const clave = String(anio)
  const hit = cache.get(clave)
  if (!refrescar && hit && Date.now() - hit.cuando < VIGENCIA_MS) return hit
  const pestanas = await pestanasMatriz()
  const anios = pestanas.map((p) => p.titulo.match(/^A[ÑN]O\s+(\d{4})$/i)?.[1]).filter(Boolean).sort().reverse()
  const pest = pestanas.find((p) => new RegExp(`^A[ÑN]O\\s+${anio}$`, 'i').test(p.titulo))
  if (!pest) {
    const e = new Error(`No hay una pestaña del año ${anio} en la matriz.`)
    e.status = 404
    throw e
  }
  const d = await leerMatrizBruta({ pestana: pest.titulo, celdas: `A5:BY${Math.min(pest.filas || 3000, 4000)}` })
  const crudas = []
  ;(d.values || []).forEach((f, i) => { if (TEXTO(f[1])) crudas.push([f, i + 5]) })
  const filas = crudas.map(([f, n]) => filaAObjeto(f, n))
  const nuevo = { cuando: Date.now(), anio: String(anio), pestana: pest.titulo, anios, filas, crudas: new Map(crudas.map(([f, n]) => [n, f])), encabezados: null }
  cache.set(clave, nuevo)
  return nuevo
}

export async function listaMatriz(anio, opciones) {
  if (!matrizIncapacidadesActiva) {
    const e = new Error('No hay una cuenta de Google configurada para leer la matriz (GOOGLE_SERVICE_ACCOUNT_JSON).')
    e.status = 503
    throw e
  }
  const a = await cargarAnio(anio, opciones)
  return {
    libro: LIBRO_INCAPACIDADES.id,
    anio: a.anio,
    anios: a.anios,
    pestana: a.pestana,
    actualizado: new Date(a.cuando).toISOString(),
    kpis: calcularKpis(a.filas),
    filas: a.filas,
  }
}

const rangoColumnas = (spec) => {
  const [a, b] = spec.split(':')
  return Array.from({ length: L(b) - L(a) + 1 }, (_, i) => L(a) + i)
}
const letraDe = (n) => { let s = ''; for (n += 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s }

export async function detalleMatriz(anio, fila) {
  const a = await cargarAnio(anio)
  const f = a.crudas.get(Number(fila))
  if (!f) {
    const e = new Error('Esa fila ya no está en la matriz.')
    e.status = 404
    throw e
  }
  if (!a.encabezados) {
    const h = await leerMatrizBruta({ pestana: a.pestana, celdas: 'A4:BY4' })
    a.encabezados = (h.values?.[0] || []).map(TEXTO)
  }
  const secciones = SECCIONES.map(([titulo, partes]) => {
    const campos = []
    for (const parte of partes) {
      const cols = Array.isArray(parte) ? [L(parte[0])] : rangoColumnas(parte)
      for (const c of cols) {
        const valor = TEXTO(f[c])
        if (!valor) continue
        const etiqueta = Array.isArray(parte) ? parte[1] : (a.encabezados[c] || letraDe(c))
        campos.push({ etiqueta: etiqueta.replace(/\s+/g, ' ').trim(), valor, vacio: vacio(valor), col: letraDe(c) })
      }
    }
    return { titulo, campos }
  }).filter((s) => s.campos.length)
  return { fila: Number(fila), anio: a.anio, pestana: a.pestana, resumen: filaAObjeto(f, Number(fila)), secciones }
}

/* Para unir una solicitud de la intranet con su fila de la matriz. */
export async function resumenFila(anio, fila) {
  try {
    const a = await cargarAnio(anio)
    const f = a.crudas.get(Number(fila))
    return f ? filaAObjeto(f, Number(fila)) : null
  } catch {
    return null
  }
}
