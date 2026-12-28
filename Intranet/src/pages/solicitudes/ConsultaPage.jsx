import { useEffect, useState } from 'react'
import { ESTADOS } from '../../../shared/solicitudes.js'
import { ApiError, api } from './api.js'
import { AnexosEditor } from './anexos.jsx'
import { misSolicitudes } from './form.js'
import { Aprobaciones, Modal, PageHeader, StatusBadge } from './ui.jsx'
import { IconAlert, IconArrowRight, IconCheckCircle, IconList, IconPlus, IconSearch } from './icons.jsx'

const fechaLarga = (iso) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short' })

/* Tarjeta de una solicitud con su línea de tiempo de estados. */
/* Ventana para que quien envió la solicitud añada una nota y documentos después de registrarla. */
function ActualizarSolicitud({ s, onClose, onListo }) {
  const [correo, setCorreo] = useState(() => misSolicitudes().find((x) => x.numero === s.numero)?.correo || '')
  const [nota, setNota] = useState('')
  const [anexos, setAnexos] = useState([])
  const [enlaces, setEnlaces] = useState([])
  const [errores, setErrores] = useState({})
  const [error, setError] = useState('')
  const [enviando, setEnviando] = useState(false)

  async function enviar(e) {
    e.preventDefault()
    setError('')
    setErrores({})
    if (!correo.trim()) return setErrores({ correo: 'Escribe el correo con el que registraste la solicitud.' })
    setEnviando(true)
    try {
      onListo(await api.actualizar({ numero: s.numero, correo: correo.trim(), nota, anexos, enlaces }))
    } catch (err) {
      setError(err.message)
      if (err instanceof ApiError) setErrores(err.fields)
      setEnviando(false)
    }
  }

  return (
    <Modal title={`Actualizar ${s.numero}`} onClose={onClose} size="lg">
      <form className="sv-update" onSubmit={enviar} noValidate>
        <p className="sv-muted">Añade una nota o sube documentos a esta solicitud. Quedará registrado como «Actualizado el» con la fecha y se avisará a quien la gestiona.</p>
        <div className={`sv-field ${errores.correo ? 'has-error' : ''}`}>
          <label className="sv-label" htmlFor="sv-upd-correo">Correo con el que la registraste <i className="sv-required" aria-hidden="true">*</i></label>
          <input id="sv-upd-correo" className="sv-input" type="email" autoComplete="email" value={correo} onChange={(e) => setCorreo(e.target.value)} />
          {errores.correo && <small className="sv-error" role="alert"><IconAlert width={14} height={14} /> {errores.correo}</small>}
        </div>
        <div className={`sv-field ${errores.nota ? 'has-error' : ''}`}>
          <label className="sv-label" htmlFor="sv-upd-nota">Nota <small className="sv-opt">(opcional si anexas algo)</small></label>
          <textarea id="sv-upd-nota" className="sv-input sv-textarea" rows={4} maxLength={1500} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Cuéntanos qué cambió o qué estás agregando." />
          {errores.nota && <small className="sv-error" role="alert"><IconAlert width={14} height={14} /> {errores.nota}</small>}
        </div>
        <AnexosEditor anexos={anexos} enlaces={enlaces} onChange={({ anexos: a, enlaces: l }) => { setAnexos(a); setEnlaces(l) }} error={errores.anexos} errorEnlaces={errores.enlaces} />
        {error && <p className="sv-alert sv-alert--error" role="alert">{error}</p>}
        <div className="sv-update__pie">
          <button type="button" className="sv-btn sv-btn--ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="sv-btn" disabled={enviando}>{enviando ? <><span className="sv-spinner" aria-hidden="true" /> Guardando…</> : 'Guardar actualización'}</button>
        </div>
      </form>
    </Modal>
  )
}

export function SolicitudCard({ s: inicial, abierta = false }) {
  const [s, setS] = useState(inicial)
  const [open, setOpen] = useState(abierta)
  const [actualizando, setActualizando] = useState(false)
  const [aviso, setAviso] = useState('')
  return (
    <article className="sv-req">
      <button type="button" className="sv-req__head" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="sv-req__num">{s.numero}</span>
        <span className="sv-req__main">
          <b>{s.tipoNombre}</b>
          <small>{s.titulo}</small>
        </span>
        <span className="sv-req__date">{fechaLarga(s.creada)}</span>
        <StatusBadge estado={s.estado} />
        <IconArrowRight width={18} height={18} className={`sv-req__chev ${open ? 'is-open' : ''}`} />
      </button>
      {open && (
        <div className="sv-req__body">
          <Aprobaciones items={s.aprobaciones} />
          <ol className="sv-timeline">
            {s.historial.map((h, i) => (
              <li key={i} className={`sv-timeline__item sv-tone--${ESTADOS[h.estado]?.tono || 'gris'}`}>
                <span className="sv-timeline__dot" aria-hidden="true" />
                <div>
                  <b>{ESTADOS[h.estado]?.label || h.estado}</b> <small>{fechaLarga(h.fecha)}</small>
                  {h.comentario && <p>{h.comentario}</p>}
                </div>
              </li>
            ))}
          </ol>
          {s.correo && s.correo.estado === 'enviado' && s.correo.canal === 'hoja' && <p className="sv-muted">Solicitud registrada para el equipo de gestión.</p>}
          {s.correo && s.correo.canal !== 'hoja' && <p className="sv-muted">Correo {s.correo.estado === 'enviado' ? 'enviado' : s.correo.estado === 'simulado' ? 'registrado' : 'pendiente de reenvío'}.</p>}
          {s.modificada && <p className="sv-muted sv-req__upd"><IconCheckCircle width={16} height={16} /> Actualizado el: {fechaLarga(s.modificada)}</p>}
          {aviso && <p className="sv-alert sv-alert--ok" role="status">{aviso}</p>}
          <div className="sv-req__actions">
            <button type="button" className="sv-btn sv-btn--soft sv-btn--sm" onClick={() => setActualizando(true)}><IconPlus width={16} height={16} /> Actualizar o subir documentos</button>
          </div>
        </div>
      )}
      {actualizando && (
        <ActualizarSolicitud
          s={s}
          onClose={() => setActualizando(false)}
          onListo={(r) => { setS(r); setActualizando(false); setOpen(true); setAviso(r.aviso || 'Listo: tu actualización quedó registrada y se avisó a quien gestiona la solicitud.') }}
        />
      )}
    </article>
  )
}

