-- PF-107: hechos de la pregunta puntuable hacia las reglas KO/COH. La pregunta
-- dice qué hecho recoge (código del catálogo y texto de su subpregunta), y la
-- respuesta y la corrección guardan el valor (Sí / No / No sé; vacío = omitido).
-- Escrita a mano para envolverla en una transacción y agregar los CHECK y
-- triggers que Prisma no genera. No destructiva: columnas nuevas que admiten
-- nulo. Agregar columnas no dispara los triggers de inmutabilidad (son por fila).
BEGIN;

-- CreateEnum
CREATE TYPE "fact_code" AS ENUM (
  'ACTIVE_INCOME_REPERTOIRE',
  'ASSET_EARNS_CURRENT_ROYALTIES',
  'CRITICAL_PERMITS_PENDING_NEAR_DATE',
  'ROYALTY_OR_RIGHTS_MODEL',
  'SOLO_BY_DESIGN',
  'SEPARATES_TOURISM_IMPACT_FROM_REVENUE',
  'SEPARATES_LAYER_ONE_FROM_EXTERNAL_IMPACT',
  'CLEAR_COMPOSITION_RECORDING_SPLIT',
  'OWN_AUDIENCE_COMMUNITY',
  'HYBRID_COMPANY_WITH_AUDIENCE'
);

-- CreateEnum
CREATE TYPE "fact_value" AS ENUM ('YES', 'NO', 'UNKNOWN');

-- AlterTable
ALTER TABLE "questions" ADD COLUMN     "fact_code" "fact_code",
ADD COLUMN     "fact_prompt" VARCHAR(500);

-- AlterTable
ALTER TABLE "answers" ADD COLUMN     "fact" "fact_value";

-- AlterTable
ALTER TABLE "answer_corrections" ADD COLUMN     "fact" "fact_value";

-- El hecho va con su texto, solo en preguntas puntuables (con dimensión).
ALTER TABLE "questions"
  ADD CONSTRAINT "questions_fact_check" CHECK (
    ("fact_code" IS NULL AND "fact_prompt" IS NULL)
    OR ("fact_code" IS NOT NULL AND btrim("fact_prompt") <> '' AND "dimension" IS NOT NULL)
  );

-- Solo una respuesta con opciones lleva el hecho.
ALTER TABLE "answers"
  ADD CONSTRAINT "answers_kind_fact_check" CHECK ("kind" = 'ANSWERED' OR "fact" IS NULL);
ALTER TABLE "answer_corrections"
  ADD CONSTRAINT "answer_corrections_kind_fact_check" CHECK ("kind" = 'ANSWERED' OR "fact" IS NULL);

-- El hecho solo si la pregunta lo recoge. El código no cambia una vez
-- publicada la versión, que es lo único que se responde.
CREATE FUNCTION "answer_fact_check"(question_id TEXT, fact "fact_value")
RETURNS VOID AS $$
BEGIN
  IF fact IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "questions" WHERE "id" = question_id AND "fact_code" IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'question % does not collect a fact', question_id
      USING ERRCODE = 'check_violation';
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION "answers_check_fact"() RETURNS trigger AS $$
BEGIN
  PERFORM "answer_fact_check"(NEW."question_id", NEW."fact");
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "answers_fact"
  BEFORE INSERT OR UPDATE OF "fact", "question_id" ON "answers"
  FOR EACH ROW EXECUTE FUNCTION "answers_check_fact"();

-- Las correcciones son de solo inserción (`answer_corrections_reject_changes`).
CREATE TRIGGER "answer_corrections_fact"
  BEFORE INSERT ON "answer_corrections"
  FOR EACH ROW EXECUTE FUNCTION "answers_check_fact"();

COMMIT;
