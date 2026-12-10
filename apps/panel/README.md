# apps/panel (P5)

Panel interno donde el equipo de Music Finance Pro revisa cada caso,
corrige con trazabilidad, aprueba y genera el informe. Tiene login y
permisos — no comparte código ni build con `apps/diagnostico`. Ver
`../../CLAUDE.md` para el contexto completo del monorepo.

Stack: Next.js 16 (App Router) + TypeScript + Tailwind, con `pnpm`.

## Cómo correr en local

```bash
pnpm install
cp .env.example .env.local
pnpm dev   # http://localhost:3002 (3000 lo usa la api, 3001 diagnostico)
```

## Despliegue en Render (QA)

Definido en `../../render.yaml`. Node 22, desde `apps/panel/`:

- **Build:** `pnpm install --frozen-lockfile --prod=false && pnpm build`.
- **Arranque:** `pnpm start` (`next start` toma el `PORT` de Render).
- `NEXT_PUBLIC_API_URL` es la URL pública de la API y queda fija en el build:
  cambiarla exige recompilar. `PANEL_API_SECRET` sale del servicio de la API.
- `CLIENT_IP_HEADER=cf-connecting-ip` en Render: la IP del usuario que se le
  informa a la API sale de ese encabezado: Cloudflare rechaza con 403 la
  petición que lo trae del cliente (verificado en QA). Contar proxies en `x-forwarded-for` no daba
  una IP estable en Render y el límite de intentos se repartía entre IPs de
  proxies (PF-73). Sin la variable (local) se usa `TRUST_PROXY_HOPS`: la
  entrada de `x-forwarded-for` que está esas posiciones desde el final.

## Autenticación

- El acceso tiene dos pasos, ambos desde Server Actions: `POST /auth/login`
  entrega un reto de 5 minutos, que se guarda en una cookie `httpOnly`, y
  `/login/two-factor` (o `/login/two-factor/setup`, la primera vez) lo cambia por
  la sesión con un código TOTP o de recuperación. El MFA es obligatorio.
- Completar ese paso devuelve un `accessToken` (JWT). El panel
  lo pide desde una Server Action (`app/login/actions.ts`, nunca desde
  el navegador) y lo guarda como cookie de sesión `httpOnly` — ver
  `lib/auth/session.ts`.
- `proxy.ts` hace un chequeo optimista (solo lee la cookie) para
  redirigir a `/login` sin sesión, o a `HOME_ROUTE`
  (`lib/auth/constants.ts`, hoy `/leads`) si ya hay una. `/` también
  redirige ahí mientras no exista la bandeja de casos. La
  verificación real ocurre en `api` en cada llamada autenticada;
  `lib/auth/dal.ts` (`verifySession`) es el punto único para exigirla
  en Server Components de este repo.
- Login y recuperación envían la IP del cliente a la API (`lib/api/client-ip.ts`)
  para que su límite de intentos no junte a todo el equipo. Requiere
  `PANEL_API_SECRET`, igual en ambos lados, y un solo proxy delante del panel.
- La sesión se renueva sola con `POST /auth/refresh` pasada la mitad de la
  vida del token: en `proxy.ts` al navegar y con `renewSessionIfNeeded` en las
  Server Actions. Vence tras 1 día sin usar el panel y, en cualquier caso, a
  los 7 días del login.
- Cerrar sesión revoca el token en la API (`POST /auth/logout`) y luego borra la
  cookie; si la API no responde, el usuario sale igual y el error queda en el log.
- Cada usuario tiene una sola sesión: entrar en otro dispositivo cierra la
  anterior.
- Si la API rechaza el token (401: cuenta desactivada, contraseña cambiada, login
  en otro dispositivo o token vencido), la sesión se cierra y se vuelve al login con un aviso.
  Una página no puede borrar la cookie, así que pasa por
  `app/session-expired/route.ts`; sin borrarla habría un bucle con `proxy.ts`,
  que solo lee la cookie. Esa ruta es un GET que cualquier sitio puede enlazar,
  así que primero pregunta a la API: si el token sigue valiendo, no borra nada.
  Las Server Actions lo hacen con
  `redirectIfSessionExpired` (`lib/auth/expire-session.ts`). `proxy.ts` no
  redirige las Server Actions sin sesión, porque el formulario quedaría
  cargando para siempre; las frena `verifySession` dentro de la acción. Si la API
  responde 403, la pantalla muestra `components/forbidden-screen.tsx` con un
  botón para volver.
