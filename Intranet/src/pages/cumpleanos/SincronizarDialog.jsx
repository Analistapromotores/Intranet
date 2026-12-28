import { useCallback, useEffect, useMemo, useState } from 'react'
import Modal from './Modal.jsx'
import { MESES } from './dates.js'
import { api, fotoDeDrive, prepararFotoDeDrive } from './api.js'
import { IconSearch } from '../../components/Icons.jsx'
import './sincronizar.css'

/* Trae los cumpleaños de la hoja de Google y las fotos de la carpeta de Drive. Nada se guarda hasta pulsar «Aplicar»:
   primero se revisa lo que la plataforma entendió (fechas, nombres y qué foto es de quién) y se corrige lo que haga falta. */

const ESTADOS = {
  crear: ['Nueva', 'is-new'],
  actualizar: ['Cambia', 'is-change'],
  igual: ['Sin cambios', 'is-same'],
  revisar: ['Fecha por corregir', 'is-bad'],
}
const CONFIANZA = {
  segura: ['Foto segura', 'is-ok'],
  probable: ['Foto probable: revísala', 'is-maybe'],
  dudosa: ['Varias opciones: elige', 'is-bad'],
}
const LOTE = 8

const fechaValida = (r) => Number.isInteger(r.day) && Number.isInteger(r.month) && r.month >= 1 && r.month <= 12 && r.day >= 1 && r.day <= new Date(2024, r.month, 0).getDate()
const normal = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function aEditable(f) {
  return {
    ...f,
    incluir: f.accion === 'crear' || f.accion === 'actualizar',
    fotoId: f.confianza === 'segura' || f.confianza === 'probable' ? f.foto?.id || '' : '',
    nombreEditado: f.nombre,
  }
}

