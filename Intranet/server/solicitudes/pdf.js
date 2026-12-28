/* Convierte un libro de Excel (ya generado desde la plantilla) en PDF, sin LibreOffice ni navegador:
   lee el modelo de ExcelJS (celdas combinadas, anchos, bordes, rellenos, texto con ajuste, imágenes) y lo dibuja con pdfkit.
   El resultado es fiel al formato (una hoja por página, ajustada al ancho), no una captura pixel a pixel de Excel. */
import ExcelJS from 'exceljs'
import PDFDocument from 'pdfkit'

const PT_POR_PX = 0.75
const anchoColumna = (chars) => (Math.trunc(chars * 7 + 5)) * PT_POR_PX
const ALTO_FILA = 15

/* Colores de tema/indexados más comunes; lo demás queda sin color. */
const TEMA = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47']
const INDEXADO = { 8: '000000', 9: 'FFFFFF', 10: 'FF0000', 11: '00FF00', 12: '0000FF', 13: 'FFFF00', 64: '000000' }

function color(c) {
  if (!c) return null
  if (c.argb) return `#${String(c.argb).slice(-6)}`
  if (c.theme !== undefined && TEMA[c.theme]) return `#${TEMA[c.theme]}`
  if (c.indexed !== undefined && INDEXADO[c.indexed]) return `#${INDEXADO[c.indexed]}`
  return null
}

/* Las fuentes estándar de PDF solo cubren Latin-1 y unos pocos signos: lo demás se sustituye. */
function limpio(t) {
  return String(t ?? '')
    .replace(/☒|☑|✔|✓/g, '[X]')
    .replace(/☐/g, '[  ]')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u00a0/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[^\u0009\u000a\u0020-\u007e\u00a1-\u00ff\u2013\u2014\u201c\u201d\u2022\u20ac]/g, '')
}

function familia(nombre = '') {
  const n = String(nombre).toLowerCase()
  if (/times|georgia|garamond|cambria|serif/.test(n) && !/sans/.test(n)) return 'Times'
  if (/courier|consolas|mono/.test(n)) return 'Courier'
  return 'Helvetica'
}
function fuente(f = {}) {
  const fam = familia(f.name)
  const b = Boolean(f.bold)
  const i = Boolean(f.italic)
  if (fam === 'Times') return b && i ? 'Times-BoldItalic' : b ? 'Times-Bold' : i ? 'Times-Italic' : 'Times-Roman'
  if (fam === 'Courier') return b && i ? 'Courier-BoldOblique' : b ? 'Courier-Bold' : i ? 'Courier-Oblique' : 'Courier'
  return b && i ? 'Helvetica-BoldOblique' : b ? 'Helvetica-Bold' : i ? 'Helvetica-Oblique' : 'Helvetica'
}

