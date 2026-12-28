/* Cruce de nombres: une las filas de la hoja con las fotos de la carpeta y con las personas ya registradas,
   aunque los nombres no estén escritos igual (apellidos primero o después, mayúsculas, tildes, errores de tipeo).
   Lo que no se puede decidir con seguridad no se asigna solo: queda como «probable» o «dudosa» para que lo revise el gestor. */

const PARTICULAS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'dos', 'san', 'don', 'dona', 'sr', 'sra', 'senor', 'senora'])
/* Palabras que los archivos y la hoja usan como etiqueta del lugar o del cargo, no como parte del nombre. */
const ETIQUETAS = new Set([
  'gys', 'g&s', 'infraestructura', 'quindio', 'promotores', 'promotor', 'aux', 'auxiliar', 'administrativo', 'administrativa',
  'vivero', 'servicios', 'serv', 'generales', 'pasaportes', 'mediadores', 'corpoquindio', 'valleinn', 'foto', 'copia',
])

export const sinTildes = (s) => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/* Nombre para mostrar: «CABEZAS BONILLA JUAN FELIPE» → «Cabezas Bonilla Juan Felipe». */
export function tituloDeNombre(texto) {
  return String(texto ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .split(' ')
    .map((p, i) => (i > 0 && PARTICULAS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ')
}

/* Separa del nombre las etiquetas que a veces escriben pegadas («Jose Ceron SErvicios GEnerales»). */
export function separarNombre(texto) {
  let nombre = String(texto ?? '').replace(/\s+/g, ' ').trim()
  let area = ''
  const m = /\b(servicios generales|serv\.? generales|vivero)\b\.?\s*$/i.exec(nombre)
  if (m) {
    area = /vivero/i.test(m[1]) ? 'Vivero' : 'Servicios generales'
    nombre = nombre.slice(0, m.index).trim()
  }
  return { nombre: tituloDeNombre(nombre), area }
}

export function areaDeHoja(texto) {
  const t = sinTildes(texto).trim()
  if (!t) return ''
  if (t.startsWith('quind')) return 'Corpoquindío'
  if (t === 'gys' || t === 'g&s') return 'G&S'
  return tituloDeNombre(texto)
}

/* Escribir igual lo que suena igual: Leidy/Leydi, Valencia/Balencia. Johan y Joan, Paola y Paula siguen siendo nombres distintos. */
const fonetica = (t) => t.replace(/y/g, 'i').replace(/z/g, 's').replace(/v/g, 'b')

function distancia(a, b) {
  // Damerau-Levenshtein con tope: solo interesa saber si es 0, 1 o más.
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > 1) return 2
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c)
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}
/* Un error de tipeo solo se perdona en palabras largas: en las cortas, una letra distinta es otro nombre (Paola ≠ Paula). */
const mismaPalabra = (a, b) => a === b || (a.length >= 6 && b.length >= 6 && distancia(a, b) <= 1)

/* Palabras del nombre listas para comparar, y las etiquetas aparte (para desempatar con el área). */
export function ficha(texto) {
  const crudo = sinTildes(texto)
    .replace(/\.[a-z0-9]{2,4}$/i, '') // extensión del archivo
    .replace(/\(\d+\)/g, ' ')
    .replace(/[^a-z0-9&\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
  const palabras = []
  const etiquetas = []
  for (const p of crudo) {
    if (PARTICULAS.has(p) || /^\d+$/.test(p)) continue
    if (ETIQUETAS.has(p)) etiquetas.push(p)
    else palabras.push(fonetica(p))
  }
  return { palabras, etiquetas }
}

/* Cuántas palabras de A aparecen en B (cada palabra de B se usa una sola vez). */
function coincidencias(a, b) {
  const usadas = new Set()
  let n = 0
  for (const p of a) {
    const i = b.findIndex((q, k) => !usadas.has(k) && mismaPalabra(p, q))
    if (i !== -1) { usadas.add(i); n++ }
  }
  return n
}

/* ¿Dos nombres son la misma persona? (para no duplicar a quien ya está registrado) */
export function mismaPersona(nombreA, nombreB) {
  const a = ficha(nombreA).palabras
  const b = ficha(nombreB).palabras
  if (!a.length || !b.length) return false
  const n = coincidencias(a, b)
  // Todas las palabras del nombre más corto deben estar en el otro: «Juan Carlos Arenas» no es «Ocampo López Juan Carlos».
  return n >= 2 && n >= Math.min(a.length, b.length)
}

/* Puntaje de una foto frente a una persona de la hoja. 0 = no es candidata. */
function puntaje(foto, fila) {
  const pf = foto.ficha.palabras
  const pp = fila.ficha.palabras
  if (!pf.length || !pp.length) return 0
  const n = coincidencias(pf, pp)
  if (n === 0) return 0
  const unica = pf.length === 1
  if (!unica && n < 2) return 0 // «Alexander Leon» no es «Daniel Alexander Muelas»
  let s = (n / pf.length) * 0.7 + (n / pp.length) * 0.3
  const area = sinTildes(fila.area)
  if (foto.ficha.etiquetas.some((e) => area.includes(e.slice(0, 5)))) s += 0.1
  return Math.min(1, s)
}

/* Propone una foto para cada fila. Cada foto se usa una sola vez; las dudas se marcan, no se resuelven a ciegas.
   filas: [{ clave, nombre, area }]   fotos: [{ id, nombre }]
   → Map clave → { foto, confianza: 'segura'|'probable'|'dudosa'|null, candidatas: [{ id, nombre, puntaje }] } */
export function emparejarFotos(filas, fotos) {
  const F = filas.map((f) => ({ ...f, ficha: ficha(f.nombre) }))
  const P = fotos.map((f) => ({ ...f, ficha: ficha(f.nombre) }))
  const pares = []
  for (const f of F) for (const p of P) {
    const s = puntaje(p, f)
    if (s > 0) pares.push({ fila: f, foto: p, s, unica: p.ficha.palabras.length === 1 })
  }
  const resultado = new Map(F.map((f) => [f.clave, { foto: null, confianza: null, candidatas: [] }]))
  const candidatasDe = (clave) => pares.filter((x) => x.fila.clave === clave).sort((a, b) => b.s - a.s)
  for (const f of F) {
    resultado.get(f.clave).candidatas = candidatasDe(f.clave).slice(0, 4).map((x) => ({ id: x.foto.id, nombre: x.foto.nombre, puntaje: Number(x.s.toFixed(2)) }))
  }

  const filaTomada = new Set()
  const fotoTomada = new Set()
  const tomar = (par, confianza) => {
    resultado.get(par.fila.clave).foto = { id: par.foto.id, nombre: par.foto.nombre }
    resultado.get(par.fila.clave).confianza = confianza
    filaTomada.add(par.fila.clave)
    fotoTomada.add(par.foto.id)
  }

  // 1) Fotos con nombre y apellido: se asignan cuando la mejor pareja es clara para ambos lados.
  const completas = pares.filter((x) => !x.unica).sort((a, b) => b.s - a.s)
  for (const x of completas) {
    if (filaTomada.has(x.fila.clave) || fotoTomada.has(x.foto.id)) continue
    // La misma foto encaja igual de bien con otra persona (dos «Juan Carlos»): no se decide sola.
    const otrasPersonas = completas.filter((y) => y.foto.id === x.foto.id && y.fila.clave !== x.fila.clave && !filaTomada.has(y.fila.clave) && y.s >= x.s - 0.08)
    if (otrasPersonas.length) { resultado.get(x.fila.clave).confianza ??= 'dudosa'; continue }
    // Si la persona tiene dos fotos buenas (Daniela Solarte ×2), se toma la primera y la otra queda como alternativa en la lista.
    tomar(x, 'segura')
  }

  // 2) Fotos con solo el nombre de pila. Solo se asignan cuando no hay duda razonable:
  //    - la foto no puede ser de otra persona, o el área que trae el archivo («Pedro infraestructura») la resuelve;
  //    - ninguna persona que ya tiene su foto completa lleva ese mismo nombre (sería una segunda foto suya);
  //    - ninguna otra foto compite por la misma persona con igual o más derecho.
  const sueltas = pares.filter((x) => x.unica)
  const alcance = new Map() // a cuántas personas de la hoja podría pertenecer cada foto suelta
  for (const x of sueltas) alcance.set(x.foto.id, (alcance.get(x.foto.id) || 0) + 1)
  const esDeAlguienConFoto = (fotoId) => sueltas.some((x) => x.foto.id === fotoId && filaTomada.has(x.fila.clave))
  const areaCoincide = (x) => x.foto.ficha.etiquetas.some((e) => sinTildes(x.fila.area).includes(e.slice(0, 5)))
  const libres = F.filter((f) => !filaTomada.has(f.clave))
  for (const f of libres) {
    const opciones = sueltas.filter((x) => x.fila.clave === f.clave && !fotoTomada.has(x.foto.id))
    if (!opciones.length) continue
    const ranking = opciones
      .map((x) => ({ x, area: areaCoincide(x), alcance: alcance.get(x.foto.id), ajena: esDeAlguienConFoto(x.foto.id) }))
      .sort((a, b) => Number(b.area) - Number(a.area) || a.alcance - b.alcance)
    const [primera, segunda] = ranking
    const gana = !segunda || primera.area !== segunda.area || primera.alcance < segunda.alcance
    const clara = (primera.area || (primera.alcance === 1 && !primera.ajena)) && gana
    // Con otra persona que también podría llevar esa foto (y sin área que lo resuelva) no se asigna sola.
    if (clara) tomar(primera.x, 'probable')
    else resultado.get(f.clave).confianza ??= 'dudosa'
  }

  // Quien tiene candidatas pero ninguna asignada queda como «dudosa»; sin candidatas, sin foto.
  for (const f of F) {
    const r = resultado.get(f.clave)
    if (!r.foto && r.candidatas.length) r.confianza = 'dudosa'
  }
  return resultado
}
