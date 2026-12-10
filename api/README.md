# api (P4)

Base de datos, motor de cálculo de SCORE, CRM, pagos y bitácora de
auditoría. La consumen `apps/diagnostico` y `apps/panel` por HTTP. Ver
`../CLAUDE.md` para el contexto completo del monorepo.

Stack: NestJS 12 + TypeScript + Prisma 7 sobre PostgreSQL, con `pnpm` como
gestor de paquetes.

## Cómo correr en local

```bash
pnpm install
cp .env.example .env         # ajustar si hace falta
docker compose up -d         # levanta Postgres local
pnpm prisma migrate dev      # aplica el schema
pnpm prisma db seed          # crea el primer ADMIN (ADMIN_* en .env) y, fuera de producción, el cuestionario de prueba
pnpm start:dev                # http://localhost:3000
```

`GET /health` confirma que el servicio y la conexión a Postgres están
vivos (fuera del prefijo `/api` y del versionado, a propósito — es la
ruta que usa cualquier orquestador/healthcheck de infraestructura).
Responde `{ status, commit }`: `commit` es el SHA desplegado según
`RENDER_GIT_COMMIT` (null fuera de Render), y el workflow de despliegue lo
usa para confirmar que la versión nueva ya está arriba.

Con `NODE_ENV` en `development` o `test`, `GET /docs` sirve Swagger UI
con todos los endpoints documentados automáticamente — rutas, DTOs de
entrada (tipos, campos requeridos, tal como los valida
`class-validator`) y seguridad, sin decorar nada a mano por endpoint;
el plugin de compilación `@nestjs/swagger` (`nest-cli.json`) es lo que
genera esa documentación a partir del código en cada build. Tiene el
botón "Authorize" para pegar un JWT (de `POST /auth/login`) y probar
también las rutas protegidas. Con cualquier otro valor, `/docs` y
`/docs-json` devuelven 404 — no queda expuesto. `NODE_ENV` es obligatoria: sin
ella, la API no arranca.

En producción la API tampoco arranca sin `TRUST_PROXY_HOPS` (el número exacto
de proxies delante de ella; 0 si no hay ninguno) ni con un `CORS_ORIGINS` que
no sea una lista de orígenes `https` exactos. Esa lista lleva `apps/diagnostico`
y `score-sitio`, que llaman desde el navegador; el panel llama desde su servidor.

## Segundo factor del panel

Obligatorio para todos los usuarios de `apps/panel` (TOTP, RFC 6238):

1. `POST /auth/login` con la contraseña correcta devuelve `{ mfaToken, mfaStatus }`,
   un reto de 5 minutos que **no** abre sesión.
2. Si `mfaStatus` es `ENROLLMENT_REQUIRED`: `POST /auth/mfa/enrollment` entrega el
   secreto, y `POST /auth/mfa/enrollment/confirmation` lo activa, abre la sesión y
   devuelve 10 códigos de recuperación, que no se vuelven a mostrar.
3. Si es `CHALLENGE_REQUIRED`: `POST /auth/mfa/verification` con el código o
   `POST /auth/mfa/recovery` con uno de recuperación abren la sesión.

Cada código incorrecto cuenta para el bloqueo de 5 intentos (15 minutos), el
mismo de la contraseña. Al bloquearse, el dueño de la cuenta recibe un correo
(`ACCOUNT_LOCKED_NOTICE`) con el enlace a "¿Olvidaste tu contraseña?"; el login
responde igual que cualquier otro fallo y no espera ese envío. Una cuenta
desactivada no recibe el aviso.

Restablecer la contraseña deja el contador en 0 y levanta el bloqueo
(`ACCOUNT_UNLOCKED` en la bitácora), **salvo** que se haya rechazado un código de
MFA en los últimos 15 minutos (`users.last_failed_mfa_at`). Con esa regla el
restablecimiento nunca da más que esperar a que el bloqueo venza: quien controle
el buzón no puede alternar restablecer y probar códigos. En ese caso la
contraseña cambia igual y el bloqueo vence solo.

Quien pierda el
autenticador y los códigos necesita que **otro** ADMIN use
`PATCH /users/:id/reset-mfa`. Si el único ADMIN queda fuera, se restablece en la
base con acceso de operación, y se deja constancia del motivo.

`MFA_ENCRYPTION_KEY` es obligatoria en todo entorno. Perderla obliga a
restablecer el MFA de todos, pero se puede **rotar** sin afectar a nadie
(PF-57): cada secreto guarda el id de la llave que lo cifró (formato `v2`), la
API descifra también con `MFA_ENCRYPTION_PREVIOUS_KEYS` y al arrancar recifra
todo con la llave actual (`MfaKeyRotationService`, `MFA_SECRETS_REENCRYPTED` en
la bitácora, solo con cantidades). Los del formato `v1` pasan a `v2` en el primer
arranque. Procedimiento y el resto de los secretos:
`docs/infra/rotacion-secretos.md`.

## Scripts

- `pnpm start:dev` — servidor con recarga en caliente.
- `pnpm build` — compila a `dist/`.
- `pnpm lint` — ESLint + Prettier.
- `pnpm test` — pruebas unitarias.
- `pnpm test:e2e` — pruebas end-to-end (requieren Postgres corriendo).
- `pnpm prisma migrate dev` — aplica cambios de `prisma/schema.prisma`.
- `pnpm prisma studio` — explorador visual de la base de datos.
- `pnpm start:qa` — arranque de QA (ver abajo).

## Despliegue en Render (QA)

Definido en `../render.yaml` (Blueprint, instancias gratuitas). Node 22
(`NODE_VERSION` en Render; `engines` en `package.json`).

- **Build:** `pnpm install --frozen-lockfile --prod=false && pnpm build`, desde `api/`.
  `postinstall` genera el cliente de Prisma. `--prod=false` hace falta porque
  en Render `NODE_ENV=production` también rige en el build, y sin él pnpm salta
  las `devDependencies` (`prisma`, el CLI de Nest), que el build y la migración
  del arranque necesitan.
- **Arranque:** `sh scripts/start-qa.sh`. Aplica `prisma migrate deploy` con
  el rol de migraciones, crea o ajusta el rol de la API y sus permisos
  (`dist/scripts/db-app-role.js`), corre la siembra compilada con el rol de la
  API (`dist/prisma/seed.js`: primer Aprobador con `ADMIN_*` y cuestionario de
  prueba), quita `MIGRATION_DATABASE_URL` del entorno y levanta
  `dist/src/main` con `exec`. Si un paso falla, sale con código distinto de
  cero y Render conserva la versión anterior.
- **Solo con `APP_ENV=qa`:** con cualquier otro valor el script sale sin migrar
  ni sembrar. PROD no lo usa: allí migra un cron job aparte (PF-75).
- **Repetible:** la siembra no duplica el Aprobador (no toca su contraseña si
  ya existe) ni el cuestionario. Así se recarga la base gratuita cada 30 días.
  Busca al Aprobador por `ADMIN_EMAIL`: si se le cambia el correo en el panel,
  el siguiente arranque crea otro ADMIN. Cambiar también `ADMIN_EMAIL`.
- **`DATABASE_URL` y `MIGRATION_DATABASE_URL`:** URLs internas +
  `?sslmode=require&uselibpqcompat=true`. Sin `uselibpqcompat`, `pg` trata
  `require` como `verify-full` y rechaza el certificado autofirmado de la red
  interna de Render.
- **Health check:** `GET /health`.

Para simularlo en local: base vacía, `APP_ENV=qa` y
`pnpm build && pnpm start:qa`.

## Roles de la base (PF-58)

En QA y PROD la API no se conecta como dueña del esquema:

- **Rol de migraciones** (`MIGRATION_DATABASE_URL`, en Render el usuario de la
  base): dueño de las tablas. Solo lo usan `prisma migrate deploy`
  (`prisma.config.ts` lo prefiere a `DATABASE_URL`) y `scripts/db-app-role.ts`.
- **Rol de la API** (`DATABASE_URL`): sin DDL. Lee y escribe todas las tablas,
  salvo `audit_logs` y los historiales de solo inserción (`APPEND_ONLY_TABLES`:
  solo `SELECT` e `INSERT`) y `_prisma_migrations` (nada). Como no es dueño de
  nada ni pertenece a otro rol, no puede quitar los triggers.
