-- PF-106: certeza, "No sé" y "No aplica". La pregunta puntuable dice qué ofrece
-- (tres banderas) y la respuesta y la corrección guardan cómo se respondió
-- (`kind`) y la certeza. Escrita a mano para envolverla en una transacción y
-- agregar los CHECK y triggers que Prisma no genera. No destructiva: las filas
-- existentes quedan como `ANSWERED`, sin certeza, y las preguntas sin banderas.
-- Agregar columnas no dispara los triggers de inmutabilidad (son por fila).
BEGIN;

-- CreateEnum
CREATE TYPE "answer_kind" AS ENUM ('ANSWERED', 'UNKNOWN_FACT', 'CONFIRMED_ABSENCE', 'NOT_APPLICABLE');

-- CreateEnum
CREATE TYPE "answer_certainty" AS ENUM ('SURE', 'APPROXIMATE');

-- AlterTable
ALTER TABLE "answer_corrections" ADD COLUMN     "certainty" "answer_certainty",
ADD COLUMN     "kind" "answer_kind" NOT NULL DEFAULT 'ANSWERED';

-- AlterTable
ALTER TABLE "answers" ADD COLUMN     "certainty" "answer_certainty",
ADD COLUMN     "kind" "answer_kind" NOT NULL DEFAULT 'ANSWERED';

-- AlterTable
ALTER TABLE "questions" ADD COLUMN     "allows_not_applicable" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "allows_unknown" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "asks_certainty" BOOLEAN NOT NULL DEFAULT false;

-- Las banderas son de preguntas puntuables (con dimensión; nunca texto libre,
-- por `questions_dimension_check`).
ALTER TABLE "questions"
  ADD CONSTRAINT "questions_answer_states_check" CHECK (
    "dimension" IS NOT NULL
    OR NOT ("asks_certainty" OR "allows_unknown" OR "allows_not_applicable")
  );

-- Solo una respuesta con opciones o texto lleva texto o certeza.
ALTER TABLE "answers"
  ADD CONSTRAINT "answers_kind_text_check" CHECK ("kind" = 'ANSWERED' OR "text_value" IS NULL),
  ADD CONSTRAINT "answers_kind_certainty_check" CHECK ("kind" = 'ANSWERED' OR "certainty" IS NULL);
ALTER TABLE "answer_corrections"
  ADD CONSTRAINT "answer_corrections_kind_text_check" CHECK ("kind" = 'ANSWERED' OR "text_value" IS NULL),
  ADD CONSTRAINT "answer_corrections_kind_certainty_check" CHECK ("kind" = 'ANSWERED' OR "certainty" IS NULL);

-- Cada estado solo si la pregunta lo permite, y la certeza solo (y siempre) en
-- una respuesta con opciones de una pregunta que la pide. Las banderas no
-- cambian una vez publicada la versión, que es lo único que se responde.
CREATE FUNCTION "answer_state_check"(question_id TEXT, kind "answer_kind", certainty "answer_certainty")
RETURNS VOID AS $$
DECLARE
  q RECORD;
BEGIN
  SELECT "asks_certainty", "allows_unknown", "allows_not_applicable"
    INTO q FROM "questions" WHERE "id" = question_id;
  IF NOT FOUND THEN
    RETURN; -- La FK lo rechaza.
  END IF;
  IF kind IN ('UNKNOWN_FACT', 'CONFIRMED_ABSENCE') AND NOT q."allows_unknown" THEN
    RAISE EXCEPTION 'question % does not allow an unknown answer', question_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF kind = 'NOT_APPLICABLE' AND NOT q."allows_not_applicable" THEN
    RAISE EXCEPTION 'question % does not allow a not applicable answer', question_id
      USING ERRCODE = 'check_violation';
  END IF;
  IF kind = 'ANSWERED' AND (certainty IS NOT NULL) <> q."asks_certainty" THEN
    RAISE EXCEPTION 'certainty of question % does not match its configuration', question_id
      USING ERRCODE = 'check_violation';
  END IF;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION "answers_check_state"() RETURNS trigger AS $$
BEGIN
  PERFORM "answer_state_check"(NEW."question_id", NEW."kind", NEW."certainty");
  IF TG_OP = 'UPDATE' AND NEW."kind" <> 'ANSWERED'
    AND EXISTS (SELECT 1 FROM "answer_selections" WHERE "answer_id" = NEW."id") THEN
    RAISE EXCEPTION 'answer % has selections and must stay ANSWERED', NEW."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "answers_state"
  BEFORE INSERT OR UPDATE OF "kind", "certainty", "question_id" ON "answers"
  FOR EACH ROW EXECUTE FUNCTION "answers_check_state"();

CREATE FUNCTION "answer_corrections_check_state"() RETURNS trigger AS $$
BEGIN
  PERFORM "answer_state_check"(NEW."question_id", NEW."kind", NEW."certainty");
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Las correcciones son de solo inserción (`answer_corrections_reject_changes`).
CREATE TRIGGER "answer_corrections_state"
  BEFORE INSERT ON "answer_corrections"
  FOR EACH ROW EXECUTE FUNCTION "answer_corrections_check_state"();

-- Solo una respuesta (o corrección) `ANSWERED` tiene opciones elegidas.
CREATE FUNCTION "answer_selections_require_answered"() RETURNS trigger AS $$
BEGIN
  IF (SELECT "kind" FROM "answers" WHERE "id" = NEW."answer_id") <> 'ANSWERED' THEN
    RAISE EXCEPTION 'answer % is not ANSWERED and cannot have selections', NEW."answer_id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "answer_selections_answered"
  BEFORE INSERT OR UPDATE ON "answer_selections"
  FOR EACH ROW EXECUTE FUNCTION "answer_selections_require_answered"();

CREATE FUNCTION "answer_correction_selections_require_answered"() RETURNS trigger AS $$
BEGIN
  IF (SELECT "kind" FROM "answer_corrections" WHERE "id" = NEW."correction_id") <> 'ANSWERED' THEN
    RAISE EXCEPTION 'correction % is not ANSWERED and cannot have selections', NEW."correction_id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "answer_correction_selections_answered"
  BEFORE INSERT ON "answer_correction_selections"
  FOR EACH ROW EXECUTE FUNCTION "answer_correction_selections_require_answered"();

COMMIT;