export default function ConsultaPage() {
  const [locales] = useState(misSolicitudes)
  const [mias, setMias] = useState(() => (locales.length ? null : []))
  const [dato, setDato] = useState('')
  const [resultados, setResultados] = useState(null)
  const [error, setError] = useState('')
  const [buscando, setBuscando] = useState(false)

  useEffect(() => {
    if (!locales.length) return
    const porCorreo = locales.reduce((acc, s) => ({ ...acc, [s.correo]: [...(acc[s.correo] || []), s.numero] }), {})
    Promise.all(Object.entries(porCorreo).map(([c, nums]) => api.mias(c, nums).catch(() => [])))
      .then((listas) => setMias(listas.flat().sort((a, b) => b.creada.localeCompare(a.creada))))
  }, [locales])

  async function buscar(e) {
    e.preventDefault()
    setError('')
    setResultados(null)
    if (!dato.trim()) return setError('Escribe tu número de cédula o tu correo.')
    setBuscando(true)
    try {
      setResultados(await api.buscar(dato.trim()))
    } catch (err) {
      setError(err.message)
    } finally {
      setBuscando(false)
    }
  }

  return (
    <div className="sv">
      <PageHeader
        crumbs={[['Solicitudes', '#solicitudes'], ['Mis solicitudes']]}
        eyebrow="Seguimiento"
        title="Consultar solicitudes"
        lead="Revisa el estado y la trazabilidad de tus solicitudes."
        icon={IconList}
      />
      <div className="sv-wrap sv-page sv-consulta">
        <section className="sv-card" aria-labelledby="sv-buscar">
          <h2 id="sv-buscar" className="sv-card__title">Buscar mis solicitudes</h2>
          <form className="sv-lookup" onSubmit={buscar} noValidate>
            <div className="sv-field">
              <label className="sv-label" htmlFor="sv-dato">Número de cédula o correo</label>
              <input id="sv-dato" className="sv-input" value={dato} onChange={(e) => setDato(e.target.value)} placeholder="Ej. 1130456789 o nombre@gestionyservicios.com.co" autoComplete="off" aria-describedby="sv-dato-ayuda" />
            </div>
            <button type="submit" className="sv-btn" disabled={buscando}>{buscando ? <><span className="sv-spinner" aria-hidden="true" /> Buscando…</> : <><IconSearch width={18} height={18} /> Consultar</>}</button>
            <small id="sv-dato-ayuda" className="sv-muted sv-lookup__help">Usa cualquiera de los dos: el correo con el que registraste la solicitud o la cédula que escribiste en ella.</small>
          </form>
          {error && <p className="sv-alert sv-alert--error" role="alert">{error}</p>}
          {resultados && (
            <div className="sv-result">
              <p className="sv-muted" aria-live="polite">{resultados.length === 1 ? 'Encontramos 1 solicitud.' : `Encontramos ${resultados.length} solicitudes.`}</p>
              <div className="sv-reqs">{resultados.map((s) => <SolicitudCard key={s.id} s={s} abierta={resultados.length === 1} />)}</div>
            </div>
          )}
        </section>

        <section aria-labelledby="sv-mias">
          <h2 id="sv-mias" className="sv-h2 sv-h2--sm">Enviadas desde este navegador</h2>
          {mias === null && <div className="sv-req sv-skeleton" aria-busy="true" />}
          {mias?.length === 0 && (
            <div className="sv-empty">
              <IconList width={32} height={32} />
              <p>Aún no has enviado solicitudes desde este navegador.</p>
              <a className="sv-btn sv-btn--ghost" href="#solicitudes">Ir a Solicitudes</a>
            </div>
          )}
          <div className="sv-reqs">{mias?.map((s) => <SolicitudCard key={s.id} s={s} />)}</div>
        </section>
      </div>
    </div>
  )
}
