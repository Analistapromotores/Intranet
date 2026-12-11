import { useId } from 'react'

/* Adornos navideños dibujados en SVG con degradados para que se vean en 3D (volumen, brillo y sombra).
   Se usan en la decoración de fin de año: Temporada.jsx y CierreInfraestructura.jsx. */

/* Bola de árbol colgante. */
export function Bola({ color = '#e5252f', oscuro = '#7a0c14', brillo = '#ff9aa0', className = '', style }) {
  const id = useId()
  return (
    <svg className={className} style={style} viewBox="0 0 60 82" width="100%" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}b`} cx="34%" cy="30%" r="75%"><stop offset="0" stopColor={brillo} /><stop offset=".45" stopColor={color} /><stop offset="1" stopColor={oscuro} /></radialGradient>
        <linearGradient id={`${id}o`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff0b3" /><stop offset="1" stopColor="#c8921a" /></linearGradient>
      </defs>
      <rect x="25" y="1" width="10" height="11" rx="2.5" fill={`url(#${id}o)`} />
      <circle cx="30" cy="48" r="27" fill={`url(#${id}b)`} />
      <path d="M6 44c10 9 38 9 48 0" fill="none" stroke="rgba(255,255,255,.5)" strokeWidth="3" strokeLinecap="round" />
      <path d="M8 56c12 9 32 9 44 0" fill="none" stroke="rgba(255,224,138,.8)" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="1 6" />
      <ellipse cx="21" cy="33" rx="8" ry="5" fill="#fff" opacity=".55" transform="rotate(-35 21 33)" />
    </svg>
  )
}

/* Regalo con moño. */
export function Regalo({ color = '#1d73e8', oscuro = '#0f4c9a', claro = '#6fb1ff', cinta = '#f5c542', className = '', style }) {
  const id = useId()
  return (
    <svg className={className} style={style} viewBox="0 0 84 84" width="100%" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} /><stop offset="1" stopColor={oscuro} /></linearGradient>
        <linearGradient id={`${id}c`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#ffe9a3" /><stop offset="1" stopColor={cinta} /></linearGradient>
      </defs>
      <ellipse cx="42" cy="78" rx="34" ry="5" fill="rgba(0,0,0,.22)" />
      <polygon points="64,36 76,29 76,68 64,76" fill={oscuro} />
      <rect x="10" y="36" width="54" height="40" rx="2" fill={`url(#${id}f)`} />
      <polygon points="10,36 64,36 76,29 22,29" fill={claro} />
      <rect x="31" y="36" width="12" height="40" fill={`url(#${id}c)`} />
      <polygon points="31,36 43,36 55,29 43,29" fill="#fff2bf" opacity=".9" />
      <path d="M37 29c-14-14-26-4-17 2 6 4 17 0 17-2Zm0 0c14-14 26-4 17 2-6 4-17 0-17-2Z" fill={`url(#${id}c)`} stroke="#c8921a" strokeWidth="1.2" />
      <circle cx="37" cy="29" r="4.5" fill="#ffd45a" stroke="#c8921a" strokeWidth="1" />
    </svg>
  )
}

/* Pino con estrella, bolas y nieve. */
export function Pino({ className = '', style }) {
  const id = useId()
  return (
    <svg className={className} style={style} viewBox="0 0 100 136" width="100%" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}v`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3fbf7f" /><stop offset="1" stopColor="#0f6b45" /></linearGradient>
        <linearGradient id={`${id}t`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#8a5a2b" /><stop offset="1" stopColor="#5a3517" /></linearGradient>
      </defs>
      <ellipse cx="50" cy="131" rx="30" ry="4" fill="rgba(0,0,0,.2)" />
      <rect x="43" y="108" width="14" height="22" rx="2" fill={`url(#${id}t)`} />
      <polygon points="50,52 10,112 90,112" fill={`url(#${id}v)`} />
      <polygon points="50,28 18,84 82,84" fill={`url(#${id}v)`} />
      <polygon points="50,6 26,52 74,52" fill={`url(#${id}v)`} />
      <path d="M50 6 26 52h12l12-18 12 18h12L50 6Z" fill="#fff" opacity=".18" />
      <path d="M18 112 50 58l32 54" fill="none" stroke="#fff" strokeOpacity=".35" strokeWidth="3" strokeDasharray="2 8" strokeLinecap="round" />
      <circle cx="34" cy="92" r="5" fill="#e5252f" /><circle cx="66" cy="100" r="5" fill="#f5c542" /><circle cx="48" cy="70" r="4.5" fill="#1d73e8" /><circle cx="60" cy="46" r="3.6" fill="#e5252f" /><circle cx="42" cy="40" r="3.4" fill="#f5c542" />
      <circle cx="33" cy="90.5" r="1.6" fill="#fff" opacity=".8" /><circle cx="65" cy="98.5" r="1.6" fill="#fff" opacity=".8" />
      <path d="M50 -1l3.6 7.4 8.1 1.2-5.9 5.7 1.4 8.1L50 19.5l-7.2 3.9 1.4-8.1-5.9-5.7 8.1-1.2L50-1Z" fill="#ffd45a" stroke="#d9a21b" strokeWidth="1" transform="translate(0 2)" />
    </svg>
  )
}

/* Estrella dorada. */
export function Estrella({ className = '', style }) {
  const id = useId()
  return (
    <svg className={className} style={style} viewBox="0 0 50 50" width="100%" aria-hidden="true">
      <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff3b8" /><stop offset=".5" stopColor="#ffd45a" /><stop offset="1" stopColor="#d9a21b" /></linearGradient></defs>
      <path d="M25 2l6.2 13.7 14.8 1.6-11 10 3.1 14.7L25 34.7 11.9 42l3.1-14.7-11-10 14.8-1.6L25 2Z" fill={`url(#${id})`} stroke="#c8921a" strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M25 8l3.8 8.4-6.8 1.4L25 8Z" fill="#fff" opacity=".6" />
    </svg>
  )
}

/* Gorro de Papá Noel (para el castor). */
export function Gorro({ className = '', style }) {
  const id = useId()
  return (
    <svg className={className} style={style} viewBox="0 0 120 92" width="100%" aria-hidden="true">
      <defs><linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#ff5a5f" /><stop offset="1" stopColor="#a5121c" /></linearGradient></defs>
      <path d="M10 70C16 32 44 8 84 10c14 1 24 8 28 20-12-6-24-4-34 4-12 10-12 26-14 36H10Z" fill={`url(#${id})`} />
      <path d="M26 56c12-22 30-34 52-36" fill="none" stroke="#fff" strokeOpacity=".28" strokeWidth="5" strokeLinecap="round" />
      <rect x="4" y="64" width="102" height="24" rx="12" fill="#fff" />
      <rect x="4" y="64" width="102" height="9" rx="4.5" fill="#e9edf5" />
      <circle cx="108" cy="30" r="12" fill="#fff" /><circle cx="105" cy="27" r="5" fill="#e9edf5" />
    </svg>
  )
}
