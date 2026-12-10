#!/usr/bin/env bash
# Migra la base de PROD dentro de Render (PF-75; docs/infra/investigacion-
# despliegue.md, secciones 3 y 11.2):
#   1. Despliega el commit en el cron job de migraciones y espera a que quede
#      vivo: el job puntual usa el último build exitoso de su servicio base.
#   2. Lanza un job puntual con `scripts/migrate-prod.sh` y espera a que
#      termine bien.
# Si algo falla o no termina a tiempo, sale con error y el workflow no
# despliega nada. Solo un estado de éxito explícito deja seguir.
#
# La API key es un secreto: va por stdin a curl (`--config -`), nunca como
# argumento ni en el log.
#
# Uso: RENDER_API_KEY=<secreto> MIGRATIONS_SERVICE_ID=<crn-...> render-migrate.sh
# TIMEOUT_SECONDS (1500 por paso) e INTERVAL_SECONDS (15) ajustan la espera.
set -euo pipefail

: "${RENDER_API_KEY:?falta RENDER_API_KEY en los secretos del ambiente production}"
: "${MIGRATIONS_SERVICE_ID:?falta RENDER_MIGRATIONS_SERVICE_ID en las variables del ambiente production}"
: "${GITHUB_SHA:?falta GITHUB_SHA}"

# RENDER_API_URL solo para probar el script contra un servidor local.
API="${RENDER_API_URL:-https://api.render.com/v1}"
TIMEOUT="${TIMEOUT_SECONDS:-1500}"
INTERVAL="${INTERVAL_SECONDS:-15}"
SERVICE="/services/$MIGRATIONS_SERVICE_ID"

# render <método> <ruta> [cuerpo JSON]: imprime la respuesta; falla si no es 2xx.
render() {
  local method=$1 path=$2 body=${3:-}
  local args=(--silent --show-error --fail-with-body --max-time 30
    --request "$method" --header 'Accept: application/json')
  if [[ -n "$body" ]]; then
    args+=(--header 'Content-Type: application/json' --data "$body")
  fi
  printf 'header = "Authorization: Bearer %s"\n' "$RENDER_API_KEY" |
    curl --config - "${args[@]}" "$API$path"
}

# wait_status <ruta> <estado-ok> "<estados de fallo>" <descripción>
# Un estado desconocido se trata como "todavía no": si nunca llega el de éxito,
# vence el plazo y falla.
wait_status() {
  local path=$1 ok=$2 failed=$3 what=$4
  local deadline=$((SECONDS + TIMEOUT)) status=''
  while ((SECONDS < deadline)); do
    status=$(render GET "$path" | jq -r '.status // empty') || status=''
    if [[ "$status" == "$ok" ]]; then
      echo "$what: $status (${SECONDS}s)."
      return 0
    fi
    if [[ -n "$status" && " $failed " == *" $status "* ]]; then
      echo "::error::$what terminó en '$status'. Revisar el log en Render."
      return 1
    fi
    echo "Esperando $what: ${status:-sin respuesta} (${SECONDS}s)."
    sleep "$INTERVAL"
  done
  echo "::error::$what no terminó en ${TIMEOUT}s (último estado: ${status:-sin respuesta})."
  return 1
}

# 1. Build del commit en el cron job.
deploy_id=$(render POST "$SERVICE/deploys" \
  "$(jq -nc --arg commit "$GITHUB_SHA" '{commitId: $commit}')" |
  jq -r '.id // empty')
if [[ -z "$deploy_id" ]]; then
  echo "::error::Render no devolvió el id del despliegue del cron job de migraciones."
  exit 1
fi
echo "Despliegue del cron job pedido: $deploy_id (commit $GITHUB_SHA)."
wait_status "$SERVICE/deploys/$deploy_id" live \
  "build_failed update_failed pre_deploy_failed canceled deactivated" \
  "Build del cron job de migraciones"

# 2. Job puntual con la migración.
job_id=$(render POST "$SERVICE/jobs" '{"startCommand":"sh scripts/migrate-prod.sh"}' |
  jq -r '.id // empty')
if [[ -z "$job_id" ]]; then
  echo "::error::Render no devolvió el id del job de migración."
  exit 1
fi
echo "Job de migración lanzado: $job_id."
wait_status "$SERVICE/jobs/$job_id" succeeded "failed canceled" "Migración"
