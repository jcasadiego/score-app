# Contrato: formulario de precalificación (`score-sitio` → `api`)

Único punto de contacto entre `score-sitio` y este repo (ver `CLAUDE.md`
sección 7). Cualquier cambio de campos, tipos, límites o códigos de
respuesta se coordina con José **antes** de mergear.

> **Ruta vieja retirada (2026-11-17):** `POST /leads/precalificacion`, con
> el contrato anterior en español, se borró cuando `score-sitio` pasó a
> `POST /leads/prequalification` (score-sitio#7, en QA desde el 2026-11-17).

## Endpoint

```
POST {API_URL}/api/v1/leads/prequalification
Content-Type: application/json
```

- Público: sin autenticación ni cookies (`credentials: 'omit'`).
- Se llama **desde el navegador**: el origen del sitio debe estar en
  `CORS_ORIGINS` de la api en cada entorno (QA y producción).
- Límite: **5 envíos por minuto por IP**. Los envíos con errores de
  validación también cuentan.

## Request

| Campo         | Tipo   | Requerido | Reglas                                                                  |
| ------------- | ------ | --------- | ----------------------------------------------------------------------- |
| `name`        | string | sí        | 2–120 caracteres. Se recortan y colapsan los espacios.                  |
| `email`       | string | sí        | Email válido, máx. 254. Se guarda recortado y en minúsculas.            |
| `phone`       | string | no        | 7–20 caracteres: dígitos, espacios, `-`, `(`, `)` y `+` inicial.        |
| `family`      | string | sí        | Uno de `PROJECT`, `B2B`, `CATALOG`, `EVENT`.                            |
| `utmSource`   | string | no        | Máx. 200 caracteres. Se recortan y colapsan los espacios.               |
| `utmMedium`   | string | no        | Máx. 200 caracteres. Se recortan y colapsan los espacios.               |
| `utmCampaign` | string | no        | Máx. 200 caracteres. Se recortan y colapsan los espacios.               |
| `country`     | string | no        | País. Máx. 100 caracteres. Se recortan y colapsan los espacios.         |
| `projectName` | string | no        | Nombre del proyecto, empresa, catálogo o evento. Máx. 200.              |
| `projectRole` | string | no        | Rol de quien escribe en el proyecto (manager, socio…). Máx. 120.        |
| `links`       | string | no        | Enlaces del proyecto, texto libre. Máx. 1000.                           |
| `marketingConsent` | boolean | no   | Casilla opcional "recibir novedades". Sin enviar = `false`. La API guarda con él la versión del texto (`2026-11-28`): "Quiero recibir novedades de Music Finance Pro por email y WhatsApp (opcional)." Si el sitio cambia ese texto, se coordina para subir la versión. |

`country`, `projectName`, `projectRole`, `links` y `marketingConsent` se agregaron
el 2026-11-28 (aprobado por José y el cliente). Son opcionales en la API para
no romper envíos anteriores, aunque el sitio exija país y proyecto.

No se aceptan campos fuera de esta lista: si llega uno de más, la
respuesta es 400. Los campos opcionales que no tengan valor se **omiten**;
no se mandan como `""` (un teléfono vacío no pasa la validación).

```json
{
  "name": "Ana Pérez",
  "email": "ana@example.com",
  "phone": "+52 55 1234 5678",
  "family": "B2B",
  "utmSource": "instagram",
  "utmMedium": "social",
  "utmCampaign": "lanzamiento-2026",
  "country": "México",
  "projectName": "Sello Norte",
  "projectRole": "Socio",
  "links": "https://sellonorte.example",
  "marketingConsent": true
}
```

## Respuestas

**201 Created**: lead registrado.

```json
{ "id": "cmvvrjrnl0000pbu0f2n0vkol", "status": "NEW" }
```

Además, SCORE le envía al correo del lead una confirmación de que recibió su
solicitud, con un texto fijo, una sola vez por dirección cada 24 h y con un
cupo diario: el sitio no debe prometer que siempre llega.

No se devuelven los datos enviados, y la respuesta es la misma aunque el
email ya haya precalificado antes. El `id` es el que usarán después
Pagos y Diagnóstico.

Todos los errores son RFC 9457 (`application/problem+json`, ver
[errores.md](errores.md)). Esta ruta incluye además `message`, con el texto
de antes, para no romper el formulario: **está en desuso** y se quita cuando
el sitio lea `errors`.

**400 Bad Request**: faltan datos o están mal formados. Si los datos no
pasan la validación, `errors` trae cada campo con su motivo (y `message`, una
lista de textos). Si el body ni siquiera es JSON válido, no hay `errors` y
`message` es un solo texto. El sitio tiene que aceptar los dos casos.

```json
{
  "type": "urn:score:problem:validation-failed",
  "title": "Bad Request",
  "status": 400,
  "detail": "Los datos enviados no son válidos.",
  "instance": "/api/v1/leads/prequalification",
  "code": "VALIDATION_FAILED",
  "errors": [
    { "field": "email", "message": "email must be an email" }
  ],
  "message": ["email must be an email"]
}
```

**429 Too Many Requests**: se pasó el límite. Mostrar un aviso del tipo
"Intenta de nuevo en un minuto".

```json
{
  "type": "urn:score:problem:too-many-requests",
  "title": "Too Many Requests",
  "status": 429,
  "detail": "Too Many Requests",
  "instance": "/api/v1/leads/prequalification",
  "code": "TOO_MANY_REQUESTS",
  "message": "ThrottlerException: Too Many Requests"
}
```

**5xx**: error de la api. Mostrar un error genérico y permitir reintentar.

## Ejemplo (navegador)

```ts
const res = await fetch(`${API_URL}/api/v1/leads/prequalification`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(datos),
});
if (res.status === 201) {
  const { id } = await res.json();
} else if (res.status === 400) {
  const { errors } = await res.json(); // { field?, message }[] o ausente
} else if (res.status === 429) {
  // límite de envíos
}
```

Fuera de producción, el esquema también se puede ver en Swagger
(`/docs`, sección `leads`).
