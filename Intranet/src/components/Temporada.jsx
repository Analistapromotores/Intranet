import { useEffect, useState } from 'react'
import { TEMPORADA, temporadaActiva } from '../data/campanas.js'
import { Bola, Estrella, Regalo } from './Adornos3D.jsx'
import castorNavidad from '../assets/infraestructura/castor-3d-navidad.webp'
import pajarita from '../assets/inicio/pajarito-navideno.webp'
import './Temporada.css'

/* Decoración de fin de año de toda la intranet (solo dentro de las fechas de TEMPORADA). */

const COLORES = ['#e5252f', '#f5c542', '#2aa876', '#1d73e8']
const COPOS = Array.from({ length: 26 }, (_, i) => ({
  izq: (i * 37) % 100, tam: 5 + ((i * 7) % 8), dur: 12 + ((i * 5) % 14), ret: -((i * 3) % 18), vaiven: 8 + ((i * 11) % 22),
}))

/* Bolas que cuelgan del borde superior: [posición %, color, sombra, brillo, largo del hilo en px]. */
const COLGANTES = [
  [21, '#e5252f', '#7a0c14', '#ff9aa0', 40], [35, '#1d73e8', '#0b3f86', '#8cc4ff', 66], [51, '#f5c542', '#a8760a', '#fff0a8', 48],
  [66, '#2aa876', '#0b6b49', '#8be8c2', 72], [80, '#e5252f', '#7a0c14', '#ff9aa0', 52], [93, '#1d73e8', '#0b3f86', '#8cc4ff', 62],
]

/* Luces que cuelgan del borde superior, bolas 3D que se balancean y nieve suave que cae. Ninguna recibe clics. */
export function AdornosTemporada() {
  const [activa] = useState(() => temporadaActiva())
  if (!activa) return null
  return (
    <div className="tp-adornos" aria-hidden="true">
      <ul className="tp-luces">
        {Array.from({ length: 64 }, (_, i) => <li key={i} style={{ '--c': COLORES[i % 4], '--d': `${(i % 8) * 0.35}s` }} />)}
      </ul>
      <div className="tp-colgantes">
        {COLGANTES.map(([x, c, o, b, l], i) => (
          <div key={x} className="tp-colgante" style={{ left: `${x}%`, '--l': `${l}px`, '--d': `${i * 0.7}s` }}>
            <i /><Bola color={c} oscuro={o} brillo={b} />
          </div>
        ))}
      </div>
      <div className="tp-copos">
        {COPOS.map((c, i) => <i key={i} style={{ left: `${c.izq}%`, '--t': `${c.tam}px`, '--dur': `${c.dur}s`, '--ret': `${c.ret}s`, '--v': `${c.vaiven}px` }} />)}
      </div>
    </div>
  )
}

/* Emblema: medallón rojo con copo de nieve dorado y el año que viene. */
export function Emblema({ size = 120 }) {
  const ramas = [0, 60, 120, 180, 240, 300]
  return (
    <svg className="tp-emblema" width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={`Emblema de fin de año ${TEMPORADA.anio}`}>
      <defs>
        <radialGradient id="tp-rojo" cx="35%" cy="28%" r="80%"><stop offset="0" stopColor="#ff5a5f" /><stop offset="1" stopColor="#a5121c" /></radialGradient>
        <linearGradient id="tp-oro" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ffe08a" /><stop offset="1" stopColor="#d9a21b" /></linearGradient>
      </defs>
      <rect x="54" y="2" width="12" height="9" rx="2.5" fill="url(#tp-oro)" />
      <circle cx="60" cy="64" r="52" fill="url(#tp-rojo)" stroke="url(#tp-oro)" strokeWidth="4" />
      <circle cx="60" cy="64" r="44" fill="none" stroke="#ffe08a" strokeWidth="1.2" strokeDasharray="2 5" strokeLinecap="round" />
      <g transform="translate(60 52)" stroke="url(#tp-oro)" strokeWidth="3" strokeLinecap="round" fill="none">
        {ramas.map((a) => (
          <g key={a} transform={`rotate(${a})`}><path d="M0 0 0-22M0-14-6-20M0-14 6-20M0-7-4-11M0-7 4-11" /></g>
        ))}
        <circle r="3" fill="#ffe08a" stroke="none" />
      </g>
      <text x="60" y="99" textAnchor="middle" fontSize="19" fontWeight="800" fill="#fff" fontFamily="Poppins, 'Segoe UI', Arial, sans-serif" letterSpacing="1">{TEMPORADA.anio}</text>
    </svg>
  )
}

const dos = (n) => String(n).padStart(2, '0')

function useAhora() {
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return ahora
}

