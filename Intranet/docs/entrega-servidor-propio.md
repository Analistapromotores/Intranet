# Entrega para el servidor propio

Guía para quien sube los cambios a https://intranet.gestionyservicios.com.co/ (servidor propio con nginx y PostgreSQL).
Sustituye a lo que [despliegue.md](despliegue.md) cuenta sobre Railway; el resto de ese documento (puertos, seguridad
HTTP, diagnóstico) sigue valiendo.

## Qué cambió en esta entrega

- Correcciones en formularios: ya no devuelven error 500 con datos mal formados, y la firma debe ser un PNG real.
- Usuarios, cumpleaños y felicitaciones se guardan con bloqueo: dos personas a la vez ya no se pisan.
- El resumen diario de TI se reintenta si el envío falla (antes se daba por enviado).
- **Solicitudes en Google Sheets** en lugar de correo (opcional, ver abajo).
- `TRUST_PROXY` (por defecto 1 en producción) para contar bien las IP detrás de nginx.
- Avisos en el log al arrancar si falta alguna configuración importante de producción.

## 1. Construir y arrancar

```bash
npm ci
npm run build          # genera dist/
NODE_ENV=production node server/index.js
```

O con Docker, desde la raíz del repositorio: `docker build -t intranet .` y `docker run -p 3001:3001 --env-file .env intranet`.
Requiere Node 22. Mantén el proceso vivo con systemd o con `--restart unless-stopped`.

## 2. Variables de entorno

Plantilla completa en [.env.example](../.env.example). Las que importan en producción:

| Variable | Valor |
| --- | --- |
| `NODE_ENV` | `production` |
| `PORT` | puerto interno (3001 por defecto) |
| `DATABASE_URL` | cadena de conexión de PostgreSQL (`PGSSL=true` si la base exige SSL) |
| `SESSION_SECRET` | texto largo y aleatorio; sin él las sesiones se cierran en cada reinicio |
| `ADMIN_USER`, `ADMIN_PASSWORD` | administrador inicial (con clave propia, no `admin`) |
| `GESTOR_USER`, `GESTOR_PASSWORD`, `TI_USER`, `TI_PASSWORD` | usuarios iniciales de gestor y TI |
| `SITE_URL` | `https://intranet.gestionyservicios.com.co` |
| `TRUST_PROXY` | `1` (un solo nginx delante) |
| `SHEET_ID` y `GOOGLE_SERVICE_ACCOUNT_JSON` | registro de solicitudes en Sheets (sección 4) |
| `MAIL_MODE` | `produccion` (valor por defecto); `pruebas` desvía todo el correo a `EMAIL_PRUEBAS` |

Los usuarios iniciales se crean al arrancar únicamente si no existen. Si ya existen, cambiar la variable no cambia la clave:
se hace desde *Administración → Accesos y roles*.

## 3. nginx

```nginx
server {
  listen 443 ssl;
  server_name intranet.gestionyservicios.com.co;
  client_max_body_size 30m;            # noticias y cumpleaños suben imágenes (la app acepta hasta 25 MB)

  location / {
    proxy_pass http://127.0.0.1:3001;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
  }
}
```

Sin `X-Forwarded-For` todos los visitantes compartirían una IP y los límites de uso bloquearían a la oficina entera.

## 4. Correo y hojas de Google

El correo sale por **Gmail con una cuenta de servicio** (recomendado) o por **SMTP**:

- **Gmail:** `GMAIL_SERVICE_ACCOUNT_JSON` (o `GOOGLE_SERVICE_ACCOUNT_JSON`) con el JSON completo de la cuenta **en una sola línea**
  (`python3 -c "import json;print(json.dumps(json.load(open('clave.json'))))"`) y `GMAIL_SENDER` con el buzón del dominio que envía
  (por ejemplo `sistemas@gestionyservicios.com.co`). El administrador de Workspace debe autorizar la cuenta en
  Admin → Seguridad → Controles de API → Delegación en todo el dominio, con el ámbito `https://www.googleapis.com/auth/gmail.send`.
- **SMTP:** `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` y `MAIL_FROM`.
- Sin ninguno de los dos, el correo no sale: queda guardado como `.eml` en el sistema y la solicitud se registra igual.