const num = (n, dec = 0) => Number(n).toLocaleString('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: dec })
const dos = (n) => String(n).padStart(2, '0')

/* Texto visible de una celda según su formato numérico (lo suficiente para estos formatos). */
function textoDe(cell) {
  let v = cell.value
  if (v === null || v === undefined) return ''
  if (typeof v === 'object' && !(v instanceof Date)) {
    if (v.richText) return v.richText.map((t) => t.text).join('')
    if ('result' in v) v = v.result
    else if (v.text !== undefined) v = v.text
    else if (v.error) return ''
  }
  if (v === null || v === undefined) return ''
  const fmt = String(cell.numFmt || '')
  if (v instanceof Date) {
    const f = `${dos(v.getUTCDate())}/${dos(v.getUTCMonth() + 1)}/${v.getUTCFullYear()}`
    return /h/i.test(fmt) && !/d|y/i.test(fmt) ? `${dos(v.getUTCHours())}:${dos(v.getUTCMinutes())}` : f
  }
  if (typeof v === 'number') {
    if (fmt.includes('%')) return `${num(v * 100, (fmt.split('.')[1] || '').replace(/[^0]/g, '').length)} %`
    if (fmt.includes('$')) return `$ ${num(v)}`
    if (/#,##0|0,0/.test(fmt)) return num(v, (fmt.split('.')[1] || '').replace(/[^0]/g, '').length)
    return String(v)
  }
  if (typeof v === 'boolean') return v ? 'VERDADERO' : 'FALSO'
  return String(v)
}

const LINEA = { thin: 0.5, hair: 0.25, medium: 1, thick: 1.6, double: 1.2, dotted: 0.5, dashed: 0.5, mediumDashed: 1, dashDot: 0.5, mediumDashDot: 1, dashDotDot: 0.5, slantDashDot: 0.5, mediumDashDotDot: 1 }

const conBorde = (b) => Boolean(b && ['top', 'left', 'bottom', 'right'].some((k) => b[k]?.style))

function decodificar(ref) {
  const m = /^([A-Z]+)(\d+)$/.exec(ref)
  let c = 0
  for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64
  return { c, r: Number(m[2]) }
}

export async function excelAPdf(buffer) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)
  const ws = wb.worksheets[0]

  /* Combinadas: ancla → rectángulo; el resto de sus celdas no se dibuja por separado. */
  const combinadas = new Map()
  const cubiertas = new Set()
  for (const rango of ws.model.merges || []) {
    const [a, b] = rango.split(':').map(decodificar)
    combinadas.set(`${a.r},${a.c}`, { r2: b.r, c2: b.c })
    for (let r = a.r; r <= b.r; r++) for (let c = a.c; c <= b.c; c++) if (r !== a.r || c !== a.c) cubiertas.add(`${r},${c}`)
  }

  /* Extensión usada: hasta la última columna/fila con contenido, combinación o imagen. */
  let nCol = 1
  let nFil = 1
  ws.eachRow({ includeEmpty: false }, (row, r) => {
    nFil = Math.max(nFil, r)
    row.eachCell({ includeEmpty: true }, (cell, c) => { if (cell.value !== null || conBorde(cell.border)) nCol = Math.max(nCol, c) })
  })
  for (const [k, { r2, c2 }] of combinadas) { nCol = Math.max(nCol, c2); nFil = Math.max(nFil, r2); void k }

  const anchos = []
  const xs = [0]
  for (let c = 1; c <= nCol; c++) {
    const col = ws.getColumn(c)
    anchos[c] = col.hidden ? 0 : anchoColumna(col.width || 8.43)
    xs[c] = xs[c - 1] + anchos[c]
  }
  const altos = []
  const ys = [0]
  for (let r = 1; r <= nFil; r++) {
    const row = ws.getRow(r)
    altos[r] = row.hidden ? 0 : row.height || ALTO_FILA
    ys[r] = ys[r - 1] + altos[r]
  }
  const totalW = xs[nCol]
  const totalH = ys[nFil]

  const horizontal = ws.pageSetup?.orientation === 'landscape'
  const tam = ws.pageSetup?.paperSize === 1 ? [612, 792] : [595.28, 841.89]
  const [pw, ph] = horizontal ? [tam[1], tam[0]] : tam
  const margen = 28
  const dispW = pw - margen * 2
  const dispH = ph - margen * 2
  const escW = Math.min(1.3, dispW / totalW)
  const escH = dispH / totalH
  const unaHoja = escH >= escW * 0.7
  const esc = unaHoja ? Math.min(escW, escH) : escW

  const doc = new PDFDocument({ size: [pw, ph], margin: 0, autoFirstPage: false, info: { Title: 'Documento', Creator: 'Intranet Gestión y Servicios' } })
  const partes = []
  doc.on('data', (d) => partes.push(d))
  const fin = new Promise((res, rej) => { doc.on('end', res); doc.on('error', rej) })

  /* Páginas: lista de [fila inicial, fila final]. */
  const paginas = []
  if (unaHoja) paginas.push([1, nFil])
  else {
    let ini = 1
    let acum = 0
    for (let r = 1; r <= nFil; r++) {
      if (acum + altos[r] * esc > dispH && r > ini) { paginas.push([ini, r - 1]); ini = r; acum = 0 }
      acum += altos[r] * esc
    }
    paginas.push([ini, nFil])
  }

  const imagenes = ws.getImages().map((im) => ({ im, img: wb.getImage(Number(im.imageId)) })).filter((x) => x.img?.buffer)

  for (const [r1, r2] of paginas) {
    doc.addPage()
    const ancho = totalW * esc
    const ox = margen + Math.max(0, (dispW - ancho) / 2)
    const oy = margen
    const X = (c) => ox + xs[Math.min(c - 1, nCol)] * esc
    const Y = (r) => oy + (ys[Math.min(r - 1, nFil)] - ys[r1 - 1]) * esc

    for (let r = r1; r <= r2; r++) {
      if (!altos[r]) continue
      for (let c = 1; c <= nCol; c++) {
        if (!anchos[c] || cubiertas.has(`${r},${c}`)) continue
        const cell = ws.getCell(r, c)
        const m = combinadas.get(`${r},${c}`)
        const rf = m ? Math.min(m.r2, r2) : r
        const cf = m ? m.c2 : c
        const x = X(c)
        const y = Y(r)
        const w = X(cf + 1) - x
        const h = Y(rf + 1) - y
        if (w <= 0 || h <= 0) continue

        const relleno = cell.fill?.type === 'pattern' && cell.fill.pattern === 'solid' ? color(cell.fill.fgColor) : null
        if (relleno) doc.save().rect(x, y, w, h).fill(relleno).restore()

        const texto = limpio(textoDe(cell))
        if (texto.trim()) dibujarTexto(doc, cell, texto, { x, y, w, h, esc })

        const b = cell.border || {}
        const fin2 = m ? ws.getCell(m.r2, m.c2).border || {} : b
        const lados = [
          [b.top, x, y, x + w, y],
          [b.left, x, y, x, y + h],
          [fin2.bottom, x, y + h, x + w, y + h],
          [fin2.right, x + w, y, x + w, y + h],
        ]
        for (const [lado, x1, y1, x2, y2] of lados) {
          if (!lado?.style) continue
          doc.save().lineWidth(Math.max(0.3, (LINEA[lado.style] || 0.5) * Math.max(esc, 0.6))).strokeColor(color(lado.color) || '#000000')
          if (/dash|dot/i.test(lado.style)) doc.dash(2, { space: 2 })
          doc.moveTo(x1, y1).lineTo(x2, y2).stroke().restore()
        }
      }
    }

    /* Imágenes (logos y firmas) que caen en esta página. */
    for (const { im, img } of imagenes) {
      const tl = im.range?.tl
      if (!tl) continue
      const col = tl.nativeCol ?? Math.floor(tl.col)
      const fil = tl.nativeRow ?? Math.floor(tl.row)
      if (fil + 1 < r1 || fil + 1 > r2) continue
      const ex = (off) => (off || 0) / 12700
      const x = X(col + 1) + ex(tl.nativeColOff) * esc
      const y = Y(fil + 1) + ex(tl.nativeRowOff) * esc
      let w
      let h
      const br = im.range.br
      if (br && (br.nativeCol !== undefined || br.col !== undefined)) {
        const bc = br.nativeCol ?? Math.floor(br.col)
        const bf = br.nativeRow ?? Math.floor(br.row)
        w = X(bc + 1) + ex(br.nativeColOff) * esc - x
        h = Y(bf + 1) + ex(br.nativeRowOff) * esc - y
      } else if (im.range.ext) {
        w = im.range.ext.width * PT_POR_PX * esc
        h = im.range.ext.height * PT_POR_PX * esc
      }
      if (!(w > 0 && h > 0)) continue
      try { doc.image(img.buffer, x, y, { fit: [w, h], align: 'center', valign: 'center' }) } catch { /* imagen no soportada: se omite */ }
    }
  }

  doc.end()
  await fin
  return Buffer.concat(partes)
}