- `scripts/db-app-role.ts` crea el rol con el usuario y la contraseña de
  `DATABASE_URL` (o los ajusta si ya existe) y rehace sus permisos desde cero.
  La contraseña viaja como verificador SCRAM-SHA-256, nunca en claro: debe ser
  ASCII imprimible, sin espacios. En producción exige `sslmode` en
  `MIGRATION_DATABASE_URL`.
  Es idempotente y corre después de cada migración: una tabla nueva queda con
  sus permisos. Rotar la contraseña = cambiar `DATABASE_URL` y volver a
  desplegar.
- Con `NODE_ENV=production`, la API comprueba su rol al arrancar
  (`assertLeastPrivilege`, `src/prisma/database-roles.ts`) y no arranca si
  puede alterar el esquema o la bitácora, o si le falta un permiso.
- En local, CI y e2e hay un solo rol, dueño de todo: el chequeo no corre.
  `test/database-roles.e2e-spec.ts` prueba los dos roles contra Postgres real.

## Estructura

- `src/bootstrap.ts` — configuración transversal de la app (helmet,
  CORS, `ValidationPipe`, filtro de errores, prefijo `/api` +
  versionado por URI, Swagger). La usan tanto `main.ts` como el e2e test,
  para que las pruebas ejerciten la misma configuración que producción.
- `src/config/` — validación de variables de entorno al boot (Zod) y
  parseo de `CORS_ORIGINS`.
- `src/common/` — `GlobalExceptionFilter`, forma de error única para
  toda la API: RFC 9457 (`application/problem+json`), catálogo en
  `docs/errores.md`. Un error que no
  es `HttpException` va al log y responde un 500 genérico.
- `src/prisma/` — `PrismaService` global, conecta vía driver adapter
  (`@prisma/adapter-pg`), requerido por Prisma 7.
- `src/scoring-engine/` — el motor de cálculo de SCORE queda detrás de
  `ScoringEnginePort` (`scoring-engine.port.ts`). Ningún módulo llama al motor
  directo, y la API nunca calcula por su cuenta.
  - `SCORING_ENGINE_DRIVER` elige el motor al arrancar. Cambiarlo es cambiar la
    variable y reiniciar, sin desplegar.
    - `disabled`: los cálculos quedan `PENDING`.
    - `stub`: `SimulatedScoringEngineAdapter`, determinístico, con la forma del
      brief (Potencial 0–100, Madurez 1–4, Confianza 0–1, D1–D8). Sus
      resultados quedan marcados como simulados.
    - `internal`: `InternalScoringEngineAdapter` (PF-97), el motor propio en
      TypeScript, portado de `score-next/experimental/nucleo_comun`. Calcula
      Madurez y Potencial (1–5, sin redondeo prematuro, con niveles), la
      renormalización de pesos cuando falta una dimensión, la doble cobertura
      (preguntas y peso), la Confianza E1–E5 y las alertas: reglas de
      coherencia, riesgo, desempeño, mejora y KO (sin topes), brecha entre
      ejes y cercanía a una frontera de nivel. Los pesos salen de la versión
      de reglas activa (PF-96), leídos con su número en una sola consulta; el
      resto (intervalos, umbrales, escala de evidencia, dimensiones críticas y
      reglas) es configuración experimental en `src/scoring-engine/internal/`.
      La entrada es `measurements` (PF-98); con varias opciones elegidas,
      promedia los puntos y toma la evidencia más débil. Según cómo se
      respondió (PF-106): la certeza topa la evidencia ("seguro" E3,
      "aproximado" E2), "No sé" factual no puntúa y aporta E1, la ausencia
      confirmada vale 1,00 con E3 y "No aplica" sale de la cobertura. Las
      reglas con condiciones `fact` leen los hechos de las preguntas (PF-107,
      `factsOf`): solo un Sí o un No llegan, con el nombre del campo de la
      metodología (`FACT_FIELDS`); "No sé" u omitido nunca cumplen. B2B (sin distinguir
      empresa o profesional, PF-26) y un cuestionario sin puntaje quedan
      `FAILED` con un mensaje propio (`ScoringInputError`). La salida no lleva
      pesos, umbrales ni contribuciones: la leen el panel, los flags y la IA
      del informe. A la IA no le llegan las marcas de la metodología ni la
      cobertura, y de las alertas solo el código y el tipo
      (`resultForAi`, `src/reports/report-dimensions.ts`). Equivalencia con la referencia en Python probada sobre sus
      14 casos ficticios (`test/scoring-reference/`; los fixtures se generan a
      mano con `generate_fixtures.py`, nunca en CI).
    - PF-26 cierra el motor con la metodología definitiva.
  - Con `APP_ENV=production` no se admiten `stub` ni `internal`. Con `NODE_ENV=production`,
    `APP_ENV` y `SCORING_ENGINE_DRIVER` son obligatorias.
  - El simulado registra y activa una versión de reglas simulada si no hay
    ninguna activa.
- `src/ai/` — servicio compartido de IA (PF-32). Sin rutas: lo usan otros
  módulos (Flags, Delivery) con `AiService.run(task)`.
  - **La tarea:** un prompt versionado del repo (`src/ai/prompts/`), los datos
    y un esquema zod de la respuesta. El módulo no sabe qué proveedor hay
    detrás.
  - **Proveedores** (`AiProviderAdapter`): `claude` (SDK oficial de
    Anthropic, salida estructurada), `gemini` (Google, `generateContent` por
    HTTPS sin SDK, salida JSON con `responseJsonSchema` y `store: false`,
    PF-117) y `stub` (ejemplo que cumple el esquema, sin costo). Agregar otro
    es escribir un adapter nuevo.
  - **Configuración:** `AI_PROVIDER`/`AI_MODEL` por defecto, y
    `AI_FLAGS_*`/`AI_REPORT_*` por uso. `disabled` apaga la IA.
    - Modelo por defecto según el proveedor: `claude-opus-5-5` (con el
      fallback del servidor si declina por seguridad) o
      `gemini-3.5-flash-lite`. `AI_MODEL` solo pasa a los usos con el
      proveedor general. El modelo lo fija el equipo por entorno.
    - Con `APP_ENV=production` no se admite `stub`.
    - Con `claude`, `ANTHROPIC_API_KEY` es obligatoria; con `gemini`,
      `GEMINI_API_KEY`.
    - Tope por hora (PF-119, OWASP LLM10): `AI_MAX_CALLS_PER_HOUR` cuenta en
      `ai_call_logs` las llamadas reales de alertas e informe de la última
      hora (vale con varias instancias). Al llegar, no se llama al proveedor:
      `call_limit`, registrado en `ai_call_logs` y sin bitácora (nada salió).
      Vacía = sin tope. Los e2e fuerzan `stub` y `simulated`.
  - **Seguridad:**
    - Los datos se minimizan antes de salir (`minimize.ts`): rechaza claves de
      contacto y enmascara correos, teléfonos y los textos de `redact`.
    - Van como JSON dentro de `<client_data>`, separados de las instrucciones,
      con reglas fijas contra la inyección (`prompt-envelope.ts`, OWASP LLM01).
    - La respuesta se valida con zod; si no cumple, `invalid_output` (LLM05).
  - **Resultado:** `run` nunca lanza por un fallo del proveedor; devuelve
    `ok: false` con el motivo (`disabled`, `timeout`, `rate_limited`,
    `provider_error`, `refused`, `invalid_output`).
  - **Registro:** cada llamada queda en `ai_call_logs` (proveedor, modelo,
    versión de prompt, tokens, costo aproximado de `pricing.ts`, duración,
    resultado), sin contenido, y como `AI_TASK_RUN` en la bitácora.
  - **Prueba:** `pnpm ai:test` corre una tarea de prueba con la
    configuración local (con `claude` gasta tokens reales).
- `src/flags/` — alertas para el revisor (PF-34). Nunca cambian el resultado
  ni las respuestas. En un caso aprobado no se pueden revisar, descartar ni
  reabrir (409 `REVIEW_APPROVED`) hasta que un Aprobador reabra el caso
  (PF-64); se bloquea la revisión antes que el flag, como al aprobar.
  - **Al terminar bien un cálculo**, en la misma transacción, se crean:
    - el flag de baja confianza (`ENGINE`), si la Confianza del motor queda
      bajo `FLAG_LOW_CONFIDENCE_THRESHOLD` (0.5);
    - el `FlagAnalysis` pendiente.
  - **Análisis con IA:** corre en segundo plano con el prompt versionado
    `flags.contradictions` (`src/ai/prompts/`).
    - Crea un flag `AI` por cada posible contradicción, con sus preguntas en
      `flag_questions` y su severidad.
    - Si la IA nota respuestas que intentan darle instrucciones, crea un flag
      aparte, para que quede rastro.
    - Si la IA nombra una pregunta que no es de la versión del diagnóstico, el
      análisis falla (`invalid_question`) y no crea ningún flag.
  - **Estado del análisis:** cero flags solo significa "sin alertas" si el
    análisis está `SUCCEEDED`. Al arrancar se retoman los pendientes. Con la IA
    desactivada, quedan pendientes.
  - **Rutas** (Revisor y Aprobador):
    - `GET /diagnostics/:id/flags?calculationId=` (por defecto, el cálculo
      vigente; trae el análisis y `openCount`).
    - `PATCH /flags/:id` (`REVIEWED`, `DISMISSED` con nota, u `OPEN` para
      reabrir).
    - `GET` y `POST /calculations/:id/flag-analysis`. El `POST` reintenta un
      fallido o crea el de un cálculo anterior a los flags: 202, 409 si ya
      terminó o sigue en curso, 503 con la IA desactivada.
    - `GET /diagnostics` trae en cada fila `openFlagCount`: los flags
      abiertos del cálculo vigente, en una sola consulta para toda la página.