Las hojas de Google (`SHEET_ID` para el registro de solicitudes y el libro de préstamos) las escribe la cuenta de `GOOGLE_SERVICE_ACCOUNT_JSON`
(o, si falta, la de `GMAIL_SERVICE_ACCOUNT_JSON`), que debe tener cada hoja compartida como Editor.

### A quién llega cada envío

Todo sale por correo (Gmail o SMTP). Si hay `SHEET_ID`, además se anota en la hoja.

| Envío | Correo a | Además |
| --- | --- | --- |
| Orden de Servicio e Informe de Ingreso (búsqueda de personal) | `EMAIL_PERSONAL` (por defecto `director@gestionyservicios.com.co`) | Hoja `SHEET_ID` |
| Ausentismo laboral e incapacidades y licencias | `EMAIL_INCAPACIDADES` (por defecto `director@gestionyservicios.com.co`), con el Excel y los anexos | Hoja `SHEET_ID` |
| Préstamo de equipos | `EMAIL_PRESTAMOS` (por defecto `activosfijos@gestionyservicios.com.co`) | **Siempre** una fila por elemento en la hoja de respuestas del formulario FT-GCO-02 (`SHEET_ID_PRESTAMOS`, `SHEET_GID_PRESTAMOS`) |
| Resumen diario de TI (soporte) | `EMAIL_TI` (por defecto `sistemas@gestionyservicios.com.co`) | Pestaña «Alertas TI» |
| Reserva de salas | Nadie: se ve en el calendario | — |

`MAIL_MODE` es `produccion` por defecto: los correos van a los destinatarios reales. Solo con `MAIL_MODE=pruebas` todo se desvía a `EMAIL_PRUEBAS`.

**Cuentas de Google.** Las hojas (`SHEET_ID`, libro de préstamos) y el correo pueden usar la misma cuenta de servicio
(`GOOGLE_SERVICE_ACCOUNT_JSON`) o cuentas distintas (`GOOGLE_SERVICE_ACCOUNT_JSON` para hojas y `GMAIL_SERVICE_ACCOUNT_JSON` para correo).
Cualquiera que escriba en una hoja debe tener esa hoja compartida como **Editor**: si el servidor usa `notificaciones@promotores-505913.iam.gserviceaccount.com`,
hay que compartir con ella tanto la hoja de préstamos como la de solicitudes; si no, el préstamo no llena la hoja (solo sale el correo).
La delegación en todo el dominio (`gmail.send`) debe estar autorizada para la cuenta que envía los correos.

**Anexos.** Ausentismo e incapacidades aceptan hasta 5 archivos (PDF, imagen, Word o Excel) y hasta 5 enlaces; no hay límite por archivo,
solo un total de 18 MB por envío (el máximo de un correo de Gmail). nginx debe permitir cuerpos de al menos 30 MB (`client_max_body_size 30m`).

## 5. Lista de comprobación tras subir

- [ ] `GET /api/health` responde `{"ok":true,"db":"postgres"}`.
- [ ] En el log de arranque no aparecen líneas `[config]` de advertencia.
- [ ] `/api/solicitudes/config` incluye `"canal":"hoja"` (o `"correo"` con `"smtp":true`).
- [ ] No se puede entrar con `admin`/`admin`.
- [ ] Registrar un préstamo de equipos de prueba: aparece la fila en la hoja (o llega el correo) y el estado cambia desde Gestión.
- [ ] Publicar una noticia con una imagen grande (unos 8 MB) funciona (si falla con 413, revisar `client_max_body_size`).
- [ ] Un gestor no ve *Panel de TI* ni *Accesos y roles*; TI no ve *Accesos y roles*.

## 6. Operación

- **Copias de seguridad de PostgreSQL** (por ejemplo `pg_dump` diario): usuarios, noticias, solicitudes y fotos viven ahí.
- Monitorear `/api/health`.
- Revisar el log de vez en cuando: `[hoja]`, `[correo]` y `[limite]` indican problemas de envío o abusos.
- Cambiar `SESSION_SECRET` y reiniciar cierra todas las sesiones.
- Si la clave de la cuenta de servicio se compartió por chat o correo, crear una nueva y borrar la anterior.
