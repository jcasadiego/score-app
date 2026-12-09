-- PF-114: datos de mercado de contraste para el panel. Cada consulta al
-- proveedor queda en `market_data_requests` (frecuencia, una a la vez y
-- consumo por caso) y la instantánea vigente, normalizada por indicador, en
-- `market_data_snapshots` y sus tablas hijas. Escrita a mano sobre lo que
-- generó Prisma para envolverla en una transacción y agregar los CHECK y el
-- índice parcial. No destructiva: solo tablas y tipos nuevos.
BEGIN;

-- CreateEnum
CREATE TYPE "market_data_provider" AS ENUM ('FAKE');

-- CreateEnum
CREATE TYPE "market_data_request_status" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "market_data_error_code" AS ENUM ('PROVIDER_ERROR', 'UNAVAILABLE', 'TIMEOUT', 'ABANDONED', 'INVALID_DATA');

-- CreateEnum
CREATE TYPE "market_entity_kind" AS ENUM ('SPOTIFY_ARTIST', 'SPOTIFY_TRACK', 'SPOTIFY_ALBUM', 'YOUTUBE_CHANNEL', 'YOUTUBE_HANDLE', 'YOUTUBE_VIDEO');

-- CreateEnum
CREATE TYPE "market_metric_code" AS ENUM ('SPOTIFY_MONTHLY_LISTENERS', 'SPOTIFY_FOLLOWERS', 'YOUTUBE_SUBSCRIBERS', 'CATALOG_STREAMS');

-- CreateEnum
CREATE TYPE "market_ranking_kind" AS ENUM ('TOP_TRACK', 'PLAYLIST', 'CHART', 'COUNTRY', 'CITY', 'LINKED_ARTIST', 'RELEASE', 'RECORDING');

