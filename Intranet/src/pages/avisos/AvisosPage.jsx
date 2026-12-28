import { useCallback, useEffect, useRef, useState } from 'react'
import Dialog from '../../components/Dialog.jsx'
import AvisoModal from '../../components/AvisoModal.jsx'
import { useSession } from '../../lib/useSession.js'
import { request } from '../cumpleanos/api.js'
import './avisos-panel.css'

/* Avisos emergentes: los publica y programa el perfil de Comunicaciones (también TI y administradores).
   Cada aviso se abre una sola vez por navegador; «Mostrar de nuevo» lo vuelve a abrir para todos. */

const ESTADOS = {
  activo: ['Activo', 'ui-badge--green'],
  programado: ['Programado', ''],
  vencido: ['Vencido', 'ui-badge--gray'],
  pausado: ['Pausado', 'ui-badge--gray'],
}
const MAX_VIDEO = 60 * 1024 * 1024
const fechaCorta = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '')
const mb = (n) => `${(n / 1048576).toFixed(n > 10485760 ? 0 : 1)} MB`

/* Foto → WebP de hasta 1600 px de ancho, para que cargue rápido. */
function prepararImagen(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const escala = Math.min(1, 1600 / img.naturalWidth)
      const c = document.createElement('canvas')
      c.width = Math.round(img.naturalWidth * escala)
      c.height = Math.round(img.naturalHeight * escala)
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
      URL.revokeObjectURL(url)
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo preparar la imagen.'))), 'image/webp', 0.88)
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen.')) }
    img.src = url
  })
}

/* Sube el archivo tal cual (con barra de avance): los videos pesan decenas de MB. */
function subirMedio(id, blob, onAvance) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest()
    x.open('PUT', `/api/admin/avisos/${id}/medio`)
    x.withCredentials = true
    x.setRequestHeader('Content-Type', blob.type)
    x.upload.onprogress = (e) => { if (e.lengthComputable) onAvance(e.loaded / e.total) }
    x.onerror = () => reject(new Error('Se cortó la conexión al subir el archivo.'))
    x.onload = () => {
      let d = null
      try { d = JSON.parse(x.responseText) } catch { /* respuesta vacía */ }
      if (x.status >= 200 && x.status < 300) resolve(d)
      else reject(new Error(d?.error || (x.status === 413 ? 'El archivo es demasiado grande.' : 'No se pudo subir el archivo.')))
    }
    x.send(blob)
  })
}