- Recuperación de contraseña, pantallas públicas (fuera de la
  protección de `proxy.ts`): `/forgot-password` pide el enlace y
  muestra siempre el mismo aviso; `/reset-password?token=` es
  adonde lleva el correo — saca el token de la URL al cargar, pide la
  contraseña dos veces y, al terminar, vuelve a `/login` con un aviso.
  Las llamadas van por `lib/api/password-reset.ts`. En local el enlace
  aparece en el log de `api` (`MAIL_DRIVER=log`). Si un admin cambia su
  propia contraseña desde Usuarios, la api cierra también su sesión y
  el panel lo manda al login.
- El JWT se decodifica sin verificar firma (`lib/auth/jwt.ts`) solo para
  leer `email`/`role` a mostrar en la UI y el `exp` para expirar la
  cookie — el panel no tiene `JWT_SECRET` (es un secreto exclusivo de
  `api`).
- Todas las pantallas autenticadas cuelgan de `app/(panel)/layout.tsx`,
  que arma el layout con Ant Design (`components/app-shell.tsx`). Las
  pantallas de cada módulo se agregan ahí: Usuarios
  (`app/(panel)/users/`), Leads (`app/(panel)/leads/`, lista con
  filtros y detalle en un `Drawer`), Diagnósticos
  (`app/(panel)/diagnostics/`, PF-18) y Cuestionario
  (`app/(panel)/questionnaire/`, PF-14) y Pesos del motor
  (`app/(panel)/weights/`, PF-96). Las llamadas a la api pasan por
  `lib/api/client.ts`; un 400, 409 o 422 conserva el `code` y la lista
  `errors` de la api en `ApiError`.
- **Diagnósticos:**
  - `/diagnostics` lista con estado (también "Abandonado", que calcula la
    api), progreso, alertas abiertas del cálculo vigente y última actividad;
    filtros y página en la URL. El contador llega en la misma respuesta
    paginada (`openFlagCount`).
  - `/diagnostics/[id]` es el detalle de solo lectura: respuestas, enlaces
    externos (solo `https`, con `rel="noopener noreferrer"`) y enlaces de
    acceso. Es la ruta que usa el aviso de diagnóstico completado.
  - Generar (solo Aprobador, con motivo) se hace desde esta pantalla o desde
    el `Drawer` de un lead sin diagnóstico. Reenviar el enlace (Revisor y
    Aprobador) pide confirmación.
  - El enlace del cliente se muestra una sola vez en el modal
    (`components/diagnostics/issued-link.tsx`): no va a la URL ni se guarda.
    Si el correo falla, el modal lo dice y deja reintentar.
  - **Sección "Resultado"** del detalle (PF-25,
    `components/diagnostics/calculation-section.tsx`):
    - Muestra el cálculo vigente (el último exitoso), con su versión de
      reglas y fecha. La salida del motor se ve legible y como texto; los
      objetos anidados (cobertura, alertas del motor interno, PF-97) como
      `clave: valor`.
    - Un resultado del motor de prueba lleva la etiqueta **SIMULADO**.
    - Si el último intento está en curso o falló, lo avisa junto al vigente.
      Debajo va el historial, paginado en la URL (`?calcPage=`).
    - Calcular, recalcular o reintentar pide confirmación. Mientras hay un
      cálculo en curso, la sección consulta solo el último intento, cada vez
      más espaciado, y deja de consultar al terminar o al salir. Al terminar,
      recarga la pantalla una vez.
    - Con el motor desactivado (`GET /scoring-engine/status`), muestra el
      aviso acordado y el botón queda deshabilitado.
    - Un diagnóstico sin enviar dice que todavía no hay resultado.
  - **Sección "Alertas"** del detalle (PF-35,
    `components/diagnostics/flags-section.tsx`):
    - Los flags del cálculo vigente, por severidad, con su origen (motor o
      IA) y estado. Los de IA se titulan "Posible contradicción — verificar".
      Su texto se muestra siempre como texto plano: puede citar al cliente.
    - Cada flag enlaza a sus preguntas en "Respuestas", que muestran cuántas
      alertas abiertas las involucran.
    - Marcar revisada (nota opcional), descartar (nota obligatoria) o
      reabrir. Sin actualización optimista: si falla, la pantalla recarga.
    - En un caso aprobado (`diagnostic.review.status`), las alertas son de
      solo lectura y un aviso explica que hay que reabrir el caso (PF-64).
    - Estado del análisis con IA: pendiente, en curso (consulta solo su
      estado y recarga al terminar), fallido con "Reintentar", o completo.
      "Sin alertas" solo aparece con el análisis completo y cero flags. Un
      cálculo anterior a las alertas ofrece "Analizar".
    - Si fallan solo las alertas, el resto del detalle se muestra igual.
