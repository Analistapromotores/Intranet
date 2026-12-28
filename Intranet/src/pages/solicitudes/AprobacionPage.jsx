import { useEffect, useState } from 'react'
import { ApiError } from './api.js'
import { PageHeader, Section } from './ui.jsx'
import { IconAlert, IconCheckCircle, IconClock, IconDownload, IconUserCheck, IconXCircle } from './icons.jsx'
import './aprobacion.css'

/* Página a la que llevan los botones «Aprobar» y «Rechazar» del correo: #solicitudes-aprobar-<clave>-<aprobar|rechazar>.
   Muestra el detalle del permiso y pide confirmar la decisión (así un clic accidental o un antivirus que abre los
   enlaces no decide por nadie). */

const ETIQUETAS = { pendiente: 'Pendiente', aprobada: 'Aprobado', rechazada: 'Rechazado' }
const fechaLarga = (iso) => (iso ? new Date(iso).toLocaleString('es-CO', { dateStyle: 'long', timeStyle: 'short' }) : '')
const tamano = (n) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

async function pedir(clave, { method = 'GET', body } = {}) {
  let res
  try {
    res = await fetch(`/api/aprobaciones/${clave}`, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  } catch {
    throw new ApiError('No hay conexión con el servidor de la intranet. Inténtalo de nuevo.', 0)
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || !data) throw new ApiError(data?.error || 'El servicio no está disponible en este momento.', res.status, data?.fields, data)
  return data
}

export default function AprobacionPage({ hash }) {
  const [, clave, accionLink] = /^solicitudes-aprobar-([a-f0-9]{48})(?:-(aprobar|rechazar))?$/.exec(hash) || []
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [decision, setDecision] = useState(accionLink === 'rechazar' ? 'rechazada' : accionLink === 'aprobar' ? 'aprobada' : '')
  const [comentario, setComentario] = useState('')
  const [campo, setCampo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [aviso, setAviso] = useState('')

  useEffect(() => {
    if (!clave) return
    pedir(clave).then(setDatos).catch((e) => setError(e.message))
  }, [clave])

  async function confirmar() {
    setCampo('')
    setAviso('')
    if (!decision) { setAviso('Elige si apruebas o rechazas el permiso.'); return }
    if (decision === 'rechazada' && comentario.trim().length < 5) { setCampo('Cuéntanos brevemente el motivo del rechazo.'); return }
    setEnviando(true)
    try {
      setDatos(await pedir(clave, { method: 'POST', body: { decision, comentario } }))
      window.scrollTo({ top: 0, behavior: 'smooth' })
    } catch (e) {
      if (e.fields?.comentario) setCampo(e.fields.comentario)
      else setAviso(e.message)
      if (e.data?.numero) setDatos(e.data)
    } finally {
      setEnviando(false)
    }
  }

  const decidido = datos && datos.mi.estado !== 'pendiente'
  const cerrada = datos && !decidido && datos.resultado === 'rechazada'

  return (
    <div className="sv ap">
      <PageHeader crumbs={[['Solicitudes', '#solicitudes'], ['Aprobación de permiso']]} eyebrow="Talento humano" title="Aprobación de permiso" lead="Revisa el detalle de la solicitud y confirma tu decisión." icon={IconUserCheck} />
      <div className="sv-wrap sv-page ap-layout">
        {!clave && <p className="sv-callout sv-callout--error" role="alert"><IconAlert width={20} height={20} /> <span>Este enlace no es válido. Abre de nuevo el botón desde el correo.</span></p>}
        {clave && error && !datos && <p className="sv-callout sv-callout--error" role="alert"><IconAlert width={20} height={20} /> <span>{error}</span></p>}
        {clave && !datos && !error && <p className="sv-muted" role="status">Cargando la solicitud…</p>}

        {datos && (
          <>
            {decidido ? (
              <div className={`ap-final ap-final--${datos.mi.estado}`} role="status">
                {datos.mi.estado === 'aprobada' ? <IconCheckCircle width={40} height={40} /> : <IconXCircle width={40} height={40} />}
                <div>
                  <h2 tabIndex={-1} ref={(el) => el?.focus()}>Registraste tu decisión: {ETIQUETAS[datos.mi.estado].toLowerCase()}</h2>
                  <p>{fechaLarga(datos.mi.fecha)}{datos.mi.comentario ? ` · «${datos.mi.comentario}»` : ''}</p>
                  <p>{datos.resultado === 'aprobada' ? 'El permiso quedó aprobado por todos. Se avisó a quien lo solicitó y a Talento Humano.' : datos.resultado === 'rechazada' ? 'El permiso quedó rechazado. Se avisó a quien lo solicitó y a Talento Humano.' : 'Falta la decisión de la otra persona. Cuando decida, se avisará a quien lo solicitó.'}</p>
                </div>
              </div>
            ) : cerrada ? (
              <p className="sv-callout sv-callout--warn" role="status"><IconAlert width={20} height={20} /> <span>Esta solicitud ya fue rechazada, así que no necesita tu decisión.</span></p>
            ) : (
              <Section number="1" title="Tu decisión" description={`Apruebas como ${datos.mi.etiqueta.toLowerCase()}${datos.mi.area ? ` (${datos.mi.area})` : ''}. Tu respuesta queda registrada en el formato.`}>
                <div className="ap-botones" role="radiogroup" aria-label="Decisión">
                  <button type="button" role="radio" aria-checked={decision === 'aprobada'} className={`ap-op ap-op--ok ${decision === 'aprobada' ? 'is-on' : ''}`} onClick={() => setDecision('aprobada')}><IconCheckCircle width={22} height={22} /> Aprobar</button>
                  <button type="button" role="radio" aria-checked={decision === 'rechazada'} className={`ap-op ap-op--no ${decision === 'rechazada' ? 'is-on' : ''}`} onClick={() => setDecision('rechazada')}><IconXCircle width={22} height={22} /> Rechazar</button>
                </div>
                <div className={`sv-field ${campo ? 'has-error' : ''}`}>
                  <label className="sv-label" htmlFor="ap-comentario">Comentario {decision === 'rechazada' ? <i className="sv-required" aria-hidden="true">*</i> : <small className="sv-opt">(opcional)</small>}</label>
                  <textarea id="ap-comentario" className="sv-input sv-textarea" rows={3} maxLength={400} value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder={decision === 'rechazada' ? 'Motivo del rechazo' : 'Observación para Talento Humano'} />
                  {campo && <small className="sv-error" role="alert"><IconAlert width={14} height={14} /> {campo}</small>}
                </div>
                {aviso && <p className="sv-callout sv-callout--error" role="alert"><IconAlert width={20} height={20} /> <span>{aviso}</span></p>}
                <div className="ap-acciones">
                  <button type="button" className={`sv-btn ${decision === 'rechazada' ? 'ap-btn-no' : ''}`} disabled={enviando} onClick={confirmar}>
                    {enviando ? 'Enviando…' : decision === 'rechazada' ? 'Confirmar rechazo' : decision === 'aprobada' ? 'Confirmar aprobación' : 'Confirmar decisión'}
                  </button>
                </div>
              </Section>
            )}

            <Section number={decidido || cerrada ? '1' : '2'} title="Detalle del permiso" description={`Solicitud ${datos.numero} · registrada el ${fechaLarga(datos.creada)}${datos.modificada ? ` · Actualizado el: ${fechaLarga(datos.modificada)}` : ''}`}>
              <dl className="ap-detalle">
                {datos.detalle.map(({ k, v }) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              </dl>
              {datos.anexos.length > 0 && (
                <div className="ap-anexos">
                  <b>Soportes adjuntos</b>
                  <ul>{datos.anexos.map((a) => <li key={a.n}><a href={`/api/aprobaciones/${clave}/anexos/${a.n}`}><IconDownload width={16} height={16} /> {a.nombre} <small>({tamano(a.tamano)})</small></a></li>)}</ul>
                </div>
              )}
              {datos.enlaces.length > 0 && (
                <div className="ap-anexos">
                  <b>Enlaces</b>
                  <ul>{datos.enlaces.map((u) => <li key={u}>{/^https?:\/\//i.test(u) ? <a href={u} target="_blank" rel="noreferrer noopener">{u}</a> : u}</li>)}</ul>
                </div>
              )}
            </Section>

            <Section number={decidido || cerrada ? '2' : '3'} title="Estado de las aprobaciones">
              <ul className="ap-estado">
                {datos.aprobaciones.map((a) => (
                  <li key={a.rol} className={`ap-estado--${a.estado}`}>
                    {a.estado === 'aprobada' ? <IconCheckCircle width={22} height={22} /> : a.estado === 'rechazada' ? <IconXCircle width={22} height={22} /> : <IconClock width={22} height={22} />}
                    <div><b>{a.etiqueta}{a.area ? ` · ${a.area}` : ''}</b><span>{ETIQUETAS[a.estado]}{a.fecha ? ` · ${fechaLarga(a.fecha)}` : ''}</span>{a.comentario && <em>«{a.comentario}»</em>}</div>
                  </li>
                ))}
              </ul>
            </Section>
          </>
        )}
      </div>
    </div>
  )
}
