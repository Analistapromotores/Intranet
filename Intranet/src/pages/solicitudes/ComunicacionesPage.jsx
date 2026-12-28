import { useState } from 'react'
import { EMPRESAS_COMUNICACIONES, empresasMarcadas, formatoFecha, hoyISO } from '../../../shared/solicitudes.js'
import FormWizard from './FormWizard.jsx'
import { useSolicitudForm } from './form.js'
import { FOTOS } from './brand.js'
import { AnexosEditor } from './anexos.jsx'
import { DigitsField, FormAside, PageHeader, Review, Section, TextArea, TextField } from './ui.jsx'
import { IconAlert, IconCheck, IconFileText } from './icons.jsx'
import './anexos.css'

const nuevo = () => ({
  empresas: [], empresaOtra: '', fechaSolicitud: hoyISO(), descripcion: '', pautas: '', copy: '', canales: '',
  solicitanteNombre: '', solicitanteDocumento: '', correo: '', areaSolicitante: '', nombreProyecto: '', fechaPublicacion: '',
  anexos: [], enlaces: [],
})

const LABELS = {
  empresas: 'Empresa', empresaOtra: 'Cuál empresa o área', fechaSolicitud: 'Fecha de solicitud', descripcion: 'Descripción del trabajo', pautas: 'Pautas de la marca', copy: 'Copy', canales: 'Canales y tácticas',
  solicitanteNombre: 'Solicitado por', solicitanteDocumento: 'Número de documento', correo: 'Correo electrónico', areaSolicitante: 'Área solicitante', nombreProyecto: 'Nombre del proyecto',
  fechaPublicacion: 'Fecha de publicación programada', anexos: 'Anexos', enlaces: 'Enlaces',
}