- **Bandeja de revisión** (PF-40, `/reviews`, `components/reviews/`):
  - Casos con lead, familia, estado de revisión, revisor, alertas abiertas y
    fecha de envío, paginados en la API. Filtros en la URL (`?view=`): sin
    tomar, mis casos y aprobados. Tomar o liberar desde cada fila; liberar un
    caso ajeno (solo Aprobador) pide confirmación.
  - `/reviews/[id]` reutiliza el detalle del diagnóstico
    (`DiagnosticDetail`, misma carga en `lib/diagnostics/load-detail.ts`) y
    agrega el bloque "Revisión del caso", la corrección de cada respuesta,
    el historial de correcciones y las notas.
  - Corregir: solo quien tiene el caso tomado y sin aprobación vigente. El
    formulario sigue el tipo de pregunta y pide motivo; la original y la
    corregida se ven lado a lado. Mientras haya correcciones sin recalcular,
    un aviso ofrece "Recalcular".
  - En un caso aprobado, recalcular anula la aprobación: el Revisor no ve el
    botón y al Aprobador la confirmación se lo advierte. Vale también en
    `/diagnostics/[id]` (`recalculationOptions` en `lib/reviews/labels.ts`).
  - Aprobar y reabrir: solo el Aprobador. Si no se puede, la pantalla lista
    lo que falta (`approvalBlockers` de la API); si lo único que falta es el
    análisis con IA, ofrece aprobar con excepción y motivo. El Revisor ve
    "Pendiente de aprobación" y lo que falta.
  - Corregir y aprobar envían `If-Match` con la `version` del caso. Un 412
    avisa que alguien más cambió el caso, recarga los datos y deja el modal
    abierto con lo escrito.
- **Informe del caso** (PF-43, `/reviews/[id]/report`, `components/reports/`):
  - Se abre desde "Revisión del caso" (fila "Informe"). La bandeja también
    muestra el estado del informe: sin informe, borrador, aprobado sin
    entregar, entregado o pendiente de reenvío (`report` en `GET /reviews`).
  - "Generar borrador" solo con el caso aprobado. Cada dimensión muestra sus
    cuatro partes con quién las escribió (IA o a mano) y su historial.
    Editar y "Regenerar con IA" por sección solo en borrador, con el caso
    aprobado y el informe al día. Si el caso cambió, la pantalla lo avisa y
    ofrece "Regenerar todo".
  - Aprobar, entregar, reenviar el enlace y reabrir el informe (con motivo,
    antes de entregar): solo el Aprobador. Entregar muestra el nombre y el
    correo de destino antes de confirmar; se piden a `GET /leads/:id` al abrir
    la confirmación, no con la pantalla. El Revisor ve "Pendiente de
    aprobación" o "pendiente de entrega".
  - Si el caso se reabre o se recalcula después de entregar, el informe
    vuelve a borrador como "Pendiente de reenvío" y la entrega siguiente
    sale como versión actualizada.
  - "Vista previa del PDF" abre `/reviews/[id]/report/pdf`, un Route Handler
    que pide el PDF a la API con la sesión y lo devuelve con `no-store`.
  - Registro de entregas: cuándo, a quién, quién la envió, estado del
    enlace (calculado en el servidor) y descargas.
  - Todo lo que cambia el informe envía `If-Match`; un 412 recarga sin
    perder lo escrito.