export default function SincronizarDialog({ onClose, onDone }) {
  const [estado, setEstado] = useState('cargando') // cargando | error | revision | aplicando | listo
  const [error, setError] = useState('')
  const [datos, setDatos] = useState(null)
  const [filas, setFilas] = useState([])
  const [q, setQ] = useState('')
  const [vista, setVista] = useState('todas')
  const [avance, setAvance] = useState({ hechas: 0, total: 0 })
  const [resultado, setResultado] = useState(null)
  const [grande, setGrande] = useState(null)

  const cargar = useCallback((refrescar = false) => {
    setEstado('cargando')
    api.hojaCumpleanos(refrescar)
      .then((d) => {
        setDatos(d)
        setFilas(d.filas.map(aEditable))
        setEstado('revision')
      })
      .catch((e) => { setError(e.message); setEstado('error') })
  }, [])
  useEffect(() => {
    let vivo = true
    api.hojaCumpleanos(false)
      .then((d) => { if (vivo) { setDatos(d); setFilas(d.filas.map(aEditable)); setEstado('revision') } })
      .catch((e) => { if (vivo) { setError(e.message); setEstado('error') } })
    return () => { vivo = false }
  }, [])

  const cambiar = (clave, parche) => setFilas((fs) => fs.map((f) => (f.clave === clave ? { ...f, ...parche } : f)))

  const fotos = useMemo(() => datos?.fotos || [], [datos])
  const fotoPorId = useMemo(() => new Map(fotos.map((f) => [f.id, f])), [fotos])

  const porRevisar = (f) => f.accion === 'revisar' || f.avisos.length > 0 || f.confianza === 'probable' || f.confianza === 'dudosa'
  const conteo = {
    total: filas.length,
    nuevas: filas.filter((f) => f.accion === 'crear').length,
    registradas: filas.filter((f) => f.existente).length,
    revisar: filas.filter(porRevisar).length,
    elegidas: filas.filter((f) => f.incluir && fechaValida(f)).length,
  }
  const fotosEnUso = new Set(filas.filter((f) => f.fotoId).map((f) => f.fotoId))
  const sinUsar = fotos.filter((f) => !fotosEnUso.has(f.id))

  const visibles = filas.filter((f) => {
    const busca = normal(q).trim()
    return (!busca || normal(`${f.nombre} ${f.existente?.name || ''} ${f.area}`).includes(busca))
      && (vista === 'todas' || (vista === 'revisar' ? porRevisar(f) : vista === 'nuevas' ? f.accion === 'crear' : f.existente))
  }).sort((a, b) => (a.month ?? 13) - (b.month ?? 13) || (a.day ?? 32) - (b.day ?? 32))

  async function aplicar() {
    const elegidas = filas.filter((f) => f.incluir && fechaValida(f))
    setAvance({ hechas: 0, total: elegidas.length })
    setEstado('aplicando')
    const total = { creadas: 0, actualizadas: 0, errores: [] }
    for (let i = 0; i < elegidas.length; i += LOTE) {
      const lote = elegidas.slice(i, i + LOTE)
      try {
        const fallosDeFoto = []
        const cuerpo = await Promise.all(lote.map(async (f) => {
          let photo
          if (f.fotoId) {
            try { photo = await prepararFotoDeDrive(f.fotoId) } catch (e) { fallosDeFoto.push({ clave: f.clave, error: `Se guardó sin foto: ${e.message}` }) }
          }
          return {
            clave: f.clave,
            id: f.existente?.id,
            name: f.existente ? f.existente.name : f.nombreEditado,
            area: f.area,
            month: f.month,
            day: f.day,
            publicar: f.publicar,
            ...(photo ? { photo, fotoDrive: f.fotoId } : {}),
          }
        }))
        const r = await api.aplicarCumpleanos(cuerpo)
        total.creadas += r.creadas
        total.actualizadas += r.actualizadas
        total.errores.push(...r.errores, ...fallosDeFoto)
      } catch (e) {
        lote.forEach((f) => total.errores.push({ clave: f.clave, error: e.message }))
      }
      setAvance({ hechas: Math.min(i + LOTE, elegidas.length), total: elegidas.length })
    }
    setResultado(total)
    setEstado('listo')
    onDone()
  }

  const nombreDe = (clave) => filas.find((f) => f.clave === clave)?.nombreEditado || clave

  return (
    <Modal title="Traer cumpleaños del Sheet y fotos de Drive" onClose={estado === 'aplicando' ? () => {} : onClose} size="xl">
      {estado === 'cargando' && <p className="cb-sync__estado" role="status">Leyendo la hoja y la carpeta de fotos… tarda unos segundos.</p>}

      {estado === 'error' && (
        <div className="cb-form">
          <p className="cb-alert cb-alert--error" role="alert">{error}</p>
          <footer className="cb-modal__foot">
            <button type="button" className="cb-btn cb-btn--ghost" onClick={onClose}>Cerrar</button>
            <button type="button" className="cb-btn" onClick={() => cargar(true)}>Reintentar</button>
          </footer>
        </div>
      )}

      {estado === 'revision' && datos && (
        <div className="cb-sync">
          <p className="cb-help cb-help--block">
            La plataforma leyó la hoja y propuso a quién corresponde cada foto. <b>Todavía no se guardó nada.</b> Revisa lo marcado, corrige lo que haga falta y pulsa «Aplicar».
            Lo dudoso entra <b>oculto</b>; lo publicas después desde la lista principal.
          </p>

          <ul className="cb-sync__stats">
            <li><b>{conteo.total}</b><span>en la hoja</span></li>
            <li><b>{conteo.nuevas}</b><span>nuevas</span></li>
            <li><b>{conteo.registradas}</b><span>ya registradas</span></li>
            <li className={conteo.revisar ? 'is-warn' : ''}><b>{conteo.revisar}</b><span>por revisar</span></li>
            <li><b>{sinUsar.length}</b><span>fotos sin usar</span></li>
          </ul>

          <div className="cb-toolbar cb-sync__tools">
            <label className="cb-search">
              <IconSearch width={18} height={18} aria-hidden="true" />
              <span className="cb-sr">Buscar en la lista</span>
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o área" />
            </label>
            <div className="cb-segment" role="group" aria-label="Filtrar la lista">
              {[['todas', 'Todas'], ['revisar', `Por revisar (${conteo.revisar})`], ['nuevas', 'Nuevas'], ['registradas', 'Ya registradas']].map(([id, label]) => (
                <button key={id} type="button" className={vista === id ? 'is-on' : ''} aria-pressed={vista === id} onClick={() => setVista(id)}>{label}</button>
              ))}
            </div>
            <button type="button" className="cb-btn cb-btn--ghost" onClick={() => cargar(true)}>Volver a leer</button>
          </div>

          <ul className="cb-sync__lista">
            {visibles.map((f) => {
              const [etiqueta, clase] = ESTADOS[f.accion]
              const conf = f.fotoId && f.foto?.id === f.fotoId ? CONFIANZA[f.confianza] : null
              const invalida = !fechaValida(f)
              const otras = fotos.filter((p) => p.id !== f.foto?.id && !f.candidatas.some((c) => c.id === p.id))
              return (
                <li key={f.clave} className={`cb-sync__fila ${f.incluir ? '' : 'is-off'}`}>
                  <label className="cb-sync__check">
                    <input type="checkbox" checked={f.incluir && !invalida} disabled={invalida || f.accion === 'igual' && !f.fotoId} onChange={(e) => cambiar(f.clave, { incluir: e.target.checked })} />
                    <span className="cb-sr">Incluir a {f.nombreEditado}</span>
                  </label>

                  <div className="cb-sync__foto">
                    {f.fotoId ? (
                      <button type="button" className="cb-sync__thumb" onClick={() => setGrande(f.fotoId)} aria-label={`Ver la foto de ${f.nombreEditado} en grande`}>
                        <img src={fotoDeDrive(f.fotoId, 160)} alt="" width="64" height="64" loading="lazy" />
                      </button>
                    ) : <span className="cb-sync__thumb cb-sync__thumb--vacia" aria-hidden="true">{f.existente?.tieneFoto ? 'Tiene' : 'Sin'}<br />foto</span>}
                    <select value={f.fotoId} onChange={(e) => cambiar(f.clave, { fotoId: e.target.value })} aria-label={`Foto de ${f.nombreEditado}`}>
                      <option value="">{f.existente?.tieneFoto ? 'Mantener la foto actual' : 'Sin foto'}</option>
                      {f.foto && <option value={f.foto.id}>{f.foto.nombre} (propuesta)</option>}
                      {f.candidatas.filter((c) => c.id !== f.foto?.id).length > 0 && (
                        <optgroup label="Otras que se parecen">
                          {f.candidatas.filter((c) => c.id !== f.foto?.id).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                        </optgroup>
                      )}
                      <optgroup label="Todas las fotos">
                        {otras.map((p) => <option key={p.id} value={p.id}>{p.nombre}{fotosEnUso.has(p.id) ? ' · ya asignada' : ''}</option>)}
                      </optgroup>
                    </select>
                    {conf ? <small className={`cb-sync__tag ${conf[1]}`}>{conf[0]}</small> : f.confianza === 'dudosa' && !f.fotoId ? <small className="cb-sync__tag is-bad">{CONFIANZA.dudosa[0]}</small> : null}
                    {(f.confianza === 'dudosa' || f.confianza === 'probable') && f.candidatas.some((c) => c.id !== f.fotoId) && (
                      <div className="cb-sync__cands" role="group" aria-label={`Fotos que podrían ser de ${f.nombreEditado}`}>
                        <small>¿Es una de estas?</small>
                        {f.candidatas.filter((c) => c.id !== f.fotoId).map((c) => (
                          <button key={c.id} type="button" className="cb-sync__cand" title={`Usar ${c.nombre}`} onClick={() => cambiar(f.clave, { fotoId: c.id })}>
                            <img src={fotoDeDrive(c.id, 96)} alt={c.nombre} width="36" height="36" loading="lazy" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="cb-sync__datos">
                    {f.existente ? (
                      <b title="Ya registrada en la plataforma">{f.existente.name}</b>
                    ) : (
                      <input className="cb-sync__nombre" value={f.nombreEditado} onChange={(e) => cambiar(f.clave, { nombreEditado: e.target.value })} aria-label="Nombre" />
                    )}
                    <small>
                      En la hoja: «{f.fechaTexto || '—'}» · {f.pestana.toLowerCase()}, fila {f.fila}
                      {f.existente && f.nombre !== f.existente.name ? ` · escrita «${f.nombre}»` : ''}
                    </small>
                    {f.avisos.map((a) => <small key={a} className="cb-sync__aviso">⚠ {a}</small>)}
                  </div>

                  <div className="cb-sync__fecha">
                    <input type="number" min="1" max="31" value={f.day ?? ''} onChange={(e) => cambiar(f.clave, { day: e.target.value ? Number(e.target.value) : null })} aria-label="Día" aria-invalid={invalida} />
                    <select value={f.month ?? ''} onChange={(e) => cambiar(f.clave, { month: e.target.value ? Number(e.target.value) : null })} aria-label="Mes" aria-invalid={invalida}>
                      <option value="">Mes</option>
                      {MESES.map((m, i) => <option key={m} value={i + 1}>{m[0].toUpperCase() + m.slice(1)}</option>)}
                    </select>
                    {f.existente && f.cambios.includes('fecha') && <small className="cb-sync__aviso">Antes: {f.existente.day} de {MESES[f.existente.month - 1]}</small>}
                  </div>

                  <input className="cb-sync__area" value={f.area} onChange={(e) => cambiar(f.clave, { area: e.target.value })} placeholder="Área" aria-label="Área o proyecto" list="cb-areas-sync" />

                  <div className="cb-sync__fin">
                    <span className={`cb-sync__estado-fila ${clase}`}>{etiqueta}{f.accion === 'actualizar' && f.cambios.length ? `: ${f.cambios.join(', ')}` : ''}</span>
                    <label className="cb-switch cb-switch--compact">
                      <input type="checkbox" checked={f.publicar} onChange={(e) => cambiar(f.clave, { publicar: e.target.checked })} />
                      <span className="cb-switch__track" aria-hidden="true" />
                      <span>{f.publicar ? 'Publicar' : 'Oculto'}</span>
                    </label>
                  </div>
                </li>
              )
            })}
            {!visibles.length && <li className="cb-sync__vacia">Ninguna fila coincide con el filtro.</li>}
          </ul>
          <datalist id="cb-areas-sync">
            {['G&S', 'Promotores', 'Corpoquindío', 'Mediadores', 'Pasaportes', 'ValleInn', 'Infraestructura'].map((a) => <option key={a} value={a} />)}
          </datalist>

          {sinUsar.length > 0 && (
            <details className="cb-sync__sobran">
              <summary>{sinUsar.length} fotos sin asignar a nadie</summary>
              <p className="cb-help">No hay una fila clara para ellas (o no están en la hoja). Si alguna es de una persona de la lista, elígela en el selector de foto de esa fila.</p>
              <ul>
                {sinUsar.map((p) => (
                  <li key={p.id}>
                    <button type="button" className="cb-sync__thumb" onClick={() => setGrande(p.id)} aria-label={`Ver ${p.nombre}`}><img src={fotoDeDrive(p.id, 120)} alt="" width="48" height="48" loading="lazy" /></button>
                    <span>{p.nombre}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          <footer className="cb-modal__foot cb-sync__pie">
            <span className="cb-help">{conteo.elegidas} personas para aplicar · {fotoPorId.size} fotos en la carpeta</span>
            <button type="button" className="cb-btn cb-btn--ghost" onClick={onClose}>Cancelar</button>
            <button type="button" className="cb-btn" onClick={aplicar} disabled={!conteo.elegidas}>Aplicar {conteo.elegidas} cambios</button>
          </footer>
        </div>
      )}

      {estado === 'aplicando' && (
        <div className="cb-sync__estado" role="status" aria-live="polite">
          <p>Guardando {avance.hechas} de {avance.total}… no cierres esta ventana.</p>
          <progress max={avance.total} value={avance.hechas} />
        </div>
      )}

      {estado === 'listo' && resultado && (
        <div className="cb-form">
          <p className="cb-alert cb-alert--ok" role="status">
            <b>{resultado.creadas} personas nuevas y {resultado.actualizadas} actualizadas.</b> Las que quedaron ocultas las revisas y publicas desde la lista principal.
          </p>
          {resultado.errores.length > 0 && (
            <div className="cb-alert cb-alert--error" role="alert">
              <b>No se pudo guardar del todo:</b>
              <ul>{resultado.errores.map((e, i) => <li key={i}>{nombreDe(e.clave)}: {e.error}</li>)}</ul>
            </div>
          )}
          <footer className="cb-modal__foot"><button type="button" className="cb-btn" onClick={onClose}>Listo</button></footer>
        </div>
      )}

      {grande && (
        <Modal title={fotoPorId.get(grande)?.nombre || 'Foto'} onClose={() => setGrande(null)} size="sm">
          <img className="cb-sync__grande" src={fotoDeDrive(grande, 700)} alt={fotoPorId.get(grande)?.nombre || ''} />
        </Modal>
      )}
    </Modal>
  )
}