/* Solicitud de Comunicaciones (OT – Tráfico de comunicaciones): se envía a sistemas y al área de diseño gráfico. */
export default function ComunicacionesPage() {
  const [inicial] = useState(nuevo)
  const form = useSolicitudForm('comunicaciones', inicial, 'gys-borrador-comunicaciones')
  const d = form.datos
  const alternar = (k, on) => {
    form.set('empresas', on ? [...d.empresas, k] : d.empresas.filter((x) => x !== k))
    form.tocar('empresas')
  }

  const steps = [
    {
      id: 'empresa',
      title: 'Empresa y proyecto',
      campos: ['empresas', 'empresaOtra', 'fechaSolicitud', 'solicitanteNombre', 'solicitanteDocumento', 'correo', 'areaSolicitante', 'nombreProyecto', 'fechaPublicacion'],
      render: () => (
        <>
          <Section number="1" title="¿Para qué empresa es la solicitud?" description="Puedes marcar más de una.">
            <div className="sv-checks" id="f-empresas" tabIndex={-1}>
              {EMPRESAS_COMUNICACIONES.map(([k, label]) => (
                <label key={k} className={`sv-check ${d.empresas.includes(k) ? 'is-on' : ''}`}>
                  <input type="checkbox" checked={d.empresas.includes(k)} onChange={(e) => alternar(k, e.target.checked)} />
                  <span className="sv-check__box" aria-hidden="true"><IconCheck width={14} height={14} /></span>
                  {label}
                </label>
              ))}
            </div>
            {form.error('empresas') && <small className="sv-error" role="alert"><IconAlert width={14} height={14} /> {form.error('empresas')}</small>}
            {d.empresas.includes('otro') && (
              <div className="sv-grid" style={{ marginTop: 14 }}>
                <TextField form={form} path="empresaOtra" label="¿Cuál empresa o área?" required className="sv-col-2" />
              </div>
            )}
          </Section>
          <Section number="2" title="Quién solicita" description="Con tu documento y correo podrás consultar y completar la solicitud en «Mis solicitudes».">
            <div className="sv-grid">
              <TextField form={form} path="solicitanteNombre" label="Solicitado por" required autoComplete="name" />
              <DigitsField form={form} path="solicitanteDocumento" label="Número de documento" required />
              <TextField form={form} path="correo" label="Correo electrónico" type="email" required autoComplete="email" />
              <TextField form={form} path="areaSolicitante" label="Área solicitante" required />
              <TextField form={form} path="nombreProyecto" label="Nombre del proyecto" required className="sv-col-2" />
            </div>
          </Section>
          <Section number="3" title="Fechas" description="Pide con 3 a 5 días hábiles de anticipación (solicitudes urgentes). Los impresos necesitan más tiempo de producción.">
            <div className="sv-grid">
              <TextField form={form} path="fechaSolicitud" label="Fecha de solicitud" type="date" required />
              <TextField form={form} path="fechaPublicacion" label="Fecha de publicación programada" type="date" required hint="Cuando las piezas deben estar al aire o en circulación física." />
            </div>
          </Section>
        </>
      ),
    },
    {
      id: 'trabajo',
      title: 'El trabajo',
      campos: ['descripcion', 'pautas', 'copy', 'canales', 'anexos', 'enlaces'],
      render: () => (
        <>
          <Section number="4" title="Describe el trabajo a solicitar">
            <TextArea form={form} path="descripcion" label="¿En qué consiste el trabajo?" rows={4} maxLength={1500} required />
          </Section>
          <Section number="5" title="Pautas de la marca" description="Logotipos, palabras que no debemos usar, palabras que debemos incluir, información obligatoria…">
            <TextArea form={form} path="pautas" label="¿Qué pautas de la marca e información obligatoria debemos incluir?" rows={4} maxLength={1500} required />
          </Section>
          <Section number="6" title="Copy" description="El mensaje que se va a comunicar.">
            <TextArea form={form} path="copy" label="Copy (mensaje que se va a comunicar)" rows={6} maxLength={3000} required />
          </Section>
          <Section number="7" title="Canales y tácticas" description="Lista de productos finales que necesitas. Ej: piezas para redes sociales, flyers, souvenirs…">
            <TextArea form={form} path="canales" label="¿Qué canales y tácticas usaremos para comunicar el mensaje?" rows={4} maxLength={1500} required />
          </Section>
          <Section number="8" title="Archivos de apoyo" description="Logos, imágenes de referencia o textos (opcional).">
            <AnexosEditor
              anexos={d.anexos}
              enlaces={d.enlaces}
              onChange={({ anexos, enlaces }) => { form.set('anexos', anexos); form.set('enlaces', enlaces) }}
              error={form.errores.anexos}
              errorEnlaces={form.errores.enlaces}
            />
          </Section>
        </>
      ),
    },
  ]

  const review = (irA) => (
    <Review
      onEdit={irA}
      groups={[
        {
          title: 'Empresa y proyecto', step: 0,
          items: [
            ['Empresa', empresasMarcadas(d).join(', ')],
            ['Proyecto', d.nombreProyecto], ['Solicitado por', d.solicitanteNombre], ['Documento', d.solicitanteDocumento], ['Correo', d.correo], ['Área', d.areaSolicitante],
            ['Fecha de solicitud', formatoFecha(d.fechaSolicitud)], ['Publicación', formatoFecha(d.fechaPublicacion)],
          ],
        },
        {
          title: 'El trabajo', step: 1, wide: ['Trabajo', 'Pautas', 'Copy', 'Canales'],
          items: [['Trabajo', d.descripcion], ['Pautas', d.pautas], ['Copy', d.copy], ['Canales', d.canales], ['Anexos', `${d.anexos.length} archivo(s) · ${d.enlaces.length} enlace(s)`]],
        },
      ]}
    />
  )

  return (
    <div className="sv">
      <PageHeader
        crumbs={[['Solicitudes', '#solicitudes'], ['Comunicaciones']]}
        eyebrow="Comunicaciones"
        title="Solicitud de comunicaciones"
        lead="Pide piezas gráficas, publicaciones y apoyo de comunicaciones para tus proyectos. La solicitud llega a sistemas y al área de diseño gráfico."
        icon={IconFileText}
        tone="violet"
        photo={FOTOS.equipoBanner}
      />
      <div className="sv-wrap sv-page">
        <FormWizard form={form} steps={steps} labels={LABELS} review={review} correoSolicitante={(x) => x.correo} volverHref="#solicitudes" aside={<FormAside title="Antes de pedir" tips={['Tiempo mínimo: 3 a 5 días hábiles antes de publicar', 'El mensaje (copy) ya redactado', 'Logos o referencias, si las tienes']} photo={FOTOS.equipoOficina} note="Recibirás un número de solicitud para consultarla y añadir información después." />} />
      </div>
    </div>
  )
}
