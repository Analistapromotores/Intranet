import { useEffect, useState } from 'react'
import AvisoModal from './AvisoModal.jsx'

/* Avisos emergentes de una sola vez: se abren la primera vez que cada persona entra desde su navegador.
   Los publica Comunicaciones (panel «Avisos emergentes»). Si ya hay otro aviso abierto (como el de fin de año), espera. */

const PRIVADAS = /^(admin|ti|incapacidades|avisos|cumpleanos-gestor|solicitudes-gestion|noticias-nueva|noticias-editar)/
const clave = (a) => `gys-aviso-${a.id}-v${a.version}`
const visto = (a) => {
  try { return Boolean(localStorage.getItem(clave(a))) } catch { return false }
}
const marcar = (a) => {
  try { localStorage.setItem(clave(a), '1') } catch { /* sin almacenamiento: se mostrará en cada visita */ }
}

export default function AvisosEmergentes() {
  const [cola, setCola] = useState([])
  const [actual, setActual] = useState(null)

  useEffect(() => {
    if (PRIVADAS.test(window.location.hash.replace(/^#/, ''))) return undefined
    let vivo = true
    fetch('/api/avisos', { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : []))
      .then((lista) => { if (vivo && Array.isArray(lista)) setCola(lista.filter((a) => !visto(a))) })
      .catch(() => { /* sin avisos si no hay conexión */ })
    return () => { vivo = false }
  }, [])

  useEffect(() => {
    if (actual || !cola.length) return undefined
    let t
    const intentar = () => {
      if (document.querySelector('dialog[open]')) { t = setTimeout(intentar, 900); return }
      const [siguiente, ...resto] = cola
      marcar(siguiente)
      setCola(resto)
      setActual(siguiente)
    }
    t = setTimeout(intentar, 1200)
    return () => clearTimeout(t)
  }, [cola, actual])

  if (!actual) return null
  return <AvisoModal aviso={actual} onClose={() => setActual(null)} />
}