- `src/reviews/` — revisión humana antes de cualquier entrega (PF-39). "Caso"
  es el texto de pantalla; la entidad es `Review`, una por diagnóstico, creada
  con su primer cálculo.
  - **Bandeja:** `GET /reviews?page&pageSize&assignment=unassigned|mine&status=`.
    Solo diagnósticos con un cálculo exitoso, paginada en la base, con los flags
    abiertos del cálculo vigente en una sola consulta. `unassigned` incluye los
    casos tomados por alguien desactivado. Bandeja y detalle traen `report`:
    `{ status, redeliveryPending }` del informe del caso, o `null` si no hay.
  - **Detalle:** `GET /reviews/:id` trae el estado, quién lo tiene, la
    aprobación vigente, el último intento de cálculo y `approvalBlockers` (lo
    que falta para aprobar). Responde con `ETag`.
  - **Tomar y liberar:** `PUT` y `DELETE /reviews/:id/assignment`. Con la fila
    bloqueada: dos tomas simultáneas dan una 200 y una 409. Si quien lo tiene
    está desactivado, otro puede tomarlo. Liberar uno ajeno es solo del
    Aprobador.
  - **Correcciones:** `POST /reviews/:id/corrections` (`answerId`, `text` u
    `optionIds`, `reason`), solo quien tiene el caso y sin aprobación vigente.
    `answer_corrections` es de solo inserción (trigger) y cada corrección lleva
    un número correlativo en su caso. La respuesta efectiva es la última
    corrección o, si no hay, la original; el motor recibe siempre las
    efectivas. `GET` lista cada corrección con el valor original.
  - **Recalcular:** por `POST /diagnostics/:id/calculations`. Al encolar, el
    cálculo guarda en `correctionSequence` la última corrección que incluye y
    anula la aprobación vigente (`RECALCULATED`). Anularla equivale a reabrir,
    así que en un caso aprobado solo recalcula el Aprobador (409
    `REVIEW_APPROVED` para el Revisor).
  - **Notas:** `GET` y `POST /reviews/:id/notes` (`body`, `dimension`
    opcional, texto libre hasta confirmar D1–D8).
  - **Aprobar:** `POST /reviews/:id/approval`, solo el Aprobador, haya tomado
    o no el caso. Exige que el último intento sea exitoso, que incluya la
    última corrección, que su análisis de IA haya terminado bien (o una
    excepción con `aiExceptionReason`), que no queden flags abiertos y, con
    `APP_ENV=production`, que no sea simulado. Si falta algo, 409 con la
    lista en `errors`. La aprobación queda atada a ese cálculo; a lo sumo una
    vigente por caso (índice único parcial) y solo se anula una vez (trigger).
  - **Reabrir:** `POST /reviews/:id/reopenings` con `reason`, solo el
    Aprobador. Si el caso tenía el informe aprobado o entregado, vuelve a
    borrador (`src/reports`). Si ya se había entregado, además se revocan los
    enlaces de descarga del cliente y el informe queda pendiente de entregar
    (`redeliveryPending` en `GET .../report`) hasta que se ponga al día, se
    apruebe y se entregue de nuevo. Recalcular hace lo mismo.
  - **Concurrencia:** corregir y aprobar exigen `If-Match` con el ETag
    (`"<version>"`): 428 si falta, 412 si el caso cambió. Tomar, liberar,
    corregir, aprobar, reabrir y encolar un cálculo suben la versión.
  - **Bitácora:** tomar, liberar, corregir, notas, aprobar, reabrir y la
    anulación por recálculo se registran en la misma transacción, sin
    valores, motivos ni texto de las notas. `REVIEW_APPROVED` lleva
    `correctedByIds` y `approverCorrected`: quién corrigió y quién aprobó
    (riesgo aceptado A.5.3, CLAUDE.md 5.3).
- `src/reports/` — informe del diagnóstico (PF-42): la IA redacta el
  borrador, una persona lo edita y un Aprobador lo aprueba. La IA nunca calcula
  ni cambia el puntaje. Después se entrega por correo con un enlace de descarga
  del PDF. Estados: `DRAFT` → `APPROVED` → `DELIVERED`. Rutas del panel bajo
  `/reviews/:reviewId/report`; la descarga del cliente, `POST /report-downloads`.
  - **Generar:** `POST /reviews/:id/report`, ambos roles, solo con la revisión
    aprobada (409 `REVIEW_NOT_APPROVED`) y una vez por caso (409
    `REPORT_ALREADY_EXISTS`). La IA (`AI_REPORT_*`, prompt `report.draft`)
    redacta Hallazgo, Implicación, Recomendación y Próximo paso por cada
    dimensión del cálculo aprobado, con las respuestas de ese cálculo y las
    notas del revisor. Nunca recibe nombre, correo ni teléfono del lead: su
    nombre se tacha si aparece en un texto libre o en una nota. La respuesta
    debe traer exactamente esas dimensiones; si no, o si la IA falla, 503
    `AI_TASK_FAILED` sin guardar nada (queda en `ai_call_logs`).
  - **Ver:** `GET /reviews/:id/report` con el texto vigente de cada sección y
    el ETag. `outdated: true` si la aprobación del caso con que se redactó ya
    no es la vigente.
  - **Editar y regenerar:** `PUT .../sections/:sectionId` con `body` (hasta
    4000), `POST .../sections/:sectionId/regenerations` (rehace una parte con
    las otras como contexto) y `POST .../regenerations` (todo el borrador con
    la aprobación vigente: así se pone al día uno desactualizado). Ambos roles,
    con `If-Match` (428/412 `REPORT_VERSION_MISMATCH`) y solo en borrador (409
    `REPORT_APPROVED`, o `REPORT_DELIVERED` si ya se entregó).
  - **Historial:** `GET .../sections/:sectionId/revisions`. Cada cambio es una
    fila de `report_section_revisions` (solo inserción, trigger) con su origen:
    `AI` con la llamada de `ai_call_logs`, o `HUMAN`; siempre con autor (quien
    editó o pidió la redacción) y fecha.
  - **Aprobar:** `POST /reviews/:id/report/approval`, solo el Aprobador, con
    `If-Match`. Exige que el caso siga aprobado con la misma aprobación del
    borrador (409 `REPORT_OUTDATED` si no). Guarda qué versión de cada sección
    se aprobó (`report_approval_revisions`). Reabrir o recalcular el caso anula
    la aprobación del informe con la misma causa y lo devuelve a borrador.
  - **Reabrir el informe:** `POST .../reopenings` con `reason`, solo el
    Aprobador, con `If-Match`. Devuelve a borrador un informe aprobado que
    todavía no se entregó, sin tocar la aprobación del caso: se corrige y se
    vuelve a aprobar sin regenerarlo. 409 `REPORT_NOT_APPROVED` en borrador y
    `REPORT_DELIVERED` si ya se entregó (un informe entregado no cambia).
  - **PDF** (`src/reports/pdf`): PDFKit con fuentes OFL y el logo en
    `assets/` (el despliegue debe incluir esa carpeta). No se guarda el
    archivo: se genera a pedido y es determinista (fechas internas = la de la
    aprobación), así que la misma versión aprobada da siempre los mismos bytes.
    La plantilla 1 (Noto Sans, solo texto) queda para las entregas que ya la
    usan. La 2, vigente, lleva la identidad de Music Finance (`docs/marca.md`):
    logo, Quicksand y Questrial, y barras grises al pie; tampoco muestra
    puntajes. Un test fija la huella de la plantilla 1. Para cambiarla
    se agrega una versión nueva en `TEMPLATES` y se sube
    `CURRENT_TEMPLATE_VERSION`, dejando las anteriores mientras tengan enlaces
    vigentes. `GET .../pdf` (ambos roles) muestra el PDF tal como está hoy.
    Ninguna de estas fuentes cubre escrituras como la china o la árabe: esos
    caracteres salen como recuadros.
  - **Entregar y reenviar:** `POST .../deliveries`, solo el Aprobador, con
    `If-Match`. Exige el informe aprobado (409 `REPORT_NOT_APPROVED`), el caso
    aprobado con la misma aprobación (409 `REVIEW_NOT_APPROVED` /
    `REPORT_OUTDATED`) y sin nada que hoy impediría aprobarlo (409
    `REPORT_DELIVERY_BLOCKED` con la lista en `errors`). Envía al lead un
    correo con el enlace de descarga, que vence en `REPORT_LINK_TTL_DAYS` (30),
    y deja el informe en `DELIVERED`. Llamarla de nuevo reenvía: enlace nuevo
    y el anterior revocado en la misma transacción (a lo sumo uno sin revocar
    por informe, índice único parcial). Si el informe ya se había entregado y
    volvió a borrador porque el caso cambió, la entrega nueva lleva un correo
    de "informe actualizado" y queda como `REPORT_REDELIVERED` (`updated: true`
    en la respuesta). Si el correo no sale, 503
    `REPORT_EMAIL_FAILED` y no queda nada marcado. Cada envío es una fila de
    `report_deliveries` (solo inserción): a qué nombre y correo, quién, cuándo,
    la plantilla y el SHA-256 del PDF. `GET .../deliveries` las lista con el
    estado del enlace y sus descargas.
  - **Descarga del cliente:** `POST /report-downloads` con `{ token }` en el
    cuerpo (nunca en la URL), pública y con límite de 10 por minuto. Del token
    solo se guarda el SHA-256. Responde el PDF con `Cache-Control: no-store` y
    `Content-Disposition: attachment`; 401 `INVALID_REPORT_LINK` con el mismo
    mensaje si el enlace es inválido, venció o fue revocado. El PDF se vuelve a
    generar desde la versión aprobada y solo se entrega si da la huella de la
    entrega (500 `REPORT_PDF_INTEGRITY_FAILED` si no). Cada descarga queda en
    `report_downloads` y en la bitácora con actor `END_CLIENT`. El enlace del
    correo apunta a `DIAGNOSTIC_URL/report#token=...`, pantalla de PF-44.
  - **Bitácora:** generar, regenerar, editar, aprobar, reabrir, entregar,
    reenviar, descargar y la anulación, en la misma transacción y sin texto
    del informe, motivo, correo del cliente ni token.