-- CreateTable
CREATE TABLE "market_data_requests" (
    "id" TEXT NOT NULL,
    "diagnostic_id" TEXT NOT NULL,
    "requested_by_id" TEXT NOT NULL,
    "provider" "market_data_provider" NOT NULL,
    "status" "market_data_request_status" NOT NULL DEFAULT 'RUNNING',
    "error_code" "market_data_error_code",
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "market_data_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "market_data_snapshots" (
    "id" TEXT NOT NULL,
    "diagnostic_id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "provider" "market_data_provider" NOT NULL,
    "simulated" BOOLEAN NOT NULL,
    "fetched_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "market_data_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "market_data_identifiers" (
    "id" TEXT NOT NULL,
    "snapshot_id" TEXT NOT NULL,
    "kind" "market_entity_kind" NOT NULL,
    "external_id" VARCHAR(100) NOT NULL,

    CONSTRAINT "market_data_identifiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "market_metrics" (
    "id" TEXT NOT NULL,
    "snapshot_id" TEXT NOT NULL,
    "code" "market_metric_code" NOT NULL,
    "value" BIGINT NOT NULL,

    CONSTRAINT "market_metrics_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "market_metric_points" (
    "id" TEXT NOT NULL,
    "metric_id" TEXT NOT NULL,
    "observed_at" TIMESTAMPTZ(3) NOT NULL,
    "value" BIGINT NOT NULL,

    CONSTRAINT "market_metric_points_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "market_ranking_entries" (
    "id" TEXT NOT NULL,
    "snapshot_id" TEXT NOT NULL,
    "kind" "market_ranking_kind" NOT NULL,
    "position" INTEGER NOT NULL,
    "name" VARCHAR(200) NOT NULL,
    "country_code" CHAR(2),
    "value" BIGINT,

    CONSTRAINT "market_ranking_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "market_data_requests_diagnostic_id_started_at_idx" ON "market_data_requests"("diagnostic_id", "started_at");

-- CreateIndex
CREATE INDEX "market_data_requests_requested_by_id_idx" ON "market_data_requests"("requested_by_id");

-- CreateIndex
CREATE UNIQUE INDEX "market_data_snapshots_diagnostic_id_key" ON "market_data_snapshots"("diagnostic_id");

-- CreateIndex
CREATE UNIQUE INDEX "market_data_snapshots_request_id_key" ON "market_data_snapshots"("request_id");

-- CreateIndex
CREATE UNIQUE INDEX "market_data_identifiers_snapshot_id_kind_external_id_key" ON "market_data_identifiers"("snapshot_id", "kind", "external_id");

-- CreateIndex
CREATE UNIQUE INDEX "market_metrics_snapshot_id_code_key" ON "market_metrics"("snapshot_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "market_metric_points_metric_id_observed_at_key" ON "market_metric_points"("metric_id", "observed_at");

-- CreateIndex
CREATE UNIQUE INDEX "market_ranking_entries_snapshot_id_kind_position_key" ON "market_ranking_entries"("snapshot_id", "kind", "position");

-- AddForeignKey
ALTER TABLE "market_data_requests" ADD CONSTRAINT "market_data_requests_diagnostic_id_fkey" FOREIGN KEY ("diagnostic_id") REFERENCES "diagnostics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "market_data_requests" ADD CONSTRAINT "market_data_requests_requested_by_id_fkey" FOREIGN KEY ("requested_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "market_data_snapshots" ADD CONSTRAINT "market_data_snapshots_diagnostic_id_fkey" FOREIGN KEY ("diagnostic_id") REFERENCES "diagnostics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "market_data_snapshots" ADD CONSTRAINT "market_data_snapshots_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "market_data_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "market_data_identifiers" ADD CONSTRAINT "market_data_identifiers_snapshot_id_fkey" FOREIGN KEY ("snapshot_id") REFERENCES "market_data_snapshots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "market_metrics" ADD CONSTRAINT "market_metrics_snapshot_id_fkey" FOREIGN KEY ("snapshot_id") REFERENCES "market_data_snapshots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "market_metric_points" ADD CONSTRAINT "market_metric_points_metric_id_fkey" FOREIGN KEY ("metric_id") REFERENCES "market_metrics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "market_ranking_entries" ADD CONSTRAINT "market_ranking_entries_snapshot_id_fkey" FOREIGN KEY ("snapshot_id") REFERENCES "market_data_snapshots"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Una sola consulta en curso por diagnóstico: dos clics seguidos no consultan
-- dos veces al proveedor.
CREATE UNIQUE INDEX "market_data_requests_one_running"
  ON "market_data_requests"("diagnostic_id") WHERE "status" = 'RUNNING';

-- Una consulta terminada tiene fecha de cierre, y solo la fallida un código.
ALTER TABLE "market_data_requests" ADD CONSTRAINT "market_data_requests_finished_check"
  CHECK (("status" = 'RUNNING') = ("finished_at" IS NULL));
ALTER TABLE "market_data_requests" ADD CONSTRAINT "market_data_requests_error_check"
  CHECK (("status" = 'FAILED') = ("error_code" IS NOT NULL));

ALTER TABLE "market_data_identifiers" ADD CONSTRAINT "market_data_identifiers_external_id_check"
  CHECK ("external_id" ~ '^@?[A-Za-z0-9_.-]{1,100}$');
ALTER TABLE "market_metrics" ADD CONSTRAINT "market_metrics_value_check"
  CHECK ("value" >= 0);
ALTER TABLE "market_metric_points" ADD CONSTRAINT "market_metric_points_value_check"
  CHECK ("value" >= 0);
ALTER TABLE "market_ranking_entries" ADD CONSTRAINT "market_ranking_entries_position_check"
  CHECK ("position" >= 1);
ALTER TABLE "market_ranking_entries" ADD CONSTRAINT "market_ranking_entries_value_check"
  CHECK ("value" IS NULL OR "value" >= 0);
ALTER TABLE "market_ranking_entries" ADD CONSTRAINT "market_ranking_entries_name_check"
  CHECK (length(btrim("name")) > 0);
ALTER TABLE "market_ranking_entries" ADD CONSTRAINT "market_ranking_entries_country_code_check"
  CHECK ("country_code" IS NULL OR "country_code" ~ '^[A-Z]{2}$');

COMMIT;
