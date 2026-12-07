-- PF-98: dimensión y ejes de cada pregunta, y puntos (1–5) y evidencia (E1–E5)
-- de cada opción. Escrita a mano para envolverla en una transacción y agregar los
-- CHECK y triggers que Prisma no genera. No destructiva: las versiones ya
-- publicadas quedan con sus preguntas informativas (sin dimensión).
BEGIN;

-- CreateEnum
CREATE TYPE "evidence_level" AS ENUM ('E1', 'E2', 'E3', 'E4', 'E5');

-- AlterTable
ALTER TABLE "answer_options" ADD COLUMN     "evidence" "evidence_level";

-- AlterTable
ALTER TABLE "questions" ADD COLUMN     "dimension" "scoring_dimension";

-- CreateTable
CREATE TABLE "question_axes" (
    "question_id" TEXT NOT NULL,
    "axis" "scoring_axis" NOT NULL,

    CONSTRAINT "question_axes_pkey" PRIMARY KEY ("question_id","axis")
);

-- CreateTable
CREATE TABLE "answer_option_scores" (
    "answer_option_id" TEXT NOT NULL,
    "question_id" TEXT NOT NULL,
    "axis" "scoring_axis" NOT NULL,
    "points" INTEGER NOT NULL,

    CONSTRAINT "answer_option_scores_pkey" PRIMARY KEY ("answer_option_id","axis")
);

-- CreateIndex
CREATE INDEX "answer_option_scores_answer_option_id_question_id_idx" ON "answer_option_scores"("answer_option_id", "question_id");

-- CreateIndex
CREATE INDEX "answer_option_scores_question_id_axis_idx" ON "answer_option_scores"("question_id", "axis");

-- AddForeignKey
ALTER TABLE "question_axes" ADD CONSTRAINT "question_axes_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "answer_option_scores" ADD CONSTRAINT "answer_option_scores_answer_option_id_question_id_fkey" FOREIGN KEY ("answer_option_id", "question_id") REFERENCES "answer_options"("id", "question_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "answer_option_scores" ADD CONSTRAINT "answer_option_scores_question_id_axis_fkey" FOREIGN KEY ("question_id", "axis") REFERENCES "question_axes"("question_id", "axis") ON DELETE CASCADE ON UPDATE CASCADE;

-- Puntos en la escala fija 1–5.
ALTER TABLE "answer_option_scores"
  ADD CONSTRAINT "answer_option_scores_points_check" CHECK ("points" BETWEEN 1 AND 5);

-- Una pregunta de texto libre (y por lo tanto de voz) es siempre informativa.
ALTER TABLE "questions"
  ADD CONSTRAINT "questions_dimension_check" CHECK ("dimension" IS NULL OR "type" <> 'FREE_TEXT');

-- Ejes y evidencia solo en una pregunta con dimensión. Los puntos dependen del
-- eje (FK compuesta), así que una pregunta informativa o de texto libre nunca
-- tiene puntos. Al revés, una pregunta con ejes no puede quedar sin dimensión.
CREATE FUNCTION "question_is_scored"(question_id TEXT) RETURNS BOOLEAN AS $$
  SELECT COALESCE(
    (SELECT "dimension" IS NOT NULL AND "type" <> 'FREE_TEXT' FROM "questions" WHERE "id" = question_id),
    false
  );
$$ LANGUAGE sql;

CREATE FUNCTION "question_axes_require_scored_question"() RETURNS trigger AS $$
BEGIN
  IF NOT "question_is_scored"(NEW."question_id") THEN
    RAISE EXCEPTION 'question % has no dimension and cannot have axes', NEW."question_id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "question_axes_scored_question"
  BEFORE INSERT OR UPDATE ON "question_axes"
  FOR EACH ROW EXECUTE FUNCTION "question_axes_require_scored_question"();

CREATE FUNCTION "answer_options_evidence_requires_scored_question"() RETURNS trigger AS $$
BEGIN
  IF NEW."evidence" IS NOT NULL AND NOT "question_is_scored"(NEW."question_id") THEN
    RAISE EXCEPTION 'option % belongs to a question without dimension and cannot have evidence', NEW."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "answer_options_evidence_scored_question"
  BEFORE INSERT OR UPDATE ON "answer_options"
  FOR EACH ROW EXECUTE FUNCTION "answer_options_evidence_requires_scored_question"();

CREATE FUNCTION "questions_keep_scoring_consistent"() RETURNS trigger AS $$
BEGIN
  IF (NEW."dimension" IS NULL OR NEW."type" = 'FREE_TEXT')
    AND (
      EXISTS (SELECT 1 FROM "question_axes" WHERE "question_id" = NEW."id")
      OR EXISTS (SELECT 1 FROM "answer_options" WHERE "question_id" = NEW."id" AND "evidence" IS NOT NULL)
    ) THEN
    RAISE EXCEPTION 'question % has scoring data and needs a dimension', NEW."id"
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "questions_scoring_consistent"
  BEFORE UPDATE OF "dimension", "type" ON "questions"
  FOR EACH ROW EXECUTE FUNCTION "questions_keep_scoring_consistent"();

-- Igual que preguntas y opciones: lo de una versión publicada no cambia.
CREATE FUNCTION "question_version_is_published"(question_id TEXT) RETURNS BOOLEAN AS $$
  SELECT "questionnaire_version_is_published"(
    (SELECT "questionnaire_version_id" FROM "questions" WHERE "id" = question_id)
  );
$$ LANGUAGE sql;

CREATE FUNCTION "question_scoring_reject_published_change"() RETURNS trigger AS $$
BEGIN
  IF (TG_OP <> 'INSERT' AND "question_version_is_published"(OLD."question_id"))
    OR (TG_OP <> 'DELETE' AND "question_version_is_published"(NEW."question_id")) THEN
    RAISE EXCEPTION 'scoring of a published questionnaire version cannot change'
      USING ERRCODE = 'object_not_in_prerequisite_state';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "question_axes_immutable_when_published"
  BEFORE INSERT OR UPDATE OR DELETE ON "question_axes"
  FOR EACH ROW EXECUTE FUNCTION "question_scoring_reject_published_change"();

CREATE TRIGGER "answer_option_scores_immutable_when_published"
  BEFORE INSERT OR UPDATE OR DELETE ON "answer_option_scores"
  FOR EACH ROW EXECUTE FUNCTION "question_scoring_reject_published_change"();

COMMIT;