function Editor({ aviso, onClose, onSaved }) {
  const edicion = Boolean(aviso)
  const [f, setF] = useState(() => ({
    titulo: aviso?.titulo || '', subtitulo: aviso?.subtitulo || '', etiqueta: aviso?.etiqueta || 'Aviso',
    botonTexto: aviso?.boton?.texto || '', botonEnlace: aviso?.boton?.enlace || '',
    desde: aviso?.desde || '', hasta: aviso?.hasta || '', activo: aviso ? aviso.activo : true,
  }))
  const [archivo, setArchivo] = useState(null) // { blob, url, tipo, nombre }
  const [quitar, setQuitar] = useState(false)
  const [campos, setCampos] = useState({})
  const [error, setError] = useState('')
  const [avance, setAvance] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [previa, setPrevia] = useState(false)
  const inputRef = useRef(null)
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })); setCampos((c) => ({ ...c, [k]: undefined })) }

  useEffect(() => () => { if (archivo?.url) URL.revokeObjectURL(archivo.url) }, [archivo])

  async function elegir(file) {
    if (!file) return
    setError('')
    try {
      if (/^video\/(mp4|webm)$/.test(file.type)) {
        if (file.size > MAX_VIDEO) throw new Error(`El video pesa ${mb(file.size)} y el máximo es 60 MB. Comprímelo antes de subirlo.`)
        setArchivo({ blob: file, url: URL.createObjectURL(file), tipo: 'video', nombre: file.name })
      } else if (/^image\/(jpeg|png|webp)$/.test(file.type)) {
        const blob = await prepararImagen(file)
        setArchivo({ blob, url: URL.createObjectURL(blob), tipo: 'imagen', nombre: file.name })
      } else {
        throw new Error('Usa un video MP4 o WebM, o una imagen JPG, PNG o WebP.')
      }
      setQuitar(false)
    } catch (e) {
      setError(e.message)
    }
  }

  const medioActual = archivo ? { url: archivo.url, tipo: archivo.tipo } : !quitar && aviso?.medio ? { url: aviso.medio, tipo: aviso.tipo } : null
  const cuerpo = () => ({ titulo: f.titulo, subtitulo: f.subtitulo, etiqueta: f.etiqueta, boton: { texto: f.botonTexto, enlace: f.botonEnlace }, desde: f.desde, hasta: f.hasta, activo: f.activo })

  async function guardar(e) {
    e.preventDefault()
    setGuardando(true)
    setError('')
    try {
      let guardado = edicion ? await request(`/admin/avisos/${aviso.id}`, { method: 'PUT', body: cuerpo() }) : await request('/admin/avisos', { method: 'POST', body: cuerpo() })
      if (archivo) {
        setAvance(0)
        guardado = await subirMedio(guardado.id, archivo.blob, setAvance)
      } else if (quitar && aviso?.medio) {
        guardado = await request(`/admin/avisos/${guardado.id}/medio`, { method: 'DELETE' })
      }
      onSaved(guardado)
    } catch (err) {
      setError(err.message)
      setCampos(err.fields || {})
      setGuardando(false)
      setAvance(null)
    }
  }

  const vista = { titulo: f.titulo || 'Título del aviso', subtitulo: f.subtitulo, etiqueta: f.etiqueta, boton: f.botonTexto && f.botonEnlace ? { texto: f.botonTexto, enlace: f.botonEnlace } : null, medio: medioActual?.url, tipo: medioActual?.tipo || 'texto' }
  const campo = (k) => (campos[k] ? <small className="ui-error">{campos[k]}</small> : null)

  return (
    <Dialog title={edicion ? 'Editar aviso' : 'Nuevo aviso emergente'} subtitle="Se abre una sola vez por navegador, cuando la persona entra a la intranet." onClose={guardando ? () => {} : onClose} size="lg" label="av-edit">
      <form className="av-form" onSubmit={guardar} noValidate>
        <label className={`ui-field ${campos.titulo ? 'is-bad' : ''}`}>
          <span className="ui-label">Título <i>*</i></span>
          <input value={f.titulo} onChange={set('titulo')} maxLength={90} autoFocus placeholder="Ej. Gracias por un gran 2026" />
          {campo('titulo')}
        </label>
        <label className="ui-field">
          <span className="ui-label">Mensaje <small>(opcional)</small></span>
          <textarea value={f.subtitulo} onChange={set('subtitulo')} rows={3} maxLength={240} />
          <small className="ui-hint">{f.subtitulo.length}/240</small>
        </label>

        <div className="ui-field">
          <span className="ui-label">Video o foto <small>(opcional)</small></span>
          {medioActual ? (
            <div className="av-medio">
              {medioActual.tipo === 'video' ? <video src={medioActual.url} controls preload="metadata" playsInline /> : <img src={medioActual.url} alt="Vista previa del archivo" />}
              <div className="av-medio__info">
                <b>{archivo ? archivo.nombre : medioActual.tipo === 'video' ? 'Video del aviso' : 'Foto del aviso'}</b>
                <small>{archivo ? mb(archivo.blob.size) : aviso?.tamano ? mb(aviso.tamano) : ''}{archivo ? ' · se sube al guardar' : ''}</small>
                <span>
                  <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => inputRef.current.click()}>Cambiar</button>{' '}
                  <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => { setArchivo(null); setQuitar(true) }}>Quitar</button>
                </span>
              </div>
            </div>
          ) : (
            <button type="button" className="av-drop" onClick={() => inputRef.current.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); elegir(e.dataTransfer.files[0]) }}>
              <b>Subir video o foto</b>
              <small>Arrastra el archivo o haz clic · Video MP4/WebM hasta 60 MB (mejor menos de 25 MB) · Foto JPG, PNG o WebP</small>
            </button>
          )}
          <input ref={inputRef} type="file" accept="video/mp4,video/webm,image/jpeg,image/png,image/webp" hidden onChange={(e) => { elegir(e.target.files[0]); e.target.value = '' }} />
        </div>

        <div className="av-fila">
          <label className="ui-field"><span className="ui-label">Etiqueta</span><input value={f.etiqueta} onChange={set('etiqueta')} maxLength={30} placeholder="Aviso, Novedad, Gracias…" /></label>
          <label className={`ui-field ${campos.boton ? 'is-bad' : ''}`}><span className="ui-label">Texto del botón <small>(opcional)</small></span><input value={f.botonTexto} onChange={set('botonTexto')} maxLength={30} placeholder="Ver más" /></label>
          <label className={`ui-field ${campos.boton ? 'is-bad' : ''}`}><span className="ui-label">Enlace del botón</span><input value={f.botonEnlace} onChange={set('botonEnlace')} maxLength={300} placeholder="https://… o #gys-videos" /></label>
        </div>
        {campo('boton')}

        <div className="av-fila">
          <label className={`ui-field ${campos.desde ? 'is-bad' : ''}`}><span className="ui-label">Mostrar desde <small>(opcional)</small></span><input type="date" value={f.desde} onChange={set('desde')} />{campo('desde')}</label>
          <label className={`ui-field ${campos.hasta ? 'is-bad' : ''}`}><span className="ui-label">Hasta <small>(opcional)</small></span><input type="date" value={f.hasta} onChange={set('hasta')} />{campo('hasta')}</label>
          <label className="ui-switch av-switch">
            <input type="checkbox" checked={f.activo} onChange={set('activo')} /><i aria-hidden="true" />
            <span>{f.activo ? 'Activo' : 'Pausado'}<small>Pausado no se muestra a nadie.</small></span>
          </label>
        </div>

        {error && <p className="ui-alert" role="alert">{error}</p>}
        {avance !== null && (
          <div role="status" aria-live="polite" className="av-avance"><progress max="1" value={avance} /><span>Subiendo archivo… {Math.round(avance * 100)}%</span></div>
        )}

        <footer className="ui-dialog__foot">
          <button type="button" className="ui-btn ui-btn--ghost" onClick={() => setPrevia(true)} disabled={guardando || f.titulo.trim().length < 3}>Vista previa</button>
          <button type="button" className="ui-btn ui-btn--ghost" onClick={onClose} disabled={guardando}>Cancelar</button>
          <button type="submit" className="ui-btn" disabled={guardando}>{guardando ? 'Guardando…' : edicion ? 'Guardar cambios' : 'Crear aviso'}</button>
        </footer>
      </form>
      {previa && <AvisoModal aviso={vista} vistaPrevia onClose={() => setPrevia(false)} />}
    </Dialog>
  )
}

