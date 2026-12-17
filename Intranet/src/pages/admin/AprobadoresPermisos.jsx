import { useEffect, useState } from 'react'
import { request } from '../cumpleanos/api.js'
import './aprobadores.css'

/* Quién aprueba los permisos (ausentismo): el jefe directo de cada área y la gerencia.
   Los correos solo los ve el administrador; el formulario muestra únicamente el nombre del área. */

const svg = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, width: 18, height: 18, viewBox: '0 0 24 24' }
const IcoMas = <svg {...svg}><path d="M12 5v14M5 12h14" /></svg>
const IcoBasura = <svg {...svg}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" /></svg>

export default function AprobadoresPermisos() {
  const [datos, setDatos] = useState(null)
  const [errores, setErrores] = useState({})
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [sucio, setSucio] = useState(false)

  useEffect(() => { request('/admin/aprobadores').then(setDatos).catch((e) => setError(e.message)) }, [])

  const cambiar = (fn) => { setDatos((d) => fn(d)); setSucio(true); setAviso('') }
  const setJefe = (i, k, v) => cambiar((d) => ({ ...d, jefes: d.jefes.map((j, n) => (n === i ? { ...j, [k]: v } : j)) }))
  const quitar = (i) => cambiar((d) => ({ ...d, jefes: d.jefes.filter((_, n) => n !== i) }))
  const agregar = () => cambiar((d) => ({ ...d, jefes: [...d.jefes, { id: '', nombre: '', correo: '' }] }))

  async function guardar(e) {
    e.preventDefault()
    setGuardando(true)
    setError('')
    setErrores({})
    try {
      setDatos(await request('/admin/aprobadores', { method: 'PUT', body: { jefes: datos.jefes, gerencia: datos.gerencia } }))
      setSucio(false)
      setAviso('Listo: los próximos permisos usarán estos correos. Los que ya se enviaron conservan a quien los recibió.')
    } catch (err) {
      setError(err.message)
      setErrores(err.fields || {})
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form className="ad-card ap-adm" onSubmit={guardar}>
      <div className="ad-card__head">
        <div>
          <h3>Aprobación de permisos</h3>
          <p className="ad-muted">Cada permiso lo aprueban el jefe directo del área que elija quien lo solicita <b>y</b> la gerencia. Aquí defines sus correos. Quien solicita también puede elegir «Otro» y escribir un correo corporativo.</p>
        </div>
      </div>

      {!datos && !error && <p className="ad-muted" aria-busy="true">Cargando…</p>}
      {datos && (
        <>
          <div className="ap-adm__lista" role="group" aria-label="Áreas y jefes directos">
            <div className="ap-adm__cab" aria-hidden="true"><span>Área (lo que ve quien solicita)</span><span>Correo del jefe directo</span><span /></div>
            {datos.jefes.map((j, i) => (
              <div className="ap-adm__fila" key={j.id || `nuevo-${i}`}>
                <label className={`ui-field ${errores[`jefes.${i}.nombre`] ? 'is-bad' : ''}`}>
                  <span className="ad-sr">Nombre del área {i + 1}</span>
                  <input value={j.nombre} maxLength={60} onChange={(e) => setJefe(i, 'nombre', e.target.value)} placeholder="Ej. Contabilidad" />
                  {errores[`jefes.${i}.nombre`] && <p className="ui-error">{errores[`jefes.${i}.nombre`]}</p>}
                </label>
                <label className={`ui-field ${errores[`jefes.${i}.correo`] ? 'is-bad' : ''}`}>
                  <span className="ad-sr">Correo del jefe del área {i + 1}</span>
                  <input type="email" value={j.correo} maxLength={120} autoCapitalize="none" onChange={(e) => setJefe(i, 'correo', e.target.value)} placeholder="jefe@gestionyservicios.com.co" />
                  {errores[`jefes.${i}.correo`] && <p className="ui-error">{errores[`jefes.${i}.correo`]}</p>}
                </label>
                <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm ad-btn--danger" onClick={() => quitar(i)} aria-label={`Quitar ${j.nombre || 'esta área'}`} title="Quitar">{IcoBasura}</button>
              </div>
            ))}
            {errores.jefes && <p className="ui-error">{errores.jefes}</p>}
            <button type="button" className="ad-btn ad-btn--ghost ad-btn--sm ap-adm__mas" onClick={agregar}>{IcoMas} Agregar área</button>
          </div>

          <label className={`ui-field ap-adm__gerencia ${errores.gerencia ? 'is-bad' : ''}`}>
            <span className="ui-label">Correo de la gerencia <small>(aprueba todos los permisos)</small></span>
            <input type="email" value={datos.gerencia} maxLength={120} autoCapitalize="none" onChange={(e) => cambiar((d) => ({ ...d, gerencia: e.target.value }))} />
            {errores.gerencia && <p className="ui-error">{errores.gerencia}</p>}
          </label>
          <p className="ad-muted">Si el jefe de un área y la gerencia tienen el mismo correo, esa persona recibe un solo mensaje y una sola aprobación cuenta por ambos.</p>

          {aviso && <p className="ui-alert ui-alert--ok" role="status">{aviso}</p>}
          {error && <p className="ui-alert" role="alert">{error}</p>}
          <div className="ap-adm__pie">
            <button type="submit" className="ad-btn" disabled={guardando || !sucio}>{guardando ? 'Guardando…' : 'Guardar cambios'}</button>
          </div>
        </>
      )}
      {!datos && error && <p className="ui-alert" role="alert">{error}</p>}
    </form>
  )
}
