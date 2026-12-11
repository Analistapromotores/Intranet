import { EMPRESAS, projects as todos } from '../data/projects.js'
import SectionTitle from './SectionTitle.jsx'
import { IconArrowRight, IconDownload, IconFolders } from './Icons.jsx'
import { temporadaActiva } from '../data/campanas.js'
import pajaritoFestivo from '../assets/inicio/pajarito-navideno.webp'
import castorFestivo from '../assets/infraestructura/castor-3d-navidad.webp'
import superheroeFestivo from '../assets/mediadores/superheroe-festivo.webp'
import parejaFestiva from '../assets/CORPOQUINDIO/pareja-festiva.webp'

/* En fin de año, cada proyecto con personaje saluda con su versión festiva desde la esquina de su tarjeta. */
const FESTIVOS = {
  promotores: { src: pajaritoFestivo, alt: 'Bella, la pajarita de Promotores, con gorro navideño, una bengala y una copa', w: 88, h: 99 },
  infraestructura: { src: castorFestivo, alt: 'El castor de Infraestructura con gorro navideño y una bengala', w: 70, h: 100 },
  mediadores: { src: superheroeFestivo, alt: 'El superhéroe de Mediadores con gorro festivo y capa de fuegos artificiales', w: 86, h: 100 },
  corpoquindio: { src: parejaFestiva, alt: 'Pareja de Quindío Emprendedor con gorros festivos y sombreros de acebo', w: 75, h: 100 },
}

const projects = todos.filter((p) => !p.oculto)

/* Los proyectos se agrupan por la empresa que los ejecuta. */
const grupos = EMPRESAS
  .map((e) => ({ ...e, proyectos: projects.filter((p) => p.empresa === e.id) }))
  .filter((g) => g.proyectos.length)

export default function ProjectsSection() {
  const fiestas = temporadaActiva()
  return (
    <section className="projects" id="proyectos" aria-labelledby="projects-title">
      <SectionTitle icon={IconFolders}>
        <span id="projects-title">Nuestros proyectos</span>
      </SectionTitle>

      {grupos.map((g) => (
        <div key={g.id} className="empresa" aria-labelledby={`empresa-${g.id}`}>
          <header className="empresa__head">
            <span className="empresa__logo"><img src={g.logo} alt="" /></span>
            <div>
              <h3 id={`empresa-${g.id}`} className="empresa__name">{g.name}</h3>
              <p className="empresa__desc">{g.desc}</p>
            </div>
          </header>

          <div className="projects__grid">
            {g.proyectos.map((p) => (
              <article key={p.id} className={`proj card${fiestas && FESTIVOS[p.id] ? ' proj--fiestas' : ''}`}>
                {fiestas && FESTIVOS[p.id] && (
                  <img className="proj__festivo" src={FESTIVOS[p.id].src} alt={FESTIVOS[p.id].alt} width={FESTIVOS[p.id].w} height={FESTIVOS[p.id].h} loading="lazy" />
                )}
                <div className="proj__head">
                  {p.logo ? (
                    <div className="proj__logo">
                      <img src={p.logo} alt={p.name} />
                    </div>
                  ) : (
                    <div className="proj__mono" style={{ background: p.color }}>
                      {p.monogram}
                    </div>
                  )}
                  <h4 className="proj__name">{p.name}</h4>
                </div>

                <p className="proj__desc">{p.desc}</p>

                <div className="proj__actions">
                  <a className="btn btn--primary" href={p.href || `#${p.id}`}>
                    Ver proyecto
                    <IconArrowRight width={16} height={16} />
                  </a>
                  <a className="btn btn--ghost" href={p.docsHref || `#${p.id}-formatos`}>
                    <IconDownload width={16} height={16} />
                    Descargar formatos
                  </a>
                </div>
              </article>
            ))}
          </div>
        </div>
      ))}
    </section>
  )
}
