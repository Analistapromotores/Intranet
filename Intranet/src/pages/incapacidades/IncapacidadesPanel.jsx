import { useCallback, useEffect, useMemo, useState } from 'react'
import Dialog from '../../components/Dialog.jsx'
import { useSession } from '../../lib/useSession.js'
import { request } from '../cumpleanos/api.js'
import { ESTADOS } from '../../../shared/solicitudes.js'
import './incapacidades-panel.css'

/* Seguimiento de incapacidades (rol «incapacidades» y administradores).
   - «Recibidas por la intranet»: lo que envían las personas, con su estado, notas internas y la fila de la matriz.
   - «Matriz FT-OP-35»: lo que ya está en la hoja de Google (por año), con filtros, indicadores y el detalle de cada caso. */

const PAGINA = 40
const fechaHora = (iso) => (iso ? new Date(iso).toLocaleString('es-CO', { dateStyle: 'short', timeStyle: 'short' }) : '—')
const dinero = (n) => `$${Math.round(n || 0).toLocaleString('es-CO')}`
const sinTilde = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const unicos = (filas, k) => [...new Set(filas.map((f) => f[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'))

const TONO_ESTADO = { pagada: 'verde', radicada: 'azul', 'pendiente radicar': 'ambar', 'superior a 180 dias': 'rojo', 'dar de baja contable': 'rojo' }
const tonoEstado = (v) => TONO_ESTADO[sinTilde(v)] || 'gris'
const TONO_VIGENCIA = { ACTIVA: 'azul', 'VENCE PRONTO': 'ambar', 'VENCE HOY': 'ambar', VENCIDA: 'gris' }
const TONO_SEG = { pagada: 'verde', 'en tramite': 'ambar' }

function Pastilla({ tono = 'gris', children, titulo }) {
  return <span className={`ip-pill ip-pill--${tono}`} title={titulo}>{children}</span>
}

/* ---------- Matriz FT-OP-35 ---------- */
const FILTROS_VACIOS = { eps: '', empresa: '', mes: '', estado: '', vigencia: '', alerta: false }
const KPIS = [
  ['total', 'Registros del año', 'Todas las incapacidades anotadas en la pestaña.', null],
  ['enCurso', 'En curso', 'Incapacidades que siguen vigentes o están por vencer (vigencia ACTIVA, VENCE PRONTO o VENCE HOY).', { vigencia: 'curso' }],
  ['porRadicar', 'Por radicar', 'Aún no se han radicado en la EPS o ARL (estado «Pendiente radicar» o radicación «sin radicar»).', { estado: 'Pendiente radicar' }],
  ['radicadas', 'Radicadas', 'Radicadas y esperando el pago de la EPS o ARL.', { estado: 'Radicada' }],
  ['pagadas', 'Pagadas', 'La EPS o ARL ya pagó.', { estado: 'Pagada' }],
  ['mas180', 'Más de 180 días', 'Superan 180 días sin resolverse: requieren acción.', { estado: 'Superior a 180 dias' }],
]

function Matriz() {
  const [anio, setAnio] = useState(String(new Date().getFullYear()))
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [refrescando, setRefrescando] = useState(false)
  const [q, setQBruto] = useState('')
  const [f, setFBruto] = useState(FILTROS_VACIOS)
  const [pagina, setPagina] = useState(0)
  const [abierta, setAbierta] = useState(null)
  const setQ = (v) => { setQBruto(v); setPagina(0) }
  const setF = (fn) => { setFBruto(fn); setPagina(0) }

  const leer = useCallback((a, refrescar = false) => request(`/incapacidades/matriz?anio=${a}${refrescar ? '&refrescar=1' : ''}`)
    .then((d) => { setDatos(d); setError(''); if (d.anio !== a) setAnio(d.anio) })
    .catch((e) => { setError(e.message); setDatos(null) })
    .finally(() => setRefrescando(false)), [])
  useEffect(() => { leer(anio) }, [anio, leer])

  const filas = datos?.filas
  const listas = useMemo(() => (filas ? { eps: unicos(filas, 'eps'), empresa: unicos(filas, 'empresa'), mes: unicos(filas, 'mes'), estado: unicos(filas, 'estado') } : { eps: [], empresa: [], mes: [], estado: [] }), [filas])
  const visibles = useMemo(() => {
    if (!filas) return []
    const t = sinTilde(q).trim()
    return filas.filter((x) => {
      if (t && !sinTilde(`${x.nombre} ${x.cedula} ${x.empresa} ${x.cie} ${x.diagnostico} ${x.cargo} ${x.numeroRadicado}`).includes(t)) return false
      if (f.eps && x.eps !== f.eps) return false
      if (f.empresa && x.empresa !== f.empresa) return false
      if (f.mes && x.mes !== f.mes) return false
      if (f.estado && x.estado !== f.estado) return false
      if (f.vigencia === 'curso' && !['ACTIVA', 'VENCE PRONTO', 'VENCE HOY'].includes(x.vigenciaTipo)) return false
      if (f.vigencia && f.vigencia !== 'curso' && x.vigenciaTipo !== f.vigencia) return false
      if (f.alerta && !x.alerta) return false
      return true
    }).sort((a, b) => b.fila - a.fila)
  }, [filas, q, f])
  const total = visibles.length
  const pagVisible = visibles.slice(pagina * PAGINA, (pagina + 1) * PAGINA)
  const hayFiltros = q || Object.values(f).some(Boolean)
  const limpiar = () => { setQ(''); setF(() => FILTROS_VACIOS) }
  const filtrarKpi = (extra) => setF(() => ({ ...FILTROS_VACIOS, ...extra }))

  const sel = (k, etiqueta, opciones) => (
    <label className="ip-sel"><span>{etiqueta}</span>
      <select value={f[k]} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))}>
        <option value="">Todos</option>
        {opciones.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  )

  return (
    <div className="ip-tab">
      <div className="ip-bar">
        <label className="ip-sel"><span>Año</span>
          <select value={anio} onChange={(e) => { setAnio(e.target.value); setDatos(null); limpiar() }} disabled={!datos}>
            {(datos?.anios?.length ? datos.anios : [anio]).map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        <button type="button" className="ui-btn ui-btn--ghost" onClick={() => { setRefrescando(true); leer(anio, true) }} disabled={refrescando || !datos}>{refrescando ? 'Leyendo la hoja…' : 'Actualizar desde la hoja'}</button>
        {datos && <a className="ui-btn ui-btn--ghost" href={`https://docs.google.com/spreadsheets/d/${datos.libro}/edit`} target="_blank" rel="noreferrer">Abrir la hoja en Google</a>}
        {datos && <small className="ip-muted">Leída {fechaHora(datos.actualizado)} · solo lectura: los cambios se hacen en la hoja</small>}
      </div>

      {error && <p className="ui-alert" role="alert">{error}</p>}
      {!datos && !error && <p className="ip-muted" aria-busy="true">Leyendo la matriz…</p>}

      {datos && (
        <>
          <div className="ip-kpis">
            {KPIS.map(([k, titulo, ayuda, filtro]) => (
              <button key={k} type="button" className={`ip-kpi ${filtro ? '' : 'is-plain'}`} title={ayuda} onClick={() => filtro && filtrarKpi(filtro)} disabled={!filtro}>
                <b>{datos.kpis[k].toLocaleString('es-CO')}</b><span>{titulo}</span>
              </button>
            ))}
            <div className="ip-kpi is-plain is-money" title="Suma de «Valor total incapacidad» y «Valor pagado EPS o ARL» de las filas del año.">
              <b>{dinero(datos.kpis.valorPagado)}</b><span>pagado por EPS/ARL de {dinero(datos.kpis.valorTotal)}</span>
            </div>
          </div>

          <div className="ip-filtros">
            <label className="ip-buscar"><span className="ip-sr">Buscar</span>
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre, cédula, empresa, diagnóstico o radicado" />
            </label>
            {sel('estado', 'Estado', listas.estado)}
            <label className="ip-sel"><span>Vigencia</span>
              <select value={f.vigencia} onChange={(e) => setF((x) => ({ ...x, vigencia: e.target.value }))}>
                <option value="">Todas</option><option value="curso">En curso</option><option value="ACTIVA">Activa</option><option value="VENCE PRONTO">Vence pronto</option><option value="VENCE HOY">Vence hoy</option><option value="VENCIDA">Vencida</option>
              </select>
            </label>
            {sel('eps', 'EPS', listas.eps)}
            {sel('empresa', 'Empresa usuaria', listas.empresa)}
            {sel('mes', 'Mes', listas.mes)}
            <label className="ip-check"><input type="checkbox" checked={f.alerta} onChange={(e) => setF((x) => ({ ...x, alerta: e.target.checked }))} /> Solo con alerta</label>
            {hayFiltros && <button type="button" className="ip-link" onClick={limpiar}>Quitar filtros</button>}
          </div>

          <p className="ip-count" role="status">{total.toLocaleString('es-CO')} {total === 1 ? 'incapacidad' : 'incapacidades'}{hayFiltros ? ' con esos filtros' : ''}</p>

          <div className="ip-tabla-wrap">
            <table className="ip-tabla">
              <thead>
                <tr><th>No.</th><th>Persona</th><th>Empresa usuaria</th><th>Incapacidad</th><th>EPS</th><th>Vigencia</th><th>Estado</th><th>Seguimiento</th></tr>
              </thead>
              <tbody>
                {pagVisible.map((x) => (
                  <tr key={x.fila} tabIndex={0} onClick={() => setAbierta(x)} onKeyDown={(e) => { if (e.key === 'Enter') setAbierta(x) }}>
                    <td data-l="No.">{x.no}</td>
                    <td data-l="Persona"><b>{x.nombre || '—'}</b><small>CC {x.cedula}{x.cargo ? ` · ${x.cargo}` : ''}</small></td>
                    <td data-l="Empresa">{x.empresa || '—'}</td>
                    <td data-l="Incapacidad"><b>{x.inicio || '—'} → {x.final || '—'}</b><small>{x.dias ? `${x.dias} días` : ''}{x.cie ? ` · ${x.cie}` : ''}{x.prorroga === 'SI' ? ' · prórroga' : ''}</small></td>
                    <td data-l="EPS">{x.eps || '—'}<small>{x.tipo}</small></td>
                    <td data-l="Vigencia"><Pastilla tono={TONO_VIGENCIA[x.vigenciaTipo] || 'gris'}>{x.vigenciaTipo ? x.vigenciaTipo.charAt(0) + x.vigenciaTipo.slice(1).toLowerCase() : '—'}</Pastilla></td>
                    <td data-l="Estado">{x.estado ? <Pastilla tono={tonoEstado(x.estado)}>{x.estado}</Pastilla> : '—'}</td>
                    <td data-l="Seguimiento">{x.seguimiento ? <Pastilla tono={TONO_SEG[sinTilde(x.seguimiento)] || 'gris'}>{x.seguimiento}</Pastilla> : '—'}{x.alerta && <small className="ip-alerta">⚠ {x.alerta}</small>}</td>
                  </tr>
                ))}
                {!pagVisible.length && <tr><td colSpan={8} className="ip-vacio">No hay incapacidades con esos filtros.</td></tr>}
              </tbody>
            </table>
          </div>

          {total > PAGINA && (
            <nav className="ip-pag" aria-label="Páginas">
              <button type="button" className="ui-btn ui-btn--ghost" onClick={() => setPagina((p) => p - 1)} disabled={pagina === 0}>Anterior</button>
              <span>Página {pagina + 1} de {Math.ceil(total / PAGINA)}</span>
              <button type="button" className="ui-btn ui-btn--ghost" onClick={() => setPagina((p) => p + 1)} disabled={(pagina + 1) * PAGINA >= total}>Siguiente</button>
            </nav>
          )}
        </>
      )}

      {abierta && <DetalleMatriz anio={datos.anio} fila={abierta.fila} resumen={abierta} onClose={() => setAbierta(null)} />}
    </div>
  )
}

function DetalleMatriz({ anio, fila, resumen, onClose }) {
  const [d, setD] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => { request(`/incapacidades/matriz/${anio}/${fila}`).then(setD).catch((e) => setError(e.message)) }, [anio, fila])
  return (
    <Dialog title={resumen.nombre || 'Incapacidad'} subtitle={`CC ${resumen.cedula} · fila ${fila} de la pestaña AÑO ${anio}`} onClose={onClose} size="lg" label="ip-detalle">
      <div className="ip-detalle">
        {error && <p className="ui-alert" role="alert">{error}</p>}
        {!d && !error && <p className="ip-muted" aria-busy="true">Leyendo la fila…</p>}
        {d?.secciones.map((s) => (
          <section key={s.titulo}>
            <h3>{s.titulo}</h3>
            <dl>
              {s.campos.map((c) => (
                <div key={c.col} className={c.vacio ? 'is-vacio' : ''}>
                  <dt>{c.etiqueta}</dt>
                  <dd>{c.valor}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Dialog>
  )
}

/* ---------- Recibidas por la intranet ---------- */
const TONO_I = { enviada: 'azul', en_proceso: 'violeta', pendiente: 'ambar', aprobada: 'verde', rechazada: 'rojo', cerrada: 'gris', borrador: 'gris' }

function Intranet() {
  const [lista, setLista] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [estado, setEstado] = useState('')
  const [abierta, setAbierta] = useState(null)
  const cargar = useCallback(() => { request('/incapacidades/solicitudes').then(setLista).catch((e) => setError(e.message)) }, [])
  useEffect(() => { cargar() }, [cargar])

  const visibles = useMemo(() => {
    const t = sinTilde(q).trim()
    return (lista || []).filter((s) => (!estado || s.estado === estado) && (!t || sinTilde(`${s.numero} ${s.datos.nombre} ${s.datos.identificacion} ${s.datos.eps} ${s.correoSolicitante}`).includes(t)))
  }, [lista, q, estado])
  const cuenta = (e) => (lista || []).filter((s) => s.estado === e).length

  return (
    <div className="ip-tab">
      {error && <p className="ui-alert" role="alert">{error}</p>}
      {!lista && !error && <p className="ip-muted" aria-busy="true">Cargando…</p>}
      {lista && (
        <>
          <div className="ip-kpis">
            <div className="ip-kpi is-plain"><b>{lista.length}</b><span>Recibidas</span></div>
            <button type="button" className="ip-kpi" onClick={() => setEstado('enviada')}><b>{cuenta('enviada')}</b><span>Por revisar</span></button>
            <button type="button" className="ip-kpi" onClick={() => setEstado('en_proceso')}><b>{cuenta('en_proceso')}</b><span>En proceso</span></button>
            <button type="button" className="ip-kpi" onClick={() => setEstado('pendiente')}><b>{cuenta('pendiente')}</b><span>Pendientes</span></button>
            <button type="button" className="ip-kpi" onClick={() => setEstado('cerrada')}><b>{cuenta('cerrada')}</b><span>Cerradas</span></button>
          </div>
          <div className="ip-filtros">
            <label className="ip-buscar"><span className="ip-sr">Buscar</span>
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por número, nombre, cédula, EPS o correo" />
            </label>
            <label className="ip-sel"><span>Estado</span>
              <select value={estado} onChange={(e) => setEstado(e.target.value)}>
                <option value="">Todos</option>
                {Object.entries(ESTADOS).filter(([k]) => k !== 'borrador').map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </label>
            {(q || estado) && <button type="button" className="ip-link" onClick={() => { setQ(''); setEstado('') }}>Quitar filtros</button>}
          </div>
          <div className="ip-tabla-wrap">
            <table className="ip-tabla">
              <thead><tr><th>Solicitud</th><th>Persona</th><th>Tipo y EPS</th><th>Estado</th><th>En la matriz</th><th>Correo</th></tr></thead>
              <tbody>
                {visibles.map((s) => (
                  <tr key={s.id} tabIndex={0} onClick={() => setAbierta(s)} onKeyDown={(e) => { if (e.key === 'Enter') setAbierta(s) }}>
                    <td data-l="Solicitud"><b>{s.numero}</b><small>{fechaHora(s.creada)}</small></td>
                    <td data-l="Persona"><b>{s.datos.nombre}</b><small>CC {s.datos.identificacion}</small></td>
                    <td data-l="Tipo y EPS">{s.titulo || s.tipoNombre}<small>{s.datos.eps}</small></td>
                    <td data-l="Estado"><Pastilla tono={TONO_I[s.estado] || 'gris'}>{ESTADOS[s.estado]?.label || s.estado}</Pastilla></td>
                    <td data-l="En la matriz">{s.matriz?.estado === 'enviado' ? <>Fila {s.matriz.fila}{s.enMatriz?.estado ? <small>{s.enMatriz.estado}</small> : null}</> : <Pastilla tono="rojo" titulo={s.matriz?.detalle}>No anotada</Pastilla>}</td>
                    <td data-l="Correo">{s.correo ? <Pastilla tono={s.correo.estado === 'enviado' ? 'verde' : s.correo.estado === 'error' ? 'rojo' : 'ambar'}>{s.correo.estado === 'enviado' ? 'Enviado' : s.correo.estado === 'error' ? 'Error' : 'Pruebas'}</Pastilla> : '—'}</td>
                  </tr>
                ))}
                {!visibles.length && <tr><td colSpan={6} className="ip-vacio">{lista.length ? 'No hay solicitudes con esos filtros.' : 'Todavía no ha llegado ninguna incapacidad por la intranet.'}</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
      {abierta && <DetalleSolicitud inicial={abierta} onClose={() => setAbierta(null)} onCambio={(s) => { setAbierta(s); cargar() }} />}
    </div>
  )
}

function DetalleSolicitud({ inicial, onClose, onCambio }) {
  const [s, setS] = useState(inicial)
  const [estado, setEstado] = useState(inicial.estado)
  const [comentario, setComentario] = useState('')
  const [nota, setNota] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const aplicar = (v) => { setS((x) => ({ ...v, enMatriz: x.enMatriz })); onCambio({ ...v, enMatriz: s.enMatriz }) }

  async function cambiarEstado() {
    setBusy('estado'); setError('')
    try { aplicar(await request(`/admin/solicitudes/${s.id}/estado`, { method: 'PATCH', body: { estado, comentario } })); setComentario('') } catch (e) { setError(e.message) } finally { setBusy('') }
  }
  async function guardarNota() {
    setBusy('nota'); setError('')
    try { aplicar(await request(`/incapacidades/solicitudes/${s.id}/notas`, { method: 'POST', body: { texto: nota } })); setNota('') } catch (e) { setError(e.message) } finally { setBusy('') }
  }
  const d = s.datos
  const m = s.enMatriz
  return (
    <Dialog title={`${s.numero} · ${d.nombre}`} subtitle={`${s.titulo || s.tipoNombre} · recibida ${fechaHora(s.creada)}`} onClose={onClose} size="lg" label="ip-sol">
      <div className="ip-sol">
        <div className="ip-sol__col">
          <h3>La solicitud</h3>
          <dl className="ip-dl">
            <div><dt>Cédula</dt><dd>{d.identificacion}</dd></div>
            <div><dt>Correo</dt><dd>{s.correoSolicitante || d.correo}</dd></div>
            {d.telefono && <div><dt>Teléfono</dt><dd>{d.telefono}</dd></div>}
            <div><dt>EPS</dt><dd>{d.eps}</dd></div>
            <div><dt>Asunto</dt><dd>{d.asunto}</dd></div>
          </dl>
          {d.cuerpo && <p className="ip-cuerpo">{d.cuerpo}</p>}
          {!!d.anexos?.length && (
            <>
              <h4>Soportes adjuntos</h4>
              <ul className="ip-anexos">{d.anexos.map((a, i) => <li key={i}><a href={`/api/admin/solicitudes/${s.id}/anexos/${i}`}>{a.nombre}</a></li>)}</ul>
            </>
          )}
          {!!d.enlaces?.length && <ul className="ip-anexos">{d.enlaces.map((u) => <li key={u}><a href={u} target="_blank" rel="noreferrer">{u}</a></li>)}</ul>}

          <h3>En la matriz FT-OP-35</h3>
          {s.matriz?.estado === 'enviado' ? (
            <p>Anotada en la pestaña <b>{s.matriz.pestana}</b>, fila <b>{s.matriz.fila}</b> (No. {s.matriz.no}).
              {m ? <> Hoy dice: estado <b>{m.estado || '—'}</b>, seguimiento <b>{m.seguimiento || '—'}</b>{m.inicio ? `, del ${m.inicio} al ${m.final}` : ', todavía sin las fechas de la incapacidad'}.</> : null}</p>
          ) : (
            <p className="ip-aviso">No quedó anotada en la matriz{s.matriz?.detalle ? `: ${s.matriz.detalle}` : '.'} Revisa que la hoja esté compartida con la cuenta de servicio.</p>
          )}
        </div>

        <div className="ip-sol__col">
          <h3>Seguimiento</h3>
          <label className="ip-campo"><span>Estado de la solicitud</span>
            <select value={estado} onChange={(e) => setEstado(e.target.value)}>
              {Object.entries(ESTADOS).filter(([k]) => k !== 'borrador').map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
          <label className="ip-campo"><span>Mensaje para quien la envió <small>(lo ve en «Mis solicitudes»)</small></span>
            <textarea rows={2} value={comentario} onChange={(e) => setComentario(e.target.value)} maxLength={400} />
          </label>
          <button type="button" className="ui-btn" onClick={cambiarEstado} disabled={Boolean(busy) || (estado === s.estado && !comentario.trim())}>{busy === 'estado' ? 'Guardando…' : 'Guardar estado'}</button>

          <label className="ip-campo"><span>Nota interna <small>(solo la ve quien lleva incapacidades)</small></span>
            <textarea rows={2} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={600} placeholder="Por ejemplo: radicada en la EPS, se espera respuesta…" />
          </label>
          <button type="button" className="ui-btn ui-btn--ghost" onClick={guardarNota} disabled={Boolean(busy) || nota.trim().length < 2}>{busy === 'nota' ? 'Guardando…' : 'Guardar nota'}</button>
          {error && <p className="ui-alert" role="alert">{error}</p>}

          <h4>Historial</h4>
          <ol className="ip-historial">
            {[...s.historial].reverse().map((h, i) => (
              <li key={i} className={h.nota ? 'is-nota' : ''}>
                <b>{h.nota ? 'Nota interna' : ESTADOS[h.estado]?.label || h.estado}</b> <small>{fechaHora(h.fecha)}{h.por ? ` · ${h.por}` : ''}</small>
                {h.comentario && <p>{h.comentario}</p>}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Dialog>
  )
}

/* ---------- Página ---------- */
export default function IncapacidadesPanel({ hash }) {
  const user = useSession()
  const tab = hash === 'incapacidades-intranet' ? 'intranet' : 'matriz'
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'auto' }) }, [])

  if (user === undefined) return <div className="ip"><p className="ip-muted">Comprobando sesión…</p></div>
  if (!user || !['incapacidades', 'admin'].includes(user.role)) {
    return (
      <div className="ip">
        <div className="ip-gate">
          <h1>Seguimiento de incapacidades</h1>
          <p>{user ? 'Esta sección es solo para quien lleva las incapacidades.' : 'Inicia sesión con el usuario de incapacidades desde el botón «Iniciar sesión» del menú.'}</p>
          <a className="ui-btn" href="#inicio">Volver al inicio</a>
        </div>
      </div>
    )
  }
  return (
    <div className="ip">
      <header className="ip-hero">
        <div className="ip-wrap">
          <p className="ip-kicker">Talento humano · Matriz FT-OP-35</p>
          <h1>Seguimiento de <span>incapacidades</span></h1>
          <p className="ip-lead">Lo que llega por la intranet y lo que ya está en la matriz de seguimiento, en un solo lugar: estado, radicación, pagos y alertas de cada caso.</p>
        </div>
      </header>
      <main className="ip-wrap ip-main">
        <nav className="ip-tabs" aria-label="Secciones">
          <a href="#incapacidades" className={tab === 'matriz' ? 'is-on' : ''} aria-current={tab === 'matriz' ? 'page' : undefined}>Matriz FT-OP-35</a>
          <a href="#incapacidades-intranet" className={tab === 'intranet' ? 'is-on' : ''} aria-current={tab === 'intranet' ? 'page' : undefined}>Recibidas por la intranet</a>
        </nav>
        {tab === 'matriz' ? <Matriz /> : <Intranet />}
        <p className="ip-nota">Datos de salud y de pagos: úsalos solo para el seguimiento de incapacidades y no los compartas por fuera.</p>
      </main>
    </div>
  )
}
