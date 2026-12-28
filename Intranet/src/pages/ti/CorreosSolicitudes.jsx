import { useEffect, useState } from 'react'
import { request } from '../cumpleanos/api.js'
import './correos-solicitudes.css'

/* A quién le llega el correo de cada tipo de solicitud. Cada tipo trae unos destinatarios por defecto
   (se pueden apagar, por ejemplo que ya no le llegue al director) y se pueden sumar otros correos.
   Solo para TI y administradores. */

const CORREO = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/

function Ruta({ ruta, modo, onGuardada }) {
  const [activos, setActivos] = useState(() => Object.fromEntries(ruta.defecto.map((d) => [d.correo, d.activo])))
  const [extras, setExtras] = useState(ruta.extras)
  const [nuevo, setNuevo] = useState('')
  const [errorNuevo, setErrorNuevo] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [ok, setOk] = useState(false)

  const igual = ruta.defecto.every((d) => activos[d.correo] === d.activo) && extras.length === ruta.extras.length && extras.every((c, i) => c === ruta.extras[i])
  const recibiran = [...ruta.defecto.filter((d) => activos[d.correo]).map((d) => d.correo), ...extras]

  function agregar(e) {
    e?.preventDefault()
    const c = nuevo.trim().toLowerCase()
    if (!c) return
    if (!CORREO.test(c)) return setErrorNuevo('Escribe un correo válido, por ejemplo nombre@gestionyservicios.com.co.')
    if (ruta.defecto.some((d) => d.correo === c) || extras.includes(c)) return setErrorNuevo('Ese correo ya recibe esta solicitud.')
    setExtras((x) => [...x, c])
    setNuevo('')
    setErrorNuevo('')
    setOk(false)
  }

  async function guardar() {
    setGuardando(true)
    setError('')
    setOk(false)
    try {
      const v = await request(`/admin/correos/${ruta.id}`, { method: 'PUT', body: { activos, extras } })
      onGuardada(v)
      setOk(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section className="cs-ruta">
      <header>
        <h3>{ruta.etiqueta}</h3>
        <p>{ruta.descripcion}</p>
      </header>

      <ul className="cs-lista">
        {ruta.defecto.map((d) => (
          <li key={d.correo}>
            <label className="cs-switch">
              <input type="checkbox" checked={Boolean(activos[d.correo])} onChange={(e) => { setActivos((a) => ({ ...a, [d.correo]: e.target.checked })); setOk(false) }} />
              <span className="cs-switch__pista" aria-hidden="true" />
              <span className="cs-correo">{d.correo}</span>
              <small>{activos[d.correo] ? 'le llega' : 'no le llega'}</small>
            </label>
          </li>
        ))}
        {extras.map((c) => (
          <li key={c} className="cs-extra">
            <span className="cs-correo">{c}</span>
            <small>añadido</small>
            <button type="button" className="cs-quitar" onClick={() => { setExtras((x) => x.filter((y) => y !== c)); setOk(false) }} aria-label={`Quitar ${c}`}>Quitar</button>
          </li>
        ))}
      </ul>

      <form className="cs-nuevo" onSubmit={agregar}>
        <input type="email" value={nuevo} onChange={(e) => { setNuevo(e.target.value); setErrorNuevo('') }} placeholder="Añadir otro correo que también lo reciba" aria-label={`Añadir correo a ${ruta.etiqueta}`} maxLength={120} />
        <button type="submit" className="ui-btn ui-btn--ghost">Añadir</button>
      </form>
      {errorNuevo && <p className="ui-error">{errorNuevo}</p>}

      <footer>
        <p className="cs-resumen">
          {recibiran.length ? <>Le llegará a: <b>{recibiran.join(', ')}</b></> : <b className="cs-aviso">Debe quedar al menos un correo.</b>}
          {modo === 'pruebas' && <small> · Ahora el servidor está en modo pruebas: todo va al buzón de pruebas, estos ajustes aplican cuando pase a producción.</small>}
        </p>
        <button type="button" className="ui-btn" onClick={guardar} disabled={guardando || igual || !recibiran.length}>{guardando ? 'Guardando…' : 'Guardar'}</button>
      </footer>
      {ok && <p className="ui-alert ui-alert--ok" role="status">Guardado: las próximas solicitudes de este tipo llegarán a esa lista.</p>}
      {error && <p className="ui-alert" role="alert">{error}</p>}
    </section>
  )
}

export default function CorreosSolicitudes() {
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { request('/admin/correos').then(setDatos).catch((e) => setError(e.message)) }, [])

  return (
    <div className="cs">
      <div className="cs-intro">
        <h2>Correos de las solicitudes</h2>
        <p>Decide a quién le llega cada tipo de solicitud. Apaga a quien ya no deba recibirla o añade a quien también debe enterarse. Los cambios valen desde la siguiente solicitud.</p>
      </div>
      {error && <p className="ui-alert" role="alert">{error}</p>}
      {!datos && !error && <p className="ti-loading">Cargando…</p>}
      {datos && datos.rutas.map((ruta) => (
        <Ruta key={ruta.id} ruta={ruta} modo={datos.modo} onGuardada={(v) => setDatos(v)} />
      ))}
      <p className="cs-nota">Los permisos (ausentismo) también avisan al jefe directo y a la gerencia con sus botones de aprobación: esos correos se manejan en Administración, en «Quién aprueba los permisos».</p>
    </div>
  )
}