- **Pagos** (PF-52, `/payments`, `components/payments/`), solo Aprobador:
  - El menú "Pagos" y la columna "Pagos" de Leads (registrar y ver) solo se
    muestran al Aprobador; al Revisor la API le responde 403 y la pantalla
    muestra "sin acceso".
  - Filtros en la URL (`status`, `method`, `currency`, `leadId`, `paidFrom`,
    `paidTo`) resueltos por la API. Las fechas se eligen en la zona del
    navegador y viajan como instantes RFC 3339; el filtro de fechas se aplica
    al salir del campo o con Enter.
  - Con `leadId`, una tarjeta con el total confirmado por moneda (no se
    suman USD y VES), "Registrar pago" (deshabilitado si ya hay uno
    pendiente) y "Activar diagnóstico". Activar advierte que se le envía el
    enlace al cliente y muestra el enlace una sola vez, con reintento si el
    correo falló (`components/diagnostics/issued-link.tsx`).
  - Confirmar aclara que no crea el diagnóstico; anular pide motivo. Los dos
    envían `If-Match` con la `version` del pago; un 412 avisa, recarga y
    deja el modal abierto con lo escrito.
  - El monto se escribe y viaja como texto decimal (acepta coma o punto) y se
    muestra con `Intl.NumberFormat` según la moneda, sin pasar por `float`.
- **CRM** (PF-81, `components/leads/crm-section.tsx`), ambos roles:
  - El lead abierto vive en la URL (`?lead=`, y `crmPage` para sus envíos):
    la página pide los envíos y `GET /crm/status` en paralelo con la lista, y
    el lead aparte solo si no está en la página. El `Drawer` se abre al
    instante con `useOptimistic` mientras llega el servidor.
  - Estado general, envíos paginados y, en uno fallido, el mensaje traducido
    del código de error (`lib/crm/labels.ts`), si detiene los siguientes y
    "Reintentar" (Server Action + `revalidatePath`; 404 y 409 recargan y
    avisan). Nunca se muestra el estado HTTP ni nada del proveedor.
  - En la lista, columna "CRM" (solo marca los que tienen error) y filtro
    `crm` que resuelve la API (`crmSyncStatus`). Con el adaptador simulado,
    aviso en la lista y en el detalle.
- **Voz** (PF-89, `components/diagnostics/voice-answer.tsx`), ambos roles, en
  el detalle del diagnóstico y en la revisión:
  - Cada respuesta con grabación muestra la duración, "Escuchar" y la
    transcripción con su estado (pendiente, automática o fallida). Una
    respuesta solo por voz dice "Sin texto: respondió por voz".
  - La URL firmada del audio se pide con una Server Action al pulsar
    "Escuchar" (cada pedido queda en la bitácora de la API), nunca en el HTML
    inicial. Si vence o falla, se descarta y se pide otra; un 404 dice "Este
    audio ya no está disponible". Sin descarga (`controlsList="nodownload"`).
    La CSP de `proxy.ts` admite `media-src https://*.r2.cloudflarestorage.com`.
  - Una transcripción fallida tiene "Reintentar transcripción"; un 409
    recarga y avisa.
  - Con el audio borrado por plazo (PF-90, `audioDeletedAt`) no hay
    "Escuchar" ni reintento: se muestra "Audio borrado por plazo el …" y la
    transcripción, que se conserva. Un 410 al escuchar recarga la pantalla.
  - Corregir una respuesta solo por voz (en la revisión) precarga el texto
    con la transcripción completada; la corrección sigue el flujo de PF-39,
    con motivo, quién y cuándo.
