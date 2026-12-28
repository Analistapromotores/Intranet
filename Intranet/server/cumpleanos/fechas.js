/* Interpreta la fecha de cumpleaños tal como la escriben en la hoja, sin importar el formato.
   Solo interesan el día y el mes: si traen año (el de nacimiento) se ignora y nunca se guarda.

   Formatos que entiende: 26-ene · 2/2 · 24 enero 2001 · 19 DE JULIO · 20/oct · 02-12 · 29/05/1997 · 2001-01-24 ·
   «enero 24» y el número de serie que usa Excel/Sheets para las fechas.
   Si hay duda entre día/mes y mes/día, manda la pestaña (cada mes tiene la suya) y se deja un aviso. */

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const ABREV = { ene: 1, jan: 1, feb: 2, mar: 3, abr: 4, apr: 4, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12, dec: 12 }

export const nombreDeMes = (m) => MESES[m - 1] || ''
export const mesDePestana = (titulo) => {
  const t = sinTildes(titulo)
  const i = MESES.findIndex((m) => m === t)
  return i === -1 ? null : i + 1
}

const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

function mesDeTexto(palabra) {
  const p = sinTildes(palabra).replace(/\./g, '')
  const entero = MESES.indexOf(p)
  if (entero !== -1) return entero + 1
  if (p.length >= 3 && ABREV[p.slice(0, 3)] && MESES.some((m) => m.startsWith(p) || p.startsWith(m.slice(0, 3)))) return ABREV[p.slice(0, 3)]
  return null
}

const diasDelMes = (m) => new Date(2024, m, 0).getDate() // 2024 es bisiesto: el 29 de febrero es válido

/* Devuelve { month, day, avisos[], ok } — ok es false si no se pudo leer una fecha válida. */
export function interpretarFecha(textoOriginal, mesPestana = null) {
  const avisos = []
  const bruto = String(textoOriginal ?? '').trim()
  const fallo = (aviso) => ({ ok: false, month: null, day: null, avisos: [aviso] })
  if (!bruto) return fallo('No tiene fecha.')

  let t = sinTildes(bruto).replace(/\s+/g, ' ').replace(/\bde\b/g, ' ').replace(/\s+/g, ' ').trim()
  let day
  let month
  let m

  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t))) {
    month = Number(m[2])
    day = Number(m[3])
  } else if ((m = /^(\d{1,2})\s*[-/. ]\s*(\d{1,2})(?:\s*[-/. ]\s*\d{2,4})?$/.exec(t))) {
    const a = Number(m[1])
    const b = Number(m[2])
    day = a
    month = b
    if (b > 12 && a <= 12) { day = b; month = a; avisos.push('Venía como mes/día: se interpretó al revés.') }
    else if (mesPestana && b !== mesPestana && a === mesPestana && a <= 12 && b <= diasDelMes(a)) {
      day = b
      month = a
      avisos.push('Venía como mes/día: se interpretó al revés porque la pestaña es de ese mes.')
    }
  } else if ((m = /^(\d{1,2})\s*[-/. ]?\s*([a-z]{3,12})\.?(?:\s*[-/. ]?\s*\d{2,4})?$/.exec(t)) && mesDeTexto(m[2])) {
    day = Number(m[1])
    month = mesDeTexto(m[2])
  } else if ((m = /^([a-z]{3,12})\.?\s*[-/. ]?\s*(\d{1,2})(?:\s*[-/. ,]\s*\d{2,4})?$/.exec(t)) && mesDeTexto(m[1])) {
    month = mesDeTexto(m[1])
    day = Number(m[2])
  } else if (/^\d{5}(\.\d+)?$/.test(t) && Number(t) > 20000 && Number(t) < 80000) {
    const f = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(t)) * 86400e3)
    month = f.getUTCMonth() + 1
    day = f.getUTCDate()
  } else {
    return fallo(`No se entiende la fecha «${bruto}».`)
  }

  if (!Number.isInteger(month) || month < 1 || month > 12) return fallo(`El mes de «${bruto}» no es válido.`)
  if (!Number.isInteger(day) || day < 1 || day > diasDelMes(month)) return fallo(`El día de «${bruto}» no existe en ${nombreDeMes(month)}.`)
  if (mesPestana && month !== mesPestana) {
    avisos.push(`La fecha es de ${nombreDeMes(month)} pero está en la pestaña de ${nombreDeMes(mesPestana)}.`)
  }
  return { ok: true, month, day, avisos }
}