/* Cuenta regresiva al Año Nuevo (medianoche de Colombia). */
function Contador() {
  const ahora = useAhora()
  const falta = new Date(TEMPORADA.anioNuevo).getTime() - ahora
  if (falta <= 0) return <p className="tp-feliz">¡Feliz {TEMPORADA.anio}! 🎆</p>
  const s = Math.floor(falta / 1000)
  const partes = [['Días', Math.floor(s / 86400)], ['Horas', Math.floor((s % 86400) / 3600)], ['Min', Math.floor((s % 3600) / 60)], ['Seg', s % 60]]
  return (
    <div className="tp-contador" role="timer" aria-live="off">
      <p className="tp-contador__t">Faltan para el Año Nuevo</p>
      <ul>
        {partes.map(([nombre, valor]) => <li key={nombre}><b>{nombre === 'Días' ? valor : dos(valor)}</b><span>{nombre}</span></li>)}
      </ul>
    </div>
  )
}

/* Tarjeta de felicitación para la portada: emblema, mensaje y cuenta regresiva. Se inclina un poco hacia el mouse (efecto 3D). */
export function BannerFiestas() {
  const [activa] = useState(() => temporadaActiva())
  if (!activa) return null
  const inclinar = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--ry', `${((e.clientX - r.left) / r.width - 0.5) * 3.2}deg`)
    e.currentTarget.style.setProperty('--rx', `${(0.5 - (e.clientY - r.top) / r.height) * 3.2}deg`)
  }
  const soltar = (e) => { e.currentTarget.style.setProperty('--ry', '0deg'); e.currentTarget.style.setProperty('--rx', '0deg') }
  return (
    <section className="tp-banner" aria-label="Felices fiestas" onMouseMove={inclinar} onMouseLeave={soltar}>
      <div className="tp-banner__deco" aria-hidden="true">
        {[1, 2, 3, 4, 5, 6].map((n) => <Estrella key={n} className={`tp-st tp-st--${n}`} />)}
        <Regalo className="tp-regalo tp-regalo--a" />
        <Regalo className="tp-regalo tp-regalo--b" color="#e5252f" oscuro="#8a0f18" claro="#ff8b90" />
      </div>
      <img className="tp-pajarita" src={pajarita} alt="La pajarita de Promotores con gorro navideño, bufanda, una copa para brindar y una bengala" width="164" height="185" />
      <div className="tp-banner__emblema"><Emblema /></div>
      <div className="tp-banner__texto">
        <p className="tp-kicker">Gestión y Servicios · Fin de año</p>
        <h2>Felices fiestas y un <em>próspero {TEMPORADA.anio}</em></h2>
        <p>Gracias por un año de trabajo en equipo. Que el nuevo año nos encuentre juntos y con muchas metas por cumplir.</p>
      </div>
      <Contador />
    </section>
  )
}

/* El castor navideño de Infraestructura en la esquina, con regalos. Al tocarlo se abre «Así cerramos en Infraestructura».
   Aparece en el inicio (en Infraestructura ya está el grande junto al video); se puede ocultar y no vuelve a salir en esa visita. */
const CLAVE_CASTOR = 'gys-castor-oculto'
const esInicio = (h) => ['', '#', '#inicio', '#accesos', '#comunicados', '#proyectos', '#redes'].includes(h)

export function CastorFiestas() {
  const [activa] = useState(() => temporadaActiva())
  const [oculto, setOculto] = useState(() => { try { return Boolean(sessionStorage.getItem(CLAVE_CASTOR)) } catch { return false } })
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const f = () => setHash(window.location.hash)
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  /* Al bajar por la página se esconde; al subir vuelve a asomarse. */
  const [escondido, setEscondido] = useState(false)
  useEffect(() => {
    let ultimo = window.scrollY
    const f = () => {
      const y = window.scrollY
      if (Math.abs(y - ultimo) < 8) return
      setEscondido(y > ultimo && y > 120)
      ultimo = y
    }
    window.addEventListener('scroll', f, { passive: true })
    return () => window.removeEventListener('scroll', f)
  }, [])
  if (!activa || oculto || !esInicio(hash)) return null
  const abrir = () => window.dispatchEvent(new CustomEvent('gys:cierre-infra'))
  const ocultar = () => { setOculto(true); try { sessionStorage.setItem(CLAVE_CASTOR, '1') } catch { /* sin almacenamiento */ } }
  return (
    <aside className={`tp-castor${escondido ? ' tp-castor--escondido' : ''}`} aria-label="Castor de Infraestructura con mensaje de fin de año">
      <button type="button" className="tp-castor__x" onClick={ocultar} aria-label="Ocultar al castor">×</button>
      <button type="button" className="tp-castor__globo" onClick={abrir}>
        <b>¡Felices fiestas!</b>
        <span>Mira cómo cerramos en Infraestructura</span>
      </button>
      <div className="tp-castor__escena">
        <Regalo className="tp-castor__regalo tp-castor__regalo--a" />
        <Regalo className="tp-castor__regalo tp-castor__regalo--b" color="#e5252f" oscuro="#8a0f18" claro="#ff8b90" />
        <button type="button" className="tp-castor__img" onClick={abrir} aria-label="Ver cómo cerramos en Infraestructura">
          <img src={castorNavidad} alt="" width="118" height="168" />
        </button>
      </div>
    </aside>
  )
}
