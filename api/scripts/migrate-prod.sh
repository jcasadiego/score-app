#!/usr/bin/env sh
# Migración de PROD (PF-75). Corre como job puntual sobre el cron job de
# migraciones de Render, lanzado por `.github/workflows/deploy-prod.yml` antes
# de desplegar la API. Nunca corre en el arranque de la API: la API en
# ejecución no tiene la credencial de migraciones (docs/infra/investigacion-
# despliegue.md, sección 11.2).
#
# Variables del cron job: `MIGRATION_DATABASE_URL` (rol dueño del esquema) y
# `DATABASE_URL` (rol de la API: `db-app-role` toma de ahí su usuario y su
# contraseña). Si algo falla, sale con código distinto de cero y el workflow no
# despliega nada.
set -eu

if [ "${APP_ENV:-}" != "production" ]; then
  echo "migrate-prod: APP_ENV debe ser 'production' (es '${APP_ENV:-}')" >&2
  exit 1
fi

for name in MIGRATION_DATABASE_URL DATABASE_URL; do
  eval "value=\${$name:-}"
  if [ -z "$value" ]; then
    echo "migrate-prod: falta $name" >&2
    exit 1
  fi
  # Credenciales de la base: nunca sin TLS.
  case "$value" in
    *sslmode=require*|*sslmode=verify-ca*|*sslmode=verify-full*) ;;
    *)
      echo "migrate-prod: $name debe exigir TLS (sslmode=require o más estricto)" >&2
      exit 1
      ;;
  esac
done

cd "$(dirname "$0")/.."

echo "migrate-prod: aplicando migraciones"
./node_modules/.bin/prisma migrate deploy

echo "migrate-prod: aplicando los permisos del rol de la API"
node dist/scripts/db-app-role.js

echo "migrate-prod: listo"
