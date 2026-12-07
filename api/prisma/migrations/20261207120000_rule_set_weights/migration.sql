-- PF-96: versiones de pesos del motor. La versión de reglas pasa de un JSON libre
-- (`content`) y un booleano (`active`) a un estado (borrador, activa, retirada)
-- con sus pesos, un peso por fila.
--
-- Destructiva a propósito (etiqueta `migracion-destructiva` en el PR): `content`
-- y `active` desaparecen. Solo existen en desarrollo y QA, donde `content` guarda
-- la descripción de la versión del adapter simulado; ningún cálculo depende de
-- su contenido, y cada cálculo conserva su versión (`calculations.rule_set_version_id`).
BEGIN;

CREATE TYPE "rule_set_version_status" AS ENUM ('DRAFT', 'ACTIVE', 'RETIRED');
CREATE TYPE "scoring_profile" AS ENUM ('PROJECT', 'B2B_COMPANY', 'B2B_PROFESSIONAL', 'CATALOG', 'EVENT');
CREATE TYPE "scoring_dimension" AS ENUM ('STRATEGY', 'PRODUCT', 'OPERATIONS', 'FINANCE', 'LEGAL', 'MARKET', 'AUDIENCE', 'RELATIONSHIPS', 'DATA', 'REVENUE');
CREATE TYPE "scoring_axis" AS ENUM ('MATURITY', 'POTENTIAL');

ALTER TABLE "rule_set_versions"
  ADD COLUMN "status" "rule_set_version_status" NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "is_sample" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "created_by_id" TEXT,
  ADD COLUMN "activated_at" TIMESTAMPTZ(3),
  ADD COLUMN "activated_by_id" TEXT,
  ADD COLUMN "retired_at" TIMESTAMPTZ(3),
  ADD COLUMN "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Las versiones existentes las creó y activó el sistema (adapter simulado). La
-- fecha real de activación o retiro no quedó guardada: se usa la de creación.
UPDATE "rule_set_versions"
  SET "status" = CASE WHEN "active" THEN 'ACTIVE' ELSE 'RETIRED' END::"rule_set_version_status",
      "activated_at" = "created_at",
      "retired_at" = CASE WHEN "active" THEN NULL ELSE "created_at" END,
      "updated_at" = "created_at";

-- Prisma pone `updated_at` en cada escritura; sin valor por defecto en la base.
ALTER TABLE "rule_set_versions" ALTER COLUMN "updated_at" DROP DEFAULT;

DROP INDEX "rule_set_versions_one_active";
ALTER TABLE "rule_set_versions" DROP COLUMN "active", DROP COLUMN "content";

CREATE TABLE "rule_set_weights" (
    "rule_set_version_id" TEXT NOT NULL,
    "profile" "scoring_profile" NOT NULL,
    "dimension" "scoring_dimension" NOT NULL,
    "axis" "scoring_axis" NOT NULL,
    "value" INTEGER NOT NULL,

    -- Empieza por la versión: también es el índice de la FK.
    CONSTRAINT "rule_set_weights_pkey" PRIMARY KEY ("rule_set_version_id","profile","dimension","axis"),
    CONSTRAINT "rule_set_weights_value_check" CHECK ("value" BETWEEN 0 AND 100)
);

CREATE INDEX "rule_set_versions_created_by_id_idx" ON "rule_set_versions"("created_by_id");
CREATE INDEX "rule_set_versions_activated_by_id_idx" ON "rule_set_versions"("activated_by_id");

ALTER TABLE "rule_set_versions" ADD CONSTRAINT "rule_set_versions_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "rule_set_versions" ADD CONSTRAINT "rule_set_versions_activated_by_id_fkey" FOREIGN KEY ("activated_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "rule_set_weights" ADD CONSTRAINT "rule_set_weights_rule_set_version_id_fkey" FOREIGN KEY ("rule_set_version_id") REFERENCES "rule_set_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- A lo sumo una versión activa y un borrador, también ante peticiones simultáneas.
CREATE UNIQUE INDEX "rule_set_versions_one_active_one_draft"
  ON "rule_set_versions"("status") WHERE "status" IN ('ACTIVE', 'DRAFT');