function Tarjeta({ a, onEditar, onPrevia, onAlternar, onReiniciar, onEliminar }) {
  const [etiqueta, clase] = ESTADOS[a.estado] || ESTADOS.pausado
  return (
    <li className={`av-card is-${a.estado}`}>
      <div className="av-card__medio">
        {a.tipo === 'video' ? <video src={a.medio} preload="metadata" muted playsInline /> : a.tipo === 'imagen' ? <img src={a.medio} alt="" loading="lazy" /> : <span>Solo texto</span>}
        {a.tipo === 'video' && <i className="av-card__tipo">Video</i>}
      </div>
      <div className="av-card__cuerpo">
        <p><span className={`ui-badge ${clase}`}>{etiqueta}</span> <span className="av-card__fechas">{a.desde || a.hasta ? `${a.desde ? `Desde ${fechaCorta(a.desde)}` : ''}${a.desde && a.hasta ? ' · ' : ''}${a.hasta ? `hasta ${fechaCorta(a.hasta)}` : ''}` : 'Sin fechas: siempre que esté activo'}</span></p>
        <h3>{a.titulo}</h3>
        {a.subtitulo && <p className="av-card__sub">{a.subtitulo}</p>}
        <div className="av-card__acciones">
          <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => onPrevia(a)}>Vista previa</button>
          <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => onEditar(a)}>Editar</button>
          <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => onAlternar(a)}>{a.activo ? 'Pausar' : 'Activar'}</button>
          <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm" onClick={() => onReiniciar(a)} title="Quien ya lo vio lo volverá a ver">Mostrar de nuevo</button>
          <button type="button" className="ui-btn ui-btn--ghost ui-btn--sm av-peligro" onClick={() => onEliminar(a)}>Eliminar</button>
        </div>
      </div>
    </li>
  )
}

