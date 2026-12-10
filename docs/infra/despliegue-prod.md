# Despliegue a PROD (PF-74 y PF-75)

Cómo se arma y se opera el ambiente de producción. El porqué de cada decisión
está en `investigacion-despliegue.md` (secciones 3, 4, 9 y 11). Todo lo de
Render y GitHub de esta página es trabajo manual de José: ni el pipeline ni
Claude crean cuentas, servicios, keys ni secretos.

## 1. Antes de crear nada

- **Región:** la base va en Virginia y no se cambia después. Confirmar antes
  PF-49 (privacidad) y PF-62 (transferencias) con Music Finance Pro.
- **Acuerdos:** somos encargado del tratamiento de Music Finance Pro (PF-63).
  DPA de Render, Resend y Cloudflare firmados, o excepción anotada. Cada
  proveedor que reciba datos en PROD (IA, transcripción, CRM) se activa solo
  con su DPA y su estado al día en `docs/compliance/data-inventory.md`.
- **Keys del cliente:** las de la IA y la transcripción según la decisión de
  PF-116 (API de Gemini o Vertex AI; Anthropic u OpenAI si se eligen), o la IA
  desactivada con decisión escrita, y el token de Funnel Up.

## 2. Render (PF-74)

Cuenta propia del equipo (correo no personal, 2FA), dueña de un workspace
Hobby que **solo** tiene PROD. Anotarla en el registro de accesos.

| Recurso | Configuración |
|---|---|
| Proyecto | Región Virginia, ambiente marcado como protegido |
| Postgres 256 MB | Acceso externo cerrado (lista de IP vacía), PITR de 3 días |
| `score-api` (Starter) | Root `api`, build `pnpm install --frozen-lockfile --prod=false && pnpm build`, start `pnpm start:prod`, health check `/health`, espera de apagado ≥ 90 s |
| `score-panel` (Starter) | Root `apps/panel`, build igual, start `pnpm start` |
| `score-diagnostico` (Starter) | Root `apps/diagnostico`, build igual, start `pnpm start` |
| `score-migrations` (cron job) | Root `api`, build igual que la API, comando `echo "Solo migra cuando lo lanza el pipeline (PF-75)"`, horario `0 0 1 1 *` |

En los cuatro servicios: rama `main` y **despliegue automático apagado** (lo
decide el workflow).

**Variables:** las de cada `.env.example`, con secretos **nuevos**, nunca
copiados de QA. En la API: `NODE_ENV=production`, `APP_ENV=production`,
`SCORING_ENGINE_DRIVER=disabled` hasta PF-26, Swagger apagado, `CORS_ORIGINS`
solo con orígenes `https` exactos y `DATABASE_URL` con el rol de la API
(`sslmode=require`). **A la API no se le carga `MIGRATION_DATABASE_URL`**
(configuración manual: la API no lo comprueba al arrancar).
`MFA_ENCRYPTION_KEY` se respalda fuera de Render, donde acuerde José.

**Cron job de migraciones:** solo `NODE_ENV=production`, `APP_ENV=production`,
`MIGRATION_DATABASE_URL` (rol dueño del esquema) y `DATABASE_URL` (rol de la
API: `db-app-role` toma de ahí su usuario y contraseña), ambas con
`sslmode=require`.

**Primera vez:** con la base vacía, el primer despliegue del workflow crea el
esquema y el rol de la API (corre desde `workflow_dispatch`). El primer
Aprobador se crea a mano; PROD nunca siembra datos de prueba.

## 3. GitHub (PF-75)

Ambiente `production` (Settings → Environments):

- **Revisor requerido** (José) y **ramas de despliegue: solo `main`**.
- **Secretos:** `RENDER_API_KEY` (de la cuenta dueña del workspace de PROD;
  rotación en `rotacion-secretos.md`), `RENDER_DEPLOY_HOOK_API`,
  `RENDER_DEPLOY_HOOK_PANEL` y `RENDER_DEPLOY_HOOK_DIAGNOSTICO`.
- **Variables:** `API_URL`, `PANEL_URL`, `DIAGNOSTICO_URL` (sin `/` final) y
  `RENDER_MIGRATIONS_SERVICE_ID` (id `crn-...` del cron job).

Ninguna credencial de la base va a GitHub.

## 4. Cómo despliega `deploy-prod.yml`

En cada `push` a `main` (o a mano desde `main`), siempre las tres piezas: si
un release se cancela o falla, el siguiente no deja ninguna atrás.

1. Espera la aprobación del ambiente `production`. Un solo job: una sola
   aprobación.
2. Anota en el resumen la hora UTC previa a migrar (punto de restauración).
3. Despliega el commit en el cron job, espera a que quede
   vivo y lanza un job puntual con `api/scripts/migrate-prod.sh`
   (`prisma migrate deploy` y permisos del rol de la API). Si falla o no
   termina a tiempo, **el workflow se detiene y no despliega nada**.
4. Despliega la API y espera ver el commit nuevo en `/health`; luego el panel y
   el diagnóstico, y espera su build nuevo.
5. `concurrency` sin cancelación: nunca dos despliegues a la vez.

Si la migración pasó pero falla un despliegue posterior, sigue en el aire la
versión anterior de esa pieza, que funciona con el esquema nuevo
(expand/contract, sección 4.2). Corregir y volver a correr.

## 5. Si algo falla

- **Migración fallida:** sección 4.3 de `investigacion-despliegue.md`
  (`prisma migrate resolve`). Para correrlo, lanzar un job puntual sobre el
  cron job desde Render ("Trigger Run" o la API), nunca desde la API.
  Último recurso: restaurar la base a la hora del paso 2.
- **API key revocada o vencida:** el paso de migración falla al llamar a
  Render. Crear otra con la cuenta dueña del workspace y actualizar el
  secreto.
- **Deploy hook regenerado:** actualizar el secreto correspondiente.

## 6. Ensayo antes de clientes reales

Hacer un release completo de punta a punta (`develop` → `main`) con la base de
PROD vacía y anotarlo en PF-75: aprobación, punto de restauración, migración,
las tres piezas en el aire y una migración fallida a propósito que frene el
despliegue. Confirmar en ese ensayo los estados que devuelve la API de Render
(`live` para el build del cron job y `succeeded` para el job): el script solo
sigue con esos dos y falla por plazo con cualquier otro.