- `src/calculations/` — cálculos del motor (PF-24).
  - **Cuándo se calcula:** al enviar el diagnóstico, el `Calculation` pendiente
    se crea en la misma transacción y se procesa en segundo plano; el cliente
    no espera al motor.
  - **Reinicios:** al arrancar se retoman los pendientes y los que quedaron en
    `RUNNING` (se supone una sola instancia de la API).
  - **Qué se guarda:** cada cálculo queda aparte con entrada (respuestas por
    `code`/`value`), salida, versión de reglas, motor y estado. Nunca se
    sobrescribe.
  - **Último intento y vigente:** último intento = el más reciente. Cálculo
    vigente = el más reciente `SUCCEEDED`.
  - **Base de datos:** a lo sumo un cálculo `PENDING`/`RUNNING` por diagnóstico
    y una `RuleSetVersion` activa, ambos con índices únicos parciales.
  - **Rutas** (Revisor y Aprobador, matriz 5.3):
    - `POST /diagnostics/:id/calculations`: 202 con `Location`; 503 con el
      motor apagado; 409 si no está enviado o ya hay uno en curso.
    - `GET /diagnostics/:id/calculations`: historial, último intento primero.
    - `GET .../calculations/current` y `GET .../calculations/:calculationId`
      (el detalle trae lo enviado).
    - `GET /scoring-engine/status`.
  - **Privacidad:** las lecturas se auditan, y las respuestas nunca van a la
    bitácora ni a los logs. Si el motor falla, el panel ve un mensaje
    genérico.
- `src/common/app-throttler.guard.ts` — límite de peticiones. Cuenta por usuario
  si trae una sesión del panel vigente (firma y audiencia `panel-session`), por
  diagnóstico si trae una sesión de cliente final vigente, por la IP que informa
  el panel o `apps/diagnostico` en rutas sin sesión (`x-client-ip`, solo con
  `x-panel-secret` igual a `PANEL_API_SECRET` o `x-diagnostic-secret` igual a
  `DIAGNOSTIC_API_SECRET`), por la IP que pone la plataforma en
  `CLIENT_IP_HEADER` (en Render, `cf-connecting-ip`) y, si no, por IP de
  conexión. Un token vencido o de otra audiencia (el desafío MFA) cuenta por IP:
  quien tenga un token viejo de otro no le gasta los contadores. Contar proxies
  con `TRUST_PROXY_HOPS` no es estable en Render, y con una cadena más corta el
  cliente elegiría su IP (auditoría de seguridad, corrida 1). Cada contador es por ruta y vive en Postgres
  (`throttle_counters`, `src/common/postgres-throttler.storage.ts`), así que el
  límite se mantiene con varias instancias (PF-60). La clave es un HMAC con una
  llave derivada de `JWT_SECRET`: nunca guarda la IP en claro. Ventana fija;
  los vencidos se borran solos. `THROTTLE_STORAGE=memory` lo deja por proceso
  (los e2e).
- `src/password-policy/` — rechaza contraseñas filtradas al restablecerlas o
  activarlas (PF-60): lista local de contraseñas comunes de 12 o más
  caracteres (`assets/common-passwords.txt`, SecLists, MIT) y Pwned Passwords
  de Have I Been Pwned con k-anonimato (solo salen 5 caracteres del SHA-1; con
  relleno). Si HIBP no responde en 2 s, vale solo la lista. La siembra usa solo
  la lista. `BREACHED_PASSWORDS_PROVIDER=local` evita la red (los e2e).
- `src/audit/` — bitácora de auditoría (requisito duro). Cada evento
  guarda actor tipado (`PANEL_USER` / `END_CLIENT` / `SYSTEM` + id
  cuando aplica), acción, entidad afectada por referencia (tipo + id,
  sin llave foránea) y un detalle libre en `data` (tabla `audit_logs`). El
  `AuditInterceptor` registra toda request exitosa que cambia datos, con la
  acción, la entidad y los campos que declara su `@AuditRoute()`; el actor sale
  de `request.user` (JWT de panel) o `request.accessLink` (sesión del cliente final).
  `auditFailures` registra los intentos fallidos o denegados, sin guardar el
  body. Un evento crítico se registra desde su servicio, pasando el `tx` a
  `AuditService.record(...)`, para que ambos se confirmen o se reviertan juntos.
  La base rechaza `UPDATE`, `DELETE` y `TRUNCATE` sobre `audit_logs`.
