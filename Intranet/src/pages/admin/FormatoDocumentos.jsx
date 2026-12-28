import { useEffect, useState } from 'react'
import { request } from '../cumpleanos/api.js'
import './aprobadores.css'

/* En qué formato llegan por correo los documentos de las solicitudes (ausentismo, informe de ingreso, orden de servicio, comunicaciones). */
const OPCIONES = [
  ['ambos', 'Excel y PDF', 'Se adjuntan los dos archivos. Recomendado.'],
  ['excel', 'Solo Excel', 'El formato editable, como siempre.'],
  ['pdf', 'Solo PDF', 'Un documento listo para leer o imprimir.'],
]

export default function FormatoDocumentos() {
  const [valor, setValor] = useState(null)
  const [guardado, setGuardado] = useState(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [guardando, setGuardando] = useState(false)

  useEffect(() => { request('/admin/ajustes-solicitudes').then((d) => { setValor(d.formatoDocumentos); setGuardado(d.formatoDocumentos) }).catch((e) => setError(e.message)) }, [])

  async function guardar(e) {
    e.preventDefault()
    setGuardando(true)
    setError('')
    try {
      const d = await request('/admin/ajustes-solicitudes', { method: 'PUT', body: { formatoDocumentos: valor } })
      setGuardado(d.formatoDocumentos)
      setAviso('Listo: las próximas solicitudes llegarán en ese formato. En Gestión siempre se pueden descargar ambos.')
    } catch (err) {
      setError(err.message)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form className="ad-card ap-adm" onSubmit={guardar}>
      <div className="ad-card__head">
        <div>
          <h3>Formato de los documentos por correo</h3>
          <p className="ad-muted">Elige cómo llegan los formatos generados (permisos, informe de ingreso, orden de servicio y comunicaciones) a quien los recibe.</p>
        </div>
      </div>
      {!valor && !error && <p className="ad-muted" aria-busy="true">Cargando…</p>}
      {valor && (
        <fieldset className="fd-opciones" onChange={() => setAviso('')}>
          <legend className="ad-sr">Formato de los documentos</legend>
          {OPCIONES.map(([id, titulo, texto]) => (
            <label key={id} className={`fd-opcion ${valor === id ? 'is-on' : ''}`}>
              <input type="radio" name="formato-documentos" value={id} checked={valor === id} onChange={() => setValor(id)} />
              <span><b>{titulo}</b><small>{texto}</small></span>
            </label>
          ))}
        </fieldset>
      )}
      {aviso && <p className="ui-alert ui-alert--ok" role="status">{aviso}</p>}
      {error && <p className="ui-alert" role="alert">{error}</p>}
      {valor && <div className="ap-adm__pie"><button type="submit" className="ad-btn" disabled={guardando || valor === guardado}>{guardando ? 'Guardando…' : 'Guardar cambios'}</button></div>}
    </form>
  )
}