- **Cuestionario:**
  - `/questionnaire?family=` muestra una pestaña por familia. En cada una
    se ve el borrador y la última versión publicada (`&view=published`),
    con las preguntas en orden. Lo publicado es de solo lectura.
  - Revisor y Aprobador lo ven. Solo el Aprobador ve los botones para crear
    el borrador (clona la versión publicada que se ve, aunque sea de prueba,
    PF-121), eliminarlo, agregar, editar, quitar y reordenar preguntas, y
    publicar. Igual quien decide es la api.
  - Una pregunta se edita completa en un modal
    (`components/questionnaire/question-modal.tsx`), con sus opciones
    dentro: agregar, quitar y reordenar. Se propone el `code`/`value` a
    partir del texto. Si la api rechaza algo, el modal muestra el motivo y
    conserva lo escrito.
  - Puntaje (PF-98): en una pregunta de selección, la dimensión ("Informativa"
    por defecto) y los ejes a los que suma; en cada opción, puntos 1–5 por eje
    y evidencia E1–E5. La tarjeta los muestra en solo lectura. Si falta algo al
    publicar, la lista de la api se muestra con nombres de perfil, eje y
    dimensión (`lib/questionnaire/scoring.ts`). El cliente final nunca los ve.
  - Las preguntas de texto libre tienen "Acepta respuesta por voz" (PF-89).
    Se envía siempre: la api toma la pregunta completa, y si faltara, editar
    otra cosa le apagaría la voz. La tarjeta muestra "Acepta voz".
  - Publicar pide confirmación. Si falta algo, se muestra la lista `errors`
    de la api.
- **Pesos del motor (PF-96):**
  - `/weights` muestra una versión (por defecto el borrador; si no hay, la
    activa; otra con `?version=N`) con una tabla por perfil: dimensiones en
    filas, Madurez y Potencial en columnas y la suma de cada eje. Debajo, el
    historial paginado (`?page=`) con quién creó y quién activó cada versión
    ("Sistema" si fue el seed o el adapter simulado).
  - Revisor y Aprobador lo ven. Solo el Aprobador crea el borrador (copia la
    activa), edita los pesos, guarda, descarta y activa. Lo editado vive en
    `components/rules/weights-editor.tsx` hasta guardar; tras guardar, la
    página vuelve a montar el editor con lo del servidor.
  - "Activar" pide confirmación y se habilita solo sin cambios pendientes y
    con cada perfil y eje sumando 100. Si la api rechaza, se muestra el
    detalle por perfil y eje. Los pesos son confidenciales: no salen del
    panel.
- Fechas con `components/local-date.tsx`: se formatean en la zona del
  navegador solo en el cliente, para no romper la hidratación.
- Identidad de Music Finance (`docs/marca.md`): pantallas de entrada (login,
  2FA y recuperación) en el tema oscuro del sitio con patrón de rayos y
  barras; menú lateral negro con el logo; área de trabajo clara con grises del
  manual, botones de cápsula, Quicksand en títulos y Questrial en textos.
  Etiquetas que solo informan en grises (`INFO_TAG_COLORS`); las de estado
  (error, aviso, éxito) conservan su color. `/brand/*` y los íconos quedan
  fuera del `proxy.ts` para que se vean sin sesión.
- Tema único en `lib/theme.ts` (colores, radio, fuente) aplicado por
  `components/antd-provider.tsx`, que además da `message`/`modal` vía
  `App.useApp()` y apaga las animaciones si el sistema pide reducir
  movimiento. Nada de colores sueltos en `style`: usar `theme.useToken()`.
- `app/(panel)/loading.tsx` muestra un esqueleto al navegar entre
  módulos mientras el Server Component trae los datos.

### Datos y rendimiento

- Las listas se paginan en la API; la página y la búsqueda viven en la
  URL (`?page=&q=`) y el Server Component pide solo esa página.
- Las pantallas no copian los datos a `useState`: las Server Actions
  llaman a `revalidatePath` y el RSC actualizado llega en la misma
  respuesta de la acción — una sola petición del navegador por cambio.

### Datos de prueba (solo desarrollo)

En `pnpm dev`, la pantalla de Usuarios acepta `?data=worst|empty|one|many`
para renderizar con datos del peor caso (nombres largos, emails sin
cortes, CJK/RTL/emoji, 1.284 filas) en vez de la API, con un selector
fijo abajo al centro. Sirve de prueba de regresión visual cada vez que
se toque la tabla. En producción el parámetro se ignora. En ese modo
las acciones de fila llaman a la API real con ids falsos (404).

## Roles

Los roles Revisor y Aprobador están en `CLAUDE.md`, sección 5.3: el panel
oculta lo que el rol no permite, y quien valida el permiso es la API.