- `src/questionnaire/` — versiones del cuestionario por familia (PF-12):
  `QuestionnaireVersion` → `Question` → `AnswerOption`. Un borrador (`DRAFT`,
  a lo sumo uno por familia) se edita; una versión publicada es inmutable, y un
  trigger lo garantiza también en la base. `code` (pregunta) y `value` (opción)
  son estables entre versiones. Rutas en `/questionnaire-versions`: ver, Revisor y
  Aprobador; crear el borrador, editar preguntas, reordenarlas y publicar, solo
  Aprobador. Crear y editar reciben la pregunta completa con sus opciones, en una
  sola operación. Publicar valida que el borrador esté completo y, si no, responde
  409 con la lista de lo que falta. Un borrador nuevo copia la última versión
  publicada que no sea de prueba o, con `sourceVersionId`, clona esa versión
  publicada de la familia aunque sea de prueba (y hereda `isSample`, PF-121).
  `DELETE /questionnaire-versions/:id` descarta un borrador con sus preguntas;
  una versión publicada responde 409.
  - **Puntaje (PF-98):** una pregunta de selección puede tener dimensión (sin
    dimensión es informativa) y sumar a Madurez, Potencial o los dos
    (`question_axes`); cada opción, puntos 1–5 por eje (`answer_option_scores`)
    y evidencia E1–E5. El texto libre siempre es informativo. Al guardar se
    exige coherencia (400); al publicar, que esté completo y que toda dimensión
    con peso en la versión activa (PF-96) tenga una pregunta en ese eje, en cada
    perfil de la familia (422 `QUESTIONNAIRE_SCORING_INCOMPLETE`). CHECK y
    triggers en la base, también la inmutabilidad al publicar. Es metodología
    confidencial: `QUESTION_SELECT`, que usa `apps/diagnostico`, no lo trae;
    solo el editor del panel (`QUESTION_EDITOR_SELECT`).
  - **Certeza, "No sé" y "No aplica" (PF-106):** la pregunta puntuable dice qué
    ofrece (`asksCertainty`, `allowsUnknown`, `allowsNotApplicable`; fijas al
    publicar), y la respuesta y la corrección guardan `kind` (`ANSWERED`,
    `UNKNOWN_FACT`, `CONFIRMED_ABSENCE`, `NOT_APPLICABLE`) y `certainty`
    (`SURE`, `APPROXIMATE`), como los estados de la entrevista de referencia
    del cliente. La API responde 422 `ANSWER_STATE_INVALID` si la pregunta no
    lo admite o falta la certeza, y triggers lo garantizan en la base. La app
    ve las tres banderas, nunca lo que vale cada estado.
  - **Hechos (PF-107):** la pregunta puntuable puede recoger un hecho que leen
    las reglas KO/COH (`factCode`, catálogo cerrado `FactCode`, y `factPrompt`,
    el texto de su subpregunta Sí / No / No sé), como los
    `campos_factuales_extra` de los bancos del cliente. Uno como máximo por
    pregunta, fijo al publicar; el mismo hecho puede estar en dos preguntas. La
    respuesta y la corrección guardan `fact` (`YES`, `NO`, `UNKNOWN`; vacío =
    omitido) solo con `kind` `ANSWERED` (422 `FACT_NOT_ALLOWED`, y CHECK y
    triggers en la base). La app ve solo `factPrompt`, nunca el código.
  - Al calcular, `buildScoringInput` (`src/calculations/calculation-input.ts`)
    agrega a la entrada del motor `measurements`: por cada pregunta puntuable,
    su dimensión, ejes, el estado y la certeza efectivos (`kind` `null` si no
    se respondió) y las opciones elegidas con sus puntos y evidencia. Queda
    guardado en `Calculation.input`.
- `prisma/sample-questionnaire.ts` — cuestionario de **prueba** (5-6 preguntas
  informativas por familia, con `isSample` y el prefijo `[Prueba]`), más las
  puntuables de `prisma/sample-scoring-bank.ts`: los bancos experimentales de
  la transferencia técnica (código = id del banco en minúsculas), con cinco
  niveles genéricos de 1 a 5 puntos y evidencia E3. En Proyecto, `revenue_plan`
  acepta voz, para probar la grabación y la transcripción en QA (PF-120). Una
  versión de prueba que no está al día (sin puntaje, PF-98, o sin la pregunta con
  voz) queda, y se publica otra encima: QA la recibe al siguiente despliegue. Lo carga `pnpm prisma db
  seed` solo con `APP_ENV` en `development` o `qa` (o sin `APP_ENV` y con
  `NODE_ENV=development`); es idempotente. Para reemplazarlo, se publica el
  cuestionario oficial como una versión nueva.
- `src/rules/` — versiones de las reglas del motor: hoy, sus pesos (PF-96).
  Catálogo fijo en `rule-set-catalog.ts` (5 perfiles × 10 dimensiones × 2 ejes
  = 100 pesos), un peso por fila en `rule_set_weights`. Rutas en
  `/rule-set-versions`: ver, Revisor y Aprobador; crear el borrador (copia los
  pesos de la activa), reemplazar sus pesos (`PUT /:number/weights`),
  descartarlo y activarlo, solo Aprobador. Se guarda incompleto; activar exige
  los 100 pesos, enteros de 0 a 100, y que cada perfil y eje sume 100 (si no,
  422 con el detalle), y retira la activa en la misma transacción. Una versión
  activa o retirada no cambia (trigger). Activar no recalcula: cada cálculo
  guarda su versión. El adapter simulado activa una versión sin pesos a nombre
  del sistema si no hay ninguna activa.
- `prisma/sample-rule-set.ts` — pesos de **ejemplo** (los experimentales de la
  transferencia técnica, `isSample`). Los carga el seed con las mismas
  condiciones que el cuestionario de prueba y los activa; si ya existió una
  versión de ejemplo, no hace nada.
- `POST /auth/refresh` renueva el JWT de una sesión en uso. El token conserva
  `authAt` (momento del login) y nunca vence después de
  `authAt + JWT_MAX_SESSION_SECONDS`. No hay refresh tokens: `JwtStrategy`
  valida sesión, cuenta y `sessionVersion` en cada petición.
- `POST /auth/logout` borra la fila de `UserSession` que nombra el JWT (`sid`):
  ese token, y los renovados a partir de él, dejan de valer de inmediato. Cada
  usuario tiene una sola sesión, en un solo dispositivo: un login nuevo reemplaza
  la anterior. `GET /auth/session` responde 204 si el token sigue valiendo, sin
  efectos.
- `src/users/` + `src/auth/` — login JWT y guards de roles para
  `apps/panel`. `UsersController` (`/users`) es el CRUD interno de
  cuentas (`name`, `email`, `active`) — sin autoservicio, lo administra el
  propio equipo y exige estar ya autenticado como Aprobador. `active: false`
  revoca el acceso de inmediato (login y JWT ya emitidos), sin borrar el
  usuario ni su historial. Nadie define ni conoce la contraseña de otra
  persona (PF-59): `POST /users` no recibe `password`; la cuenta nace con una
  contraseña aleatoria que no se guarda en ningún lado y `passwordSetAt: null`,
  y su dueño recibe un enlace de un solo uso (72 h) para definirla en
  `/reset-password` antes de configurar el MFA. `POST /users/:id/password-reset`
  (Aprobador, nunca sobre uno mismo ni sobre una cuenta desactivada) invalida la
  contraseña vigente, cierra sus sesiones y le manda un enlace nuevo; también
  sirve para reenviar el de activación. `PATCH /users/:id/reset-mfa` hace lo
  mismo además de quitar el MFA. Las tres respuestas traen `linkSent`: si el
  correo falló, el panel lo avisa. Cambiarle el correo a una cuenta invalida sus
  enlaces de recuperación pendientes, cierra sus sesiones, registra
  `USER_EMAIL_CHANGED` (sin correos) y avisa al correo anterior sin decir cuál
  es el nuevo. El login rechaza una cuenta con
  `passwordSetAt` nulo. Cambiar la contraseña cierra todas las sesiones
  abiertas: el JWT lleva `ver` (`User.sessionVersion`), y `JwtStrategy`
  rechaza los tokens de una versión anterior. Los enlaces salen de
  `PasswordLinkService` (`src/password-reset/password-link.service.ts`). `GET /users` está paginado en el servidor
  (`?page=1&pageSize=20&search=`, máx. 100 por página) y devuelve
  `{ data, total, page, pageSize }`: página y conteo salen de una sola
  transacción, y la búsqueda (`search`, por nombre o email, sin distinguir
  mayúsculas) se resuelve en la consulta. Los DTOs normalizan espacios y
  limitan `name` a 120 y `email` a 254 caracteres. `prisma/seed.ts` (`pnpm prisma db seed`) crea
  el primer ADMIN a partir de `ADMIN_EMAIL`/`ADMIN_PASSWORD`/
  `ADMIN_NAME`, porque sin un usuario ya autenticado no se puede llegar
  a `POST /users`. `User.role` es `ADMIN` (Aprobador) o `REVIEWER` (Revisor), sin
  valor por defecto; la matriz está en `CLAUDE.md`, sección 5.3. Cambiarlo
  cierra las sesiones del usuario y queda como `USER_ROLE_CHANGED`. Siempre
  debe quedar un Aprobador activo: si no, 409.
- `src/password-reset/` — recuperación de contraseña de
  `apps/panel`, rutas públicas: `POST /auth/password-reset/request`
  (`{ email }`, 3/min por IP) responde siempre el mismo mensaje y hace
  el trabajo en segundo plano (misma respuesta y mismo tiempo exista o
  no el correo). Además, a lo sumo 3 pedidos por usuario y por hora, contados en
  la bitácora bajo un candado por usuario: desde el cuarto no se envía nada ni
  se reemplaza el enlace, y queda `PASSWORD_RESET_LIMITED` (igual que la
  recuperación del enlace del diagnóstico). Si el usuario existe y está activo, crea un token
  aleatorio de un solo uso que vence en 1 hora, borra los pendientes
  anteriores y manda el enlace `PANEL_URL/reset-password?token=`
  por `MailService`. En la base solo queda el SHA-256 del token
  (`PasswordResetToken`). `POST /auth/password-reset/confirm`
  (`{ token, password }`, 5/min por IP) responde 204, o 400 con un único
  mensaje para enlace inválido, usado o vencido. La misma confirmación activa
  una cuenta nueva o restablecida por un Aprobador (`passwordSetAt`), y levanta
  el bloqueo por intentos fallidos si no hubo códigos de MFA rechazados hace
  poco (ver "Segundo factor del panel"). La bitácora guarda la
  solicitud y el cambio sin token ni email en claro.