export default function AvisosPage() {
  const user = useSession()
  const [lista, setLista] = useState(null)
  const [error, setError] = useState('')
  const [editor, setEditor] = useState(null) // { aviso? }
  const [previa, setPrevia] = useState(null)
  const [eliminar, setEliminar] = useState(null)
  const [aviso, setAviso] = useState('')
  const permitido = user && ['gestor', 'ti', 'admin'].includes(user.role)

  useEffect(() => { window.scrollTo({ top: 0, behavior: 'auto' }) }, [])
  const cargar = useCallback(() => request('/admin/avisos').then((d) => { setLista(d); setError('') }).catch((e) => setError(e.message)), [])
  useEffect(() => { if (permitido) cargar() }, [permitido, cargar])
  useEffect(() => {
    if (!aviso) return undefined
    const t = setTimeout(() => setAviso(''), 3500)
    return () => clearTimeout(t)
  }, [aviso])

  if (user === undefined) return <div className="avp"><p className="avp-muted">Comprobando sesión…</p></div>
  if (!permitido) {
    return (
      <div className="avp">
        <div className="avp-gate">
          <h1>Avisos emergentes</h1>
          <p>{user ? 'Tu perfil no publica avisos.' : 'Inicia sesión con tu usuario de Comunicaciones desde el botón «Iniciar sesión» del menú.'}</p>
          <a className="ui-btn" href="#inicio">Volver al inicio</a>
        </div>
      </div>
    )
  }

  const reemplazar = (nuevo) => setLista((l) => l.map((x) => (x.id === nuevo.id ? nuevo : x)))
  const accion = async (fn, ok) => { try { await fn(); setAviso(ok) } catch (e) { setError(e.message) } }

  return (
    <div className="avp">
      <header className="avp-hero">
        <div className="avp-wrap">
          <p className="avp-kicker">Comunicaciones</p>
          <h1>Avisos <span>emergentes</span></h1>
          <p className="avp-lead">Un video, una foto o un mensaje que se abre una sola vez cuando alguien entra a la intranet. Tú decides qué se muestra y entre qué fechas.</p>
        </div>
      </header>
      <main className="avp-wrap avp-main">
        <nav className="avp-atajos" aria-label="Más herramientas de Comunicaciones">
          <a href="#noticias-nueva">Publicar noticia</a>
          <a href="#cumpleanos-gestor">Cumpleaños</a>
          <a href="#solicitudes-gestion">Solicitudes</a>
        </nav>
        <div className="avp-bar">
          <p className="avp-muted">{lista ? `${lista.filter((a) => a.estado === 'activo').length} activos de ${lista.length}` : ''}</p>
          <button type="button" className="ui-btn" onClick={() => setEditor({})}>+ Nuevo aviso</button>
        </div>
        {error && <p className="ui-alert" role="alert">{error}</p>}
        {aviso && <p className="ui-alert ui-alert--ok" role="status">{aviso}</p>}
        {lista === null && !error && <p className="avp-muted">Cargando…</p>}
        {lista?.length === 0 && (
          <div className="avp-vacio"><p>Todavía no hay avisos. Crea el primero con un video o una foto.</p><button type="button" className="ui-btn" onClick={() => setEditor({})}>+ Nuevo aviso</button></div>
        )}
        <ul className="av-lista">
          {lista?.map((a) => (
            <Tarjeta
              key={a.id}
              a={a}
              onEditar={(x) => setEditor({ aviso: x })}
              onPrevia={setPrevia}
              onAlternar={(x) => accion(async () => reemplazar(await request(`/admin/avisos/${x.id}`, { method: 'PUT', body: { titulo: x.titulo, subtitulo: x.subtitulo, etiqueta: x.etiqueta, boton: x.boton || {}, desde: x.desde, hasta: x.hasta, activo: !x.activo } })), x.activo ? 'Aviso pausado.' : 'Aviso activado.')}
              onReiniciar={(x) => accion(async () => reemplazar(await request(`/admin/avisos/${x.id}/reiniciar`, { method: 'POST' })), 'Listo: lo volverán a ver todos, una vez más.')}
              onEliminar={setEliminar}
            />
          ))}
        </ul>
      </main>

      {editor && <Editor aviso={editor.aviso} onClose={() => setEditor(null)} onSaved={(g) => { setEditor(null); setAviso(editor.aviso ? 'Cambios guardados.' : 'Aviso creado.'); cargar(g) }} />}
      {previa && <AvisoModal aviso={previa} vistaPrevia onClose={() => setPrevia(null)} />}
      {eliminar && (
        <Dialog title="Eliminar aviso" onClose={() => setEliminar(null)} size="sm" label="av-del">
          <p>¿Eliminar «{eliminar.titulo}»? También se borra su archivo. No se puede deshacer.</p>
          <footer className="ui-dialog__foot">
            <button type="button" className="ui-btn ui-btn--ghost" onClick={() => setEliminar(null)}>Cancelar</button>
            <button type="button" className="ui-btn ui-btn--red" onClick={() => accion(async () => { await request(`/admin/avisos/${eliminar.id}`, { method: 'DELETE' }); setLista((l) => l.filter((x) => x.id !== eliminar.id)); setEliminar(null) }, 'Aviso eliminado.')}>Eliminar</button>
          </footer>
        </Dialog>
      )}
    </div>
  )
}
