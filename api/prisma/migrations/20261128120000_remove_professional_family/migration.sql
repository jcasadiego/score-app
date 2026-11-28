-- Quita la familia Profesional (decisión de José, 2026-11-28): el sitio nunca
-- la ofreció, y lo que llegó con ese valor venía de su opción "Evento".
-- Postgres no borra un valor de un enum: se crea el tipo de nuevo. Todo en una
-- transacción: si algo falla, no queda nada a medias.
--
-- Excepción puntual a la inmutabilidad del cuestionario publicado (solo datos
-- de prueba: producción no existe). Queda en la bitácora al final.
BEGIN;

CREATE TEMP TABLE "removed_family_counts" ON COMMIT DROP AS
SELECT
  (SELECT count(*) FROM "leads" WHERE "family" = 'PROFESSIONAL') AS "leads",
  (SELECT count(*) FROM "questionnaire_versions" v
    WHERE v."family" = 'PROFESSIONAL'
      AND NOT EXISTS (SELECT 1 FROM "diagnostics" d WHERE d."questionnaire_version_id" = v."id")
  ) AS "versions_deleted",
  (SELECT count(*) FROM "questionnaire_versions" v
    WHERE v."family" = 'PROFESSIONAL'
      AND EXISTS (SELECT 1 FROM "diagnostics" d WHERE d."questionnaire_version_id" = v."id")
  ) AS "versions_moved";

-- 1. Los leads que llegaron como Profesional eran eventos.
UPDATE "leads" SET "family" = 'EVENT' WHERE "family" = 'PROFESSIONAL';

-- 2. Las versiones de Profesional que ningún diagnóstico respondió se borran
--    con sus preguntas y opciones. Los triggers de inmutabilidad se apagan
--    solo dentro de esta transacción.
ALTER TABLE "questionnaire_versions"
  DISABLE TRIGGER "questionnaire_versions_immutable_when_published";
ALTER TABLE "questions" DISABLE TRIGGER "questions_immutable_when_published";
ALTER TABLE "answer_options"
  DISABLE TRIGGER "answer_options_immutable_when_published";

CREATE TEMP TABLE "unused_professional_versions" ON COMMIT DROP AS
SELECT v."id" FROM "questionnaire_versions" v
WHERE v."family" = 'PROFESSIONAL'
  AND NOT EXISTS (SELECT 1 FROM "diagnostics" d WHERE d."questionnaire_version_id" = v."id");

DELETE FROM "answer_options" WHERE "question_id" IN (
  SELECT "id" FROM "questions"
  WHERE "questionnaire_version_id" IN (SELECT "id" FROM "unused_professional_versions")
);
DELETE FROM "questions"
WHERE "questionnaire_version_id" IN (SELECT "id" FROM "unused_professional_versions");
DELETE FROM "questionnaire_versions"
WHERE "id" IN (SELECT "id" FROM "unused_professional_versions");

-- 3. Las que sí respondió algún diagnóstico pasan a Evento, para que esos
--    diagnósticos sigan apuntando a lo que se respondió. Van con los números
--    más bajos y las de Evento suben: la vigente de Evento (la publicada más
--    alta) sigue siendo una de Evento. En dos pasos, para no chocar con el
--    índice único (familia, número).
UPDATE "questionnaire_versions" v
SET "version_number" = v."version_number" + 100000
WHERE v."family" = 'EVENT';
UPDATE "questionnaire_versions" v
SET "version_number" = v."version_number" - 100000
  + (SELECT count(*) FROM "questionnaire_versions" WHERE "family" = 'PROFESSIONAL')
WHERE v."family" = 'EVENT';
UPDATE "questionnaire_versions" v
SET "family" = 'EVENT', "version_number" = n."new_number"
FROM (
  SELECT "id", row_number() OVER (ORDER BY "version_number") AS "new_number"
  FROM "questionnaire_versions"
  WHERE "family" = 'PROFESSIONAL'
) n
WHERE v."id" = n."id";

ALTER TABLE "questionnaire_versions"
  ENABLE TRIGGER "questionnaire_versions_immutable_when_published";
ALTER TABLE "questions" ENABLE TRIGGER "questions_immutable_when_published";
ALTER TABLE "answer_options"
  ENABLE TRIGGER "answer_options_immutable_when_published";

-- 4. El tipo sin Profesional.
ALTER TYPE "diagnostic_family" RENAME TO "diagnostic_family_old";
CREATE TYPE "diagnostic_family" AS ENUM ('PROJECT', 'B2B', 'CATALOG', 'EVENT');
ALTER TABLE "leads"
  ALTER COLUMN "family" TYPE "diagnostic_family" USING "family"::text::"diagnostic_family";
ALTER TABLE "questionnaire_versions"
  ALTER COLUMN "family" TYPE "diagnostic_family" USING "family"::text::"diagnostic_family";
DROP TYPE "diagnostic_family_old";

-- 5. Evidencia: solo conteos, nunca datos de los leads.
INSERT INTO "audit_logs" ("id", "actor_type", "action", "entity", "data")
SELECT
  gen_random_uuid()::text, 'SYSTEM', 'DIAGNOSTIC_FAMILY_REMOVED', 'DiagnosticFamily',
  jsonb_build_object(
    'family', 'PROFESSIONAL',
    'movedTo', 'EVENT',
    'migration', '20261128120000_remove_professional_family',
    'leads', "leads",
    'versionsDeleted', "versions_deleted",
    'versionsMoved', "versions_moved"
  )
FROM "removed_family_counts";

COMMIT;