- `src/diagnostics/` — diagnósticos del cliente final (PF-16). Un
  `Diagnostic` por lead, que apunta a la última versión publicada de su
  familia (un trigger exige que esté publicada); la familia sale de la
  versión. Respuestas en `Answer` (texto libre) y `AnswerSelection`
  (opciones), con FK compuestas que garantizan en la base que la pregunta
  sea de la versión y la opción de la pregunta. Enlaces externos en
  `ExternalLink` (Spotify, YouTube, Instagram, TikTok y sitio web; solo
  https y dominios permitidos). Estados `ACTIVE` → `IN_PROGRESS` →
  `COMPLETED`; `ABANDONED` se calcula (7 días sin actividad) y no se guarda.
  - **Enlace sin contraseña** (`AccessLink`): token opaco de 256 bits del
    que solo se guarda el SHA-256; vence en `ACCESS_LINK_TTL_DAYS` (30) y
    sirve varias veces. Va en el fragmento de la URL,
    `DIAGNOSTIC_URL/access#token=`, para que no llegue a los logs de
    `apps/diagnostico`. `POST /diagnostic-sessions` (`{ token }`, 10/min
    por IP) lo canjea por una sesión JWT de 12 h firmada con
    `ACCESS_LINK_JWT_SECRET`, que nombra al enlace: `AccessLinkGuard` revisa
    en cada petición que siga vigente, así que revocarlo corta la sesión.
    Canjear un enlace revoca los emitidos antes que él. Si el diagnóstico ya se
    envió, un enlace no vencido responde 409 `DIAGNOSTIC_COMPLETED` en vez de
    401, para que el cliente sepa que ya terminó.
  - **Cliente** (sesión): `GET /diagnostic-sessions/current` (cuestionario,
    respuestas, enlaces y progreso), `PUT`/`DELETE
    current/answers/:questionId` (`{ text }` o `{ optionIds }`),
    `PUT`/`DELETE current/external-links/:platform` (`{ url }`) y
    `POST current/submission` (201; 409 con las obligatorias que faltan).
    Enviar revoca sus enlaces y dispara `notifyDiagnosticCompleted`.
  - **Panel**: `GET /diagnostics` (paginado; `status` incluye `ABANDONED`,
    `family`, `search` por nombre o email del lead) y `GET /diagnostics/:id`,
    para Revisor y Aprobador, auditados como lecturas. El detalle trae el
    `id` de cada respuesta, que el panel usa para corregir (PF-40); la app
    del cliente no lo recibe. `POST /diagnostics`
    (`{ leadId, reason }`, solo Aprobador: generar sin pago lleva motivo)
    deja `activationType: WITHOUT_PAYMENT` y responde 201 con `Location` y el enlace una sola vez; `POST
    /diagnostics/:id/access-links` (Revisor y Aprobador) revoca los vigentes
    y envía uno nuevo. Si el correo falla, la operación queda hecha y la
    respuesta trae `emailSent: false` para copiar el enlace.
  - **Voz** (PF-86, `answer-recordings.service.ts`): las preguntas
    `FREE_TEXT` con `allowsVoice` aceptan una grabación por respuesta. El
    cliente acepta antes el uso de su voz con `POST current/voice-consent`
    (`{ version }`, de `VOICE_CONSENT_VERSIONS`; sin eso, 409
    `VOICE_CONSENT_REQUIRED`). `PUT current/answers/:questionId/recording`
    (multipart: archivo `audio` y `durationMs`; 20/min) crea o reemplaza;
    el tipo se comprueba por el contenido (WebM/Opus o MP4/AAC, si no 415) y
    el límite es 5 MB (413) y 3 minutos declarados. La voz sola cuenta como
    respuesta; vaciar el texto la deja solo con voz, y borrar la voz sin texto
    (`DELETE .../recording`) la deja sin responder. Borrar la respuesta borra
    también la grabación. El objeto se sube antes de la transacción y se borra
    si falla; el que se reemplaza o borra se elimina tras el commit (si falla,
    queda huérfano para PF-90). `GET .../recording` da al cliente una URL
    firmada para escuchar la suya (auditado como `END_CLIENT`), y `GET /diagnostics/:id/answers/:questionId/recording`
    al panel (ambos roles, auditado `ANSWER_RECORDING_PLAYED`). La clave del
    objeto solo sale dentro de esa URL firmada, nunca en la vista de la
    respuesta ni en la bitácora.
  - **Transcripción** (PF-88, `src/transcription`): cada grabación nueva o
    reemplazada deja una transcripción `PENDING` en la misma transacción
    (reemplazar descarta el texto anterior; borrar la grabación la borra en
    cascada). Un procesador en segundo plano (aviso tras subir y pasada cada
    `TRANSCRIPTION_INTERVAL_MS`) la reserva 10 minutos con `SKIP LOCKED`,
    descarga el audio y llama al proveedor fuera de la transacción; si el
    audio cambió mientras tanto, descarta el resultado. Reintenta los errores
    temporales (1 min, 5 min, 30 min, 2 h; 5 intentos) y al final queda
    `FAILED`. Proveedor por `TRANSCRIPTION_PROVIDER`: `simulated` (texto fijo,
    por defecto en desarrollo), `disabled` (por defecto en servidores: las
    pendientes esperan), `openai` (`gpt-4o-mini-transcribe`, español fijo;
    sin activar hasta el DPA) o `gemini` (PF-118: `gemini-3.5-flash-lite`,
    el audio dentro de la petición, `audio/mp4` de Safari enviado como
    `audio/m4a`, instrucción fija de transcripción literal y `store: false`;
    un audio sin palabras es `INVALID_AUDIO`). `TRANSCRIPTION_MODEL` vacío =
    el modelo del proveedor. Prueba manual con un audio propio:
    `pnpm transcription:test <archivo>`. Cada llamada al proveedor queda en
    `ai_call_logs` (uso `transcription`, solo metadatos), y
    `TRANSCRIPTION_MAX_CALLS_PER_HOUR` frena la bandeja antes de reservar:
    la pendiente espera sin sumar un intento (PF-119). El detalle del diagnóstico del panel trae
    `answer.recording.transcription` (estado, texto, intentos, proveedor,
    error); la app del cliente no. `POST
    /diagnostics/:id/answers/:questionId/transcription/retry` (ambos roles,
    202) vuelve a poner en cola una fallida (409 `TRANSCRIPTION_NOT_FAILED`
    si no lo está), y `GET /transcription/status` dice qué proveedor está
    activo. Las alertas y el borrador del informe reciben las completadas en
    `voiceTranscripts`, por `code`, marcadas `automatic_transcription`: no
    reemplazan la respuesta escrita y viajan como dato no confiable.
  - **Conservación** (PF-90, `voice-retention.service.ts`): cada
    `VOICE_RETENTION_INTERVAL_MS` (6 horas, y al arrancar) borra del bucket el
    audio a los 90 días de la primera entrega del informe, o de la última
    actividad si el diagnóstico quedó sin enviar; un caso enviado sin informe
    entregado lo conserva. La grabación queda con `audioDeletedAt` (registro y
    transcripción se conservan, lo pendiente pasa a `FAILED` con
    `AUDIO_DELETED`) y `VOICE_AUDIO_DELETED` en la bitácora, una sola vez.
    Escucharla responde 410 `RECORDING_AUDIO_DELETED`, y reintentar su
    transcripción, 409 `TRANSCRIPTION_AUDIO_DELETED`. Si el cliente vuelve a
    grabar, el audio nuevo vale. También borra los objetos de `voice/` sin
    grabación con audio que tengan más de 24 horas (`VOICE_ORPHANS_DELETED`,
    solo la cantidad). Primero borra el objeto y después marca: un fallo se
    reintenta en la siguiente pasada. Respaldo en el bucket: regla de ciclo de
    vida a 365 días (`docs/infra/almacenamiento.md`).
  - **Datos de mercado** (PF-114, `src/market-data`): contraste para el
    panel, detrás de `MarketDataAdapter` (`MARKET_DATA_DRIVER`: `disabled`,
    por defecto, o `fake`, ficticio y determinista; Chartmetric con PF-115).
    `GET /diagnostics/:id/market-data` devuelve la instantánea guardada sin
    consultar al proveedor (`{ enabled: false }` si está desactivado), y
    `POST .../market-data/refresh` (ambos roles) consulta y la reemplaza:
    solo con el diagnóstico enviado, con un id de Spotify o YouTube sacado de
    sus enlaces y sin la revisión aprobada (409 `MARKET_DATA_FROZEN`). Una
    consulta en curso por caso y una cada 10 minutos (429 con
    `Retry-After`); un fallo del proveedor da 502/503 y conserva la anterior.
    Cada consulta queda en `market_data_requests`. Nada de esto llega al
    motor, a las alertas ni a la IA del informe.
  - **Recuperación** (pública): `POST /access-link-recoveries` (`{ email }`)
    responde siempre 202 y envía en segundo plano un enlace nuevo para el
    diagnóstico sin completar más reciente de ese correo, sin revocar el
    anterior. 3/min por IP y 3/hora por correo destino.
  - La bitácora registra cada acción con su actor (`END_CLIENT` = id del
    diagnóstico) y el `accessLinkId` usado, sin el token, el motivo ni las
    respuestas. Como el panel puede copiar el enlace del cliente, ese id
    rastrea cada cambio hasta quién emitió el enlace (`ACCESS_LINK_ISSUED`).
