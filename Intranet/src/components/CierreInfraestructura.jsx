import { useEffect, useRef, useState } from 'react'
import { CIERRE_INFRA } from '../data/campanas.js'
import { Bola, Estrella } from './Adornos3D.jsx'
import gysLogo from '../assets/gys_logo.png'
import castor from '../assets/infraestructura/castor-3d-navidad.webp'
import './Temporada.css'

/* «Así cerramos en Infraestructura»: se abre una sola vez, la primera vez que alguien entra, y solo mientras dure la
   campaña (3 días desde la primera visita al sitio; el servidor decide si sigue activa). También se abre al tocar al castor. */

const CONFETI = Array.from({ length: 34 }, (_, i) => ({
  x: Math.cos((i / 34) * Math.PI * 2) * (90 + ((i * 53) % 190)),
  y: -(60 + ((i * 37) % 230)),
  g: ((i * 71) % 360) - 180,
  c: ['#f5c542', '#e5252f', '#ffffff', '#1d73e8', '#2aa876', '#ff8a3d'][i % 6],
  d: (i % 9) * 0.04,
}))
const COPOS = Array.from({ length: 16 }, (_, i) => ({ izq: (i * 61) % 100, tam: 4 + ((i * 5) % 6), dur: 7 + ((i * 3) % 7), ret: -((i * 2) % 9) }))

export default function CierreInfraestructura() {
  const [abierto, setAbierto] = useState(false)
  const [reproduciendo, setReproduciendo] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    const abrir = () => setAbierto(true)
    window.addEventListener('gys:cierre-infra', abrir)
    return () => window.removeEventListener('gys:cierre-infra', abrir)
  }, [])

  useEffect(() => {
    try { if (localStorage.getItem(CIERRE_INFRA.clave)) return } catch { /* sin almacenamiento: se mostrará mientras dure la campaña */ }
    let vivo = true
    fetch('/api/campanas/cierre-infraestructura')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!vivo || !d?.activa) return
        setAbierto(true)
        try { localStorage.setItem(CIERRE_INFRA.clave, '1') } catch { /* nada que guardar */ }
      })
      .catch(() => {})
    return () => { vivo = false }
  }, [])

  useEffect(() => {
    if (!abierto) return undefined
    const d = ref.current
    d.showModal()
    const v = d.querySelector('video')
    v?.play().catch(() => { /* el navegador exige un clic para reproducir con sonido */ })
    return () => { v?.pause(); d.close(); setReproduciendo(false) }
  }, [abierto])

  if (!abierto) return null
  const cerrar = () => setAbierto(false)
  const reproducir = () => ref.current?.querySelector('video')?.play()
  return (
    <dialog ref={ref} className="tp-cierre" aria-labelledby="tp-cierre-t" onCancel={(e) => { e.preventDefault(); cerrar() }} onClick={(e) => { if (e.target === ref.current) cerrar() }}>
      <div className="tp-cierre__marco">
        <div className="tp-cierre__panel">
          <div className="tp-cierre__colgantes" aria-hidden="true">
            {[[40, '#e5252f', '#7a0c14', '#ff9aa0', 12], [57, '#f5c542', '#a8760a', '#fff0a8', 26], [75, '#1d73e8', '#0b3f86', '#8cc4ff', 16]].map(([x, c, o, b, l], i) => (
              <div key={x} className="tp-cierre__bola" style={{ left: `${x}%`, '--l': `${l}px`, '--d': `${i * 0.8}s` }}><i /><Bola color={c} oscuro={o} brillo={b} /></div>
            ))}
          </div>
          <div className="tp-cierre__nieve" aria-hidden="true">
            {COPOS.map((c, i) => <i key={i} style={{ left: `${c.izq}%`, '--t': `${c.tam}px`, '--dur': `${c.dur}s`, '--ret': `${c.ret}s` }} />)}
          </div>
          <div className="tp-cierre__confeti" aria-hidden="true">
            {CONFETI.map((p, i) => <i key={i} style={{ '--x': `${p.x}px`, '--y': `${p.y}px`, '--g': `${p.g}deg`, '--c': p.c, '--dl': `${p.d}s` }} />)}
          </div>

          <button type="button" className="tp-cierre__x" onClick={cerrar} aria-label="Cerrar">×</button>

          <p className="tp-cierre__cinta"><Estrella className="tp-cierre__est" /> Fin de año 2026 <Estrella className="tp-cierre__est" /></p>
          <h2 id="tp-cierre-t">Así cerramos en <em>Infraestructura</em></h2>
          <p className="tp-cierre__sub">Un año construyendo ciudad, vía por vía. ¡Gracias por ser parte!</p>

          <div className="tp-cierre__video">
            <video src={CIERRE_INFRA.video} poster={CIERRE_INFRA.poster} controls playsInline preload="metadata" controlsList="nodownload" onPlay={() => setReproduciendo(true)} onPause={() => setReproduciendo(false)} />
            {!reproduciendo && (
              <button type="button" className="tp-cierre__play" onClick={reproducir} aria-label="Reproducir el video">
                <svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8.5 5.8v12.4a.6.6 0 0 0 .92.5l9.6-6.2a.6.6 0 0 0 0-1L9.42 5.3a.6.6 0 0 0-.92.5Z" /></svg>
              </button>
            )}
          </div>

          <div className="tp-cierre__pie">
            <img src={gysLogo} alt="Gestión y Servicios" />
            <a className="tp-cierre__btn" href="#infraestructura" onClick={cerrar}>Conoce Infraestructura</a>
          </div>

          <div className="tp-cierre__castor" aria-hidden="true">
            <img src={castor} alt="" width="186" height="265" />
          </div>
        </div>
      </div>
    </dialog>
  )
}
