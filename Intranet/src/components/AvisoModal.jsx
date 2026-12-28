import { useEffect, useRef, useState } from 'react'
import gysLogo from '../assets/gys_logo.png'
import './avisos.css'

/* Aviso emergente: título, mensaje y, si lo trae, un video o una foto. Lo abre AvisosEmergentes (una vez por navegador)
   y la vista previa del panel de Comunicaciones. */
export default function AvisoModal({ aviso, onClose, vistaPrevia = false }) {
  const ref = useRef(null)
  const [reproduciendo, setReproduciendo] = useState(false)

  useEffect(() => {
    const d = ref.current
    d.showModal()
    const v = d.querySelector('video')
    v?.play().catch(() => { /* el navegador puede pedir un clic para reproducir con sonido */ })
    return () => { v?.pause(); d.close() }
  }, [])

  const esExterno = /^https?:/i.test(aviso.boton?.enlace || '')
  return (
    <dialog ref={ref} className="av-modal" aria-labelledby="av-titulo" onCancel={(e) => { e.preventDefault(); onClose() }} onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="av-modal__panel">
        <button type="button" className="av-modal__x" onClick={onClose} aria-label="Cerrar">×</button>
        {vistaPrevia && <p className="av-modal__previa">Vista previa: así lo verá el equipo</p>}
        <p className="av-modal__etiqueta">{aviso.etiqueta || 'Aviso'}</p>
        <h2 id="av-titulo">{aviso.titulo}</h2>
        {aviso.subtitulo && <p className="av-modal__sub">{aviso.subtitulo}</p>}

        {aviso.medio && aviso.tipo === 'video' && (
          <div className="av-modal__medio">
            <video src={aviso.medio} controls playsInline preload="metadata" controlsList="nodownload" onPlay={() => setReproduciendo(true)} onPause={() => setReproduciendo(false)} />
            {!reproduciendo && (
              <button type="button" className="av-modal__play" onClick={() => ref.current?.querySelector('video')?.play()} aria-label="Reproducir el video">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8.5 5.8v12.4a.6.6 0 0 0 .92.5l9.6-6.2a.6.6 0 0 0 0-1L9.42 5.3a.6.6 0 0 0-.92.5Z" /></svg>
              </button>
            )}
          </div>
        )}
        {aviso.medio && aviso.tipo === 'imagen' && (
          <div className="av-modal__medio"><img src={aviso.medio} alt={aviso.titulo} /></div>
        )}

        <div className="av-modal__pie">
          <img src={gysLogo} alt="Gestión y Servicios" />
          <div className="av-modal__acciones">
            {aviso.boton && (
              <a className="av-modal__btn" href={aviso.boton.enlace} {...(esExterno ? { target: '_blank', rel: 'noopener noreferrer' } : {})} onClick={esExterno ? undefined : onClose}>{aviso.boton.texto}</a>
            )}
            <button type="button" className="av-modal__cerrar" onClick={onClose}>Cerrar</button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