- `src/payments/` — pagos registrados a mano (PF-51), sin pasarela,
  comprobantes, precios ni conversión. Todo es solo del Aprobador.
  `Payment` con monto `DECIMAL(14,2)` (string con 2 decimales en el JSON),
  moneda `USD`/`VES`, método, referencia y fecha del pago (no futura).
  Estados `PENDING` → `CONFIRMED` o `VOIDED` (con motivo); un confirmado no se
  toca. La base garantiza un pendiente por lead y la referencia única por
  método sin contar anulados (índices parciales), y que cada estado lleve sus
  datos (`CHECK`).
  - `POST /payments` (201, `Location`, `ETag`), `GET /payments` (paginado;
    filtros `status`, `method`, `currency`, `leadId`, `paidFrom`, `paidTo`) y
    `GET /payments/:id` (`ETag` = versión; cada pago trae también `version`,
    para confirmar o anular desde el listado).
  - `POST /payments/:id/confirmation` y `POST /payments/:id/voiding`
    (`{ reason }`), con `If-Match` (428 si falta, 412 si cambió, 409 si ya no
    está pendiente). Confirmar no crea el diagnóstico.
  - `GET /leads/:id/payment-summary`: total confirmado por moneda (no se
    suman entre sí), pago pendiente y diagnóstico. Su `ETag` es la cantidad de
    pagos confirmados. `POST /leads/:id/diagnostic-activation` con ese
    `If-Match` crea el diagnóstico (`activationType: PAID`, sin motivo, con
    quién lo activó), emite el enlace y pasa el lead a `CONVERTED` en una
    transacción; el correo sale después (`emailSent`). 409
    `NO_CONFIRMED_PAYMENT` sin pagos confirmados, 412 si se confirmó otro
    desde que se leyó el resumen. Un pago tardío (lead con diagnóstico sin
    pago) se registra y confirma igual.
  - La bitácora guarda quién registró, confirmó, anuló o activó y el cambio de
    estado; nunca el monto, la referencia ni el motivo.
- `src/leads/` — `POST /api/v1/leads/prequalification`, el endpoint
  público (sin auth, 5 envíos/min por IP) que llama el formulario de
  precalificación de `score-sitio` desde el navegador. Registra un
  `Lead` en estado `NEW` con la familia ya elegida y los UTM; responde
  solo `{ id, status }`. A la bitácora solo va `family`: ni los datos
  personales (`name`, `email`, `phone`) ni los UTM, que son texto libre de
  cualquiera (`@AuditRoute()` solo guarda lo declarado). Nombre y UTM se
  guardan sin saltos de línea ni espacios repetidos.
  Es un contrato con otro repo: está en
  [`docs/contrato-precalificacion.md`](docs/contrato-precalificacion.md),
  y cambiarlo se coordina con José. Para `apps/panel` (JWT + ADMIN):
  `GET /leads` (paginado, filtros `family`/`status`/`crmSyncStatus` y
  búsqueda `search` por nombre/email, en la base; más recientes primero) y
  `GET /leads/:id` (con `diagnostic: { id } | null`, para que el panel
  ofrezca abrirlo). Los dos traen `crmSyncStatus` (`SYNCED`, `PENDING`,
  `FAILED` o `null` sin envíos), calculado en una consulta por página. El
  estado (`NEW`/`CONVERTED`) lo cambia SCORE al activar el diagnóstico: desde
  PF-80 no se edita a mano, el seguimiento comercial vive en el CRM.
- `src/storage/` — almacenamiento de objetos para los audios de voz (PF-85).
  Puerto `StoragePort` con el adaptador elegido por `STORAGE_DRIVER`:
  `memory` (desarrollo y tests, vacío = memory), `s3` (bucket privado de
  Cloudflare R2, `docs/infra/almacenamiento.md`) o `disabled`. Los módulos usan
  `StorageService`, que solo acepta claves de `newObjectKey` (`voice/<uuid>`,
  sin datos personales) y firma URLs de lectura de
  `STORAGE_SIGNED_URL_TTL_SECONDS` (máx. 15 minutos) con tipo y disposición
  forzados. Un fallo llega como `StorageError` (`unavailable` → 503,
  `not_found` → 404, con `storageHttpError`) y el log solo lleva el nombre del
  error. `deleteQuietly` borra sin lanzar lo que ya no apunta ningún registro.
  - **Prueba:** `pnpm storage:test` guarda, lee, firma, descarga y borra un
    objeto de prueba con la configuración de `.env`, y con `s3` comprueba que
    el bucket rechaza el acceso sin firma. No necesita Postgres.
- `src/crm/` — sincronización SCORE → CRM, en una sola dirección (PF-80).
  Puerto `CrmAdapter` (`crm.port.ts`) con el adaptador elegido por
  `CRM_PROVIDER`: `simulated`, que no llama a nada externo, o `funnelup`
  (PF-82). Al CRM solo van contacto, familia, UTM y el estado
  SCORE con sus etiquetas (`crm.types.ts`); nunca respuestas, resultados, el
  informe ni su enlace.
  - Bandeja de salida `crm_sync_events`: lead creado, diagnóstico activado
    (con o sin pago), primera respuesta, diagnóstico enviado y primera
    entrega del informe dejan un evento en la misma transacción que el
    cambio. El evento guarda solo ids y el tipo: los datos se leen del lead al
    enviar.
  - `CrmSyncService` los envía de a uno, en orden por lead (un evento fallido
    detiene los siguientes de ese lead) y con `FOR UPDATE SKIP LOCKED`, para
    que dos procesos nunca envíen el mismo. Sale tras cada cambio (`kick`, sin
    esperar) y en una pasada cada `CRM_SYNC_INTERVAL_MS` (`@nestjs/schedule`;
    0 la apaga). Reintenta con espera creciente (1 min a 12 h, o lo que pida
    el proveedor ante un 429) y tras 6 intentos, o con un error de datos o de
    autenticación, queda `FAILED`. Del error solo se guarda un código
    (`CrmSyncErrorCode`) y el estado HTTP. En Render free la API se duerme:
    los eventos esperan en la base y salen al despertar.
  - `GET /leads/:id/crm-sync-events` (paginado), `POST
    /leads/:id/crm-sync-events/:eventId/retry` (202; 409
    `CRM_SYNC_EVENT_NOT_FAILED` si no está fallido) y `GET /crm/status`
    (`{ provider, simulated }`). Ambos roles.
  - Bitácora: `CRM_SYNC_SENT` y `CRM_SYNC_FAILED` con actor `SYSTEM`, y
    `CRM_SYNC_RETRIED` con quien lo pidió; solo ids, tipo y código.
  - `CRM_SIMULATED_FAILURE` hace fallar al simulado con un código, para
    probar reintentos y el panel (no con `APP_ENV=production`).
  - **Funnel Up** (`adapters/funnelup-crm.adapter.ts`, PF-82): HighLevel con
    otra marca, API `https://services.leadconnectorhq.com` con `Version: v3`
    (fuentes: `marketplace.gohighlevel.com/docs`, contactos, etiquetas y
    límites). Crea o actualiza el contacto por correo (`POST
    /contacts/upsert`) y escribe los campos `estado_score`, `familia_score` y
    `utm_*`, más `pais_score`, `proyecto_score`, `rol_score`, `enlaces_score`
    y `comunicaciones_score` (Sí/No), por su clave, sin el prefijo `contact.` (con él la API los ignora
    sin error); un cambio de estado solo toca "Estado SCORE" (`PUT
    /contacts/:id`, que deja los demás campos como están). Las etiquetas van
    por `POST /contacts/:id/tags`, que suma sin borrar: el arreglo `tags` del
    upsert reemplazaría las del equipo comercial. 401/403 → `AUTH_FAILED`;
    429 → `RATE_LIMITED`, con la espera de los encabezados `X-RateLimit-*`
    (no trae `Retry-After`); 408 o sin respuesta en 10 s → `TIMEOUT`; otro
    4xx → `INVALID_DATA`; 5xx → `PROVIDER_ERROR`. Variables:
    `CRM_FUNNELUP_TOKEN`, `CRM_FUNNELUP_LOCATION_ID` y `CRM_EXTRA_TAG`
    (`score-qa` en QA).
  - **Prueba de conexión:** `pnpm crm:check` comprueba, solo con lecturas,
    token, subcuenta, los diez campos con su tipo y opciones, y que el token
    no lea calendarios ni usuarios. No imprime el token ni crea contactos.