function dibujarTexto(doc, cell, texto, { x, y, w, h, esc }) {
  const f = cell.font || {}
  const al = cell.alignment || {}
  let tam = (f.size || 11) * esc
  const pad = 2 * Math.max(esc, 0.7)
  const aw = Math.max(1, w - pad * 2)
  const envolver = Boolean(al.wrapText)
  doc.save()
  doc.rect(x, y, w, h).clip()
  doc.fillColor(color(f.color) || '#000000')

  let nombre = fuente(f)
  const runs = cell.value && typeof cell.value === 'object' && cell.value.richText ? cell.value.richText : null
  /* Una sola fuente para medir; los tramos con otro estilo se dibujan con la suya. */
  doc.font(nombre).fontSize(tam)
  if (al.shrinkToFit && !envolver) while (tam > 3 && doc.fontSize(tam).widthOfString(texto) > aw) tam -= 0.25
  doc.fontSize(tam)

  const horiz = al.horizontal === 'center' || al.horizontal === 'centerContinuous' ? 'center' : al.horizontal === 'right' ? 'right' : al.horizontal === 'justify' ? 'justify' : 'left'
  const opciones = { width: aw, align: horiz, lineBreak: envolver, ellipsis: false }
  const alto = envolver ? doc.heightOfString(texto, opciones) : doc.currentLineHeight()
  const libre = h - pad * 2
  let ty = y + pad
  if (al.vertical === 'middle' || al.vertical === 'center') ty = y + Math.max(pad, (h - alto) / 2)
  else if (al.vertical === 'bottom' || !al.vertical) ty = y + Math.max(pad, h - pad - alto)
  if (alto > libre && al.vertical !== 'top') ty = y + pad

  if (runs && envolver === false && runs.length > 1) {
    /* Varios estilos en una línea: se dibujan en secuencia. */
    let cx = x + pad
    const total = runs.reduce((s, t) => s + doc.font(fuente(t.font || f)).fontSize((t.font?.size || f.size || 11) * esc).widthOfString(limpio(t.text)), 0)
    if (horiz === 'center') cx = x + Math.max(pad, (w - total) / 2)
    else if (horiz === 'right') cx = x + w - pad - total
    for (const t of runs) {
      const ff = t.font || f
      doc.font(fuente(ff)).fontSize((ff.size || f.size || 11) * esc).fillColor(color(ff.color) || color(f.color) || '#000000')
      const s = limpio(t.text)
      doc.text(s, cx, ty, { lineBreak: false })
      cx += doc.widthOfString(s)
    }
  } else {
    doc.text(texto, x + pad, ty, opciones)
  }
  doc.restore()
}
