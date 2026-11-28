-- Quita la familia Profesional (decisión de José, 2026-11-28): el sitio nunca
-- la ofreció, y lo que llegó con ese valor venía de su opción "Evento".
-- Postgres no borra un valor de un enum: se crea el tipo de nuevo. Todo en una
-- transacción: si algo falla, no queda nada a medias.
BEGIN;

-- 1. Los leads que llegaron como Profesional eran eventos.
UPDATE "leads" SET "family" = 'EVENT' WHERE "family" = 'PROFESSIONAL';

-- 2. Un borrador de Profesional no tiene diagnósticos: se borra con sus
--    preguntas y opciones (en un borrador, los triggers lo permiten).
DELETE FROM "answer_options" WHERE "question_id" IN (
  SELECT q."id" FROM "questions" q
  JOIN "questionnaire_versions" v ON v."id" = q."questionnaire_version_id"
  WHERE v."family" = 'PROFESSIONAL' AND v."status" = 'DRAFT'
);
DELETE FROM "questions" WHERE "questionnaire_version_id" IN (
  SELECT "id" FROM "questionnaire_versions"
  WHERE "family" = 'PROFESSIONAL' AND "status" = 'DRAFT'
);
DELETE FROM "questionnaire_versions"
WHERE "family" = 'PROFESSIONAL' AND "status" = 'DRAFT';

-- 3. Las versiones publicadas de Profesional (solo datos de prueba: producción
--    no existe) pasan a Evento, numeradas después de las de Evento, para que
--    sus diagnósticos sigan apuntando a lo que se respondió. Son inmutables:
--    el trigger se apaga solo para este cambio.
ALTER TABLE "questionnaire_versions"
  DISABLE TRIGGER "questionnaire_versions_immutable_when_published";
UPDATE "questionnaire_versions" v
SET "family" = 'EVENT', "version_number" = n."new_number"
FROM (
  SELECT "id",
    COALESCE(
      (SELECT max("version_number") FROM "questionnaire_versions" WHERE "family" = 'EVENT'),
      0
    ) + row_number() OVER (ORDER BY "version_number") AS "new_number"
  FROM "questionnaire_versions"
  WHERE "family" = 'PROFESSIONAL'
) n
WHERE v."id" = n."id";
ALTER TABLE "questionnaire_versions"
  ENABLE TRIGGER "questionnaire_versions_immutable_when_published";

-- 4. El tipo sin Profesional.
ALTER TYPE "diagnostic_family" RENAME TO "diagnostic_family_old";
CREATE TYPE "diagnostic_family" AS ENUM ('PROJECT', 'B2B', 'CATALOG', 'EVENT');
ALTER TABLE "leads"
  ALTER COLUMN "family" TYPE "diagnostic_family" USING "family"::text::"diagnostic_family";
ALTER TABLE "questionnaire_versions"
  ALTER COLUMN "family" TYPE "diagnostic_family" USING "family"::text::"diagnostic_family";
DROP TYPE "diagnostic_family_old";

COMMIT;