- `src/security-alerts/` — alertas de seguridad (PF-55). Cada
  `SECURITY_ALERT_INTERVAL_MS` (60 s; 0 la apaga) cuenta en `audit_logs` las
  últimas tres ventanas de 5 minutos, alineadas al reloj, y avisa a
  `SECURITY_ALERT_EMAIL` (solo ese correo de soporte, nunca a los usuarios del
  panel) cuando una pasa su umbral (`security-alert-rules.ts`): 20
  `AUTHENTICATION_FAILED`, 20 `ACCESS_DENIED`, 3 `ACCOUNT_LOCKED`, 10
  `REQUEST_FAILED` (5xx) o cualquier `MFA_RESET`. El correo lleva el hecho, la
  cantidad y la ventana; el detalle se mira en la bitácora. Cada alerta sale una
  vez: la marca va en `throttle_counters` (throttler `security-alert`), y si el
  envío falla se suelta para reintentarlo. Sin `SECURITY_ALERT_EMAIL` no corre
  (en producción lo avisa el log al arrancar). Las caídas de la API las cubren
  el health check de Render y `.github/workflows/uptime.yml`.
- `src/mail/` — correo transaccional. Los módulos llaman a
  `MailService` (`sendDiagnosticLink`, `sendLinkRecovery`, `sendPasswordReset`, `sendPasswordSetup`),
  nunca al proveedor: detrás está `MailPort` (`mail.port.ts`), con
  dos adaptadores elegidos por `MAIL_DRIVER`: `log` (default, no envía
  nada y deja destinatario, asunto, enlaces y texto en el log) y `resend`
  (staging/producción; exige `RESEND_API_KEY`, `MAIL_FROM` y
  `MAIL_REPLY_TO`, y en producción es obligatorio — si falta algo la
  API no arranca y dice qué). Las plantillas viven en
  `mail/templates/` (HTML con estilos en línea, todo lo variable
  escapado; identidad de Music Finance con franja negra, logo por `MAIL_LOGO_URL` y barras al pie; textos provisionales). Un fallo
  del proveedor no lanza: vuelve `{ sent: false, reason }`. Cada
  intento queda en la bitácora (`EMAIL_SENT`/`EMAIL_FAILED`) con el
  tipo y el id o motivo — nunca el destinatario (ni enmascarado), el
  enlace ni el contenido; del motivo del proveedor se quitan las direcciones
  de correo. Tampoco el log de `MailService` lleva la dirección (el driver
  `log`, solo para local, sí imprime destinatario y contenido). Sin colas ni reintentos (fuera de alcance del MVP).
  Prueba manual: `pnpm mail:test tu@email.com` (necesita Postgres);
  con `MAIL_DRIVER=resend` y remitente `onboarding@resend.dev` llega de
  verdad, pero solo al email dueño de la cuenta de Resend. QA envía desde
  el dominio verificado `qa.notificaciones.musicfinance.pro` (PF-72).
- `src/notifications/` — avisos por correo al equipo, solo a los usuarios
  activos del rol que tiene que actuar (`NOTICE_RECIPIENTS`, PF-38): lead
  nuevo a los Aprobadores (lo dispara `LeadsService.create`) y diagnóstico completado a Revisores y Aprobadores
  (`notifyDiagnosticCompleted`, al enviar el diagnóstico). Se procesan en segundo plano, así que ni el tiempo de respuesta ni
  un fallo del correo afectan a la operación que los dispara. Cada envío queda
  en la bitácora asociado al lead o al diagnóstico, sin sus datos personales.
  - **Cupo de avisos de lead nuevo (PF-36).** El formulario público tiene
    límite por IP (5/min), pero un spam desde muchas IP no tendría tope, y cada
    lead manda un correo por Aprobador activo. Todos los correos comparten la
    cuenta de Resend (plan gratuito en QA y PROD: 100 correos por día), así que
    agotarla también frenaría el enlace del diagnóstico y las recuperaciones de
    enlace y de contraseña. Por eso los avisos de lead nuevo tienen un cupo
    global de **30 por día** (`NEW_LEAD_NOTICE_DAILY_LIMIT`; 0 los apaga): con
    2 Aprobadores son unos 60 correos y quedan unos 40 para los críticos, y hoy
    no se esperan más de 30 leads reales en un día. Si cambia el plan de Resend
    o crece el número de Aprobadores, revisar el número.
  - **Confirmación al lead** ("recibimos tu solicitud", 2026-11-28): tras el
    formulario, el lead recibe un correo (`LEAD_RECEIVED`). Como el formulario
    es público y cualquiera puede escribir un correo ajeno, sale una sola vez
    por dirección cada 24 h (motivo `RECIPIENT_LIMIT`) y con un cupo global de
    **20 por día** (`LEAD_RECEIVED_DAILY_LIMIT`; 0 la apaga). Con los 60 avisos
    al equipo quedan unos 20 correos de Resend para los críticos: si crecen
    los leads, subir el plan de Resend antes que el cupo. Si el contador
    falla, no se envía. El texto es fijo y no lleva nada escrito en el
    formulario (ni el nombre), para que no sirva para suplantar a MFP ante
    terceros. Es provisional (`leadReceivedEmail`): el
    cliente lo completará con los pasos que siguen.
  - Ventana fija de 24 horas desde el primer aviso, contada en
    `throttle_counters` (`NoticeBudgetService`, throttler `notice-budget`), así
    que vale con varias instancias; con `THROTTLE_STORAGE=memory` es por proceso.
    Pasado el cupo, el lead se registra igual, el sitio recibe el mismo 201 y
    queda un `EMAIL_SUPPRESSED` por lead en la bitácora (tipo y motivo
    `DAILY_LIMIT`, sin datos del lead); el primer aviso suprimido deja además
    una advertencia en el log. Si el contador falla, el aviso sale igual. Solo
    se limita este aviso: el de diagnóstico completado no lo dispara el público.
  Los enlaces salen de `PANEL_URL`.
- `src/health/` — `GET /health`.

## Pendiente a propósito (no construir todavía)

- La detección de contradicciones. El contenido oficial del cuestionario
  depende de la especificación de las 4 familias (Proyecto, B2B,
  Catálogo, Evento), que todavía no existe.
- El motor de cálculo real detrás de `ScoringEnginePort`.
- Aislamiento de datos por caso a nivel de Postgres (RLS): la convención
  acordada es que toda tabla de dominio nueva lleve una columna
  `caseId`/`tenantId` y que el filtrado se resuelva primero a nivel de
  aplicación (servicio), ya que `diagnostico`/`panel` nunca tocan
  Postgres directamente. Evaluar RLS como segunda capa de defensa recién
  cuando exista el dominio real.

## Nota de versiones

Desde NestJS 12 los paquetes de Nest se publican como ESM (usan
`import.meta.url`), y Jest en modo CommonJS no puede cargarlos. Por eso
los tests corren con **Vitest** (`vitest.config.mts` y
`vitest.config.e2e.mts`), con `unplugin-swc` para que se emita la
metadata de decoradores que necesita la inyección de dependencias de
Nest (esbuild, el transformador por defecto de Vitest, no la emite). En
los specs se usa `vi.fn()`/`vi.mock()` y el tipo `Mock` de `vitest`. El
código de la app sigue siendo CommonJS: Node 22 carga los paquetes ESM de
Nest vía `require(esm)`.