ALTER TABLE "rule_set_versions"
  -- Activada (activa o retirada) si y solo si tiene fecha de activación; quién
  -- la activó solo puede existir si se activó.
  ADD CONSTRAINT "rule_set_versions_activated_check" CHECK (
    ("status" <> 'DRAFT') = ("activated_at" IS NOT NULL)
    AND ("activated_by_id" IS NULL OR "activated_at" IS NOT NULL)
  ),
  -- Retirada si y solo si tiene fecha de retiro.
  ADD CONSTRAINT "rule_set_versions_retired_check" CHECK (
    ("status" = 'RETIRED') = ("retired_at" IS NOT NULL)
  );

-- Una versión activa o retirada no cambia: lo único permitido es retirar la
-- activa. La API ya lo valida; esto lo garantiza aunque alguien escriba directo
-- en la base. `FOR SHARE` espera a una activación en curso, así que un cambio de
-- pesos no se cuela entre la validación y la activación.
CREATE FUNCTION "rule_set_version_is_draft"(version_id TEXT) RETURNS BOOLEAN AS $$
  SELECT COALESCE(
    (SELECT "status" = 'DRAFT' FROM "rule_set_versions" WHERE "id" = version_id FOR SHARE),
    false
  );
$$ LANGUAGE sql;

CREATE FUNCTION "rule_set_versions_reject_closed_change"() RETURNS trigger AS $$
BEGIN
  IF OLD."status" = 'DRAFT' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."status" = 'ACTIVE' AND NEW."status" = 'RETIRED'
    AND NEW."id" = OLD."id" AND NEW."number" = OLD."number"
    AND NEW."is_sample" = OLD."is_sample"
    AND NEW."created_by_id" IS NOT DISTINCT FROM OLD."created_by_id"
    AND NEW."activated_at" = OLD."activated_at"
    AND NEW."activated_by_id" IS NOT DISTINCT FROM OLD."activated_by_id"
    AND NEW."created_at" = OLD."created_at" THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'rule set version % is % and cannot change', OLD."id", OLD."status"
    USING ERRCODE = 'object_not_in_prerequisite_state';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "rule_set_versions_immutable_when_closed"
  BEFORE UPDATE OR DELETE ON "rule_set_versions"
  FOR EACH ROW EXECUTE FUNCTION "rule_set_versions_reject_closed_change"();

CREATE FUNCTION "rule_set_weights_reject_closed_change"() RETURNS trigger AS $$
BEGIN
  IF (TG_OP <> 'INSERT' AND NOT "rule_set_version_is_draft"(OLD."rule_set_version_id"))
    OR (TG_OP <> 'DELETE' AND NOT "rule_set_version_is_draft"(NEW."rule_set_version_id")) THEN
    RAISE EXCEPTION 'weights of an active or retired rule set version cannot change'
      USING ERRCODE = 'object_not_in_prerequisite_state';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "rule_set_weights_immutable_when_closed"
  BEFORE INSERT OR UPDATE OR DELETE ON "rule_set_weights"
  FOR EACH ROW EXECUTE FUNCTION "rule_set_weights_reject_closed_change"();

-- Un cálculo nunca apunta a un borrador: se calcula con la versión activa.
CREATE FUNCTION "calculations_reject_draft_rule_set"() RETURNS trigger AS $$
BEGIN
  IF NEW."rule_set_version_id" IS NOT NULL
    AND "rule_set_version_is_draft"(NEW."rule_set_version_id") THEN
    RAISE EXCEPTION 'a calculation cannot use a draft rule set version'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "calculations_rule_set_not_draft"
  BEFORE INSERT OR UPDATE OF "rule_set_version_id" ON "calculations"
  FOR EACH ROW EXECUTE FUNCTION "calculations_reject_draft_rule_set"();

COMMIT;
