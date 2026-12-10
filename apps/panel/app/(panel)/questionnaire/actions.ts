"use server";

import { revalidatePath } from "next/cache";
import { verifySession } from "@/lib/auth/dal";
import { getToken, renewSessionIfNeeded } from "@/lib/auth/session";
import { redirectIfSessionExpired } from "@/lib/auth/expire-session";
import { ApiError, type ApiFieldError } from "@/lib/api/errors";
import {
  addQuestion,
  createDraft,
  deleteDraft,
  deleteQuestion,
  publishVersion,
  reorderQuestions,
  updateQuestion,
  type QuestionInput,
} from "@/lib/api/questionnaire";
import { isFamily } from "@/lib/leads/labels";
import {
  AXES,
  isAxis,
  isDimension,
  isEvidence,
  isFactCode,
  POINTS_MAX,
  POINTS_MIN,
  type ScoringAxis,
} from "@/lib/rules/labels";
import {
  FACT_PROMPT_MAX,
  FREE_TEXT_MAX_LENGTH,
  isQuestionType,
  MAX_OPTIONS,
} from "@/lib/questionnaire/labels";

export interface QuestionnaireActionResult {
  ok: boolean;
  error?: string;
  /** Detalle por campo de la API (qué le falta a la versión o a la pregunta). */
  errors?: ApiFieldError[];
}

const PATH = "/questionnaire";

async function sessionToken(): Promise<string> {
  await verifySession();
  const token = await getToken();
  if (!token) {
    throw new ApiError(401, "Tu sesión expiró. Vuelve a iniciar sesión.");
  }
  await renewSessionIfNeeded();
  return token;
}

function isId(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 64;
}

/**
 * Una Server Action es un endpoint público: no se confía en los tipos. Aquí
 * solo se arma la forma; las reglas (largos, opciones, códigos) las valida la
 * API, que es la que decide.
 */
function toQuestionInput(raw: unknown): QuestionInput | null {
  if (typeof raw !== "object" || raw === null) return null;
  const q = raw as Record<string, unknown>;
  if (
    typeof q.code !== "string" ||
    typeof q.text !== "string" ||
    !isQuestionType(q.type) ||
    typeof q.required !== "boolean" ||
    !Array.isArray(q.options) ||
    q.options.length > MAX_OPTIONS
  ) {
    return null;
  }
  const isFreeText = q.type === "FREE_TEXT";
  const dimension = !isFreeText && isDimension(q.dimension) ? q.dimension : null;
  const axes: ScoringAxis[] =
    dimension && Array.isArray(q.axes)
      ? AXES.filter((axis) => (q.axes as unknown[]).includes(axis))
      : [];
  const options = q.options.map((raw) => {
    const o = (typeof raw === "object" && raw !== null ? raw : {}) as Record<
      string,
      unknown
    >;
    const scores = Array.isArray(o.scores)
      ? o.scores.flatMap((s) => {
          const score = (s ?? {}) as Record<string, unknown>;
          return isAxis(score.axis) &&
            axes.includes(score.axis) &&
            Number.isInteger(score.points) &&
            (score.points as number) >= POINTS_MIN &&
            (score.points as number) <= POINTS_MAX
            ? [{ axis: score.axis, points: score.points as number }]
            : [];
        })
      : [];
    return {
      text: String(o.text ?? ""),
      value: String(o.value ?? ""),
      evidence: dimension && isEvidence(o.evidence) ? o.evidence : null,
      scores: dimension ? scores : [],
    };
  });
  const helpText =
    typeof q.helpText === "string" && q.helpText.trim()
      ? q.helpText.trim()
      : undefined;
  const maxLength =
    isFreeText &&
    Number.isInteger(q.maxLength) &&
    (q.maxLength as number) >= 1 &&
    (q.maxLength as number) <= FREE_TEXT_MAX_LENGTH
      ? (q.maxLength as number)
      : undefined;
  return {
    code: q.code.trim(),
    text: q.text,
    type: q.type,
    helpText,
    required: q.required,
    maxLength,
    allowsVoice: isFreeText && q.allowsVoice === true,
    dimension,
    axes,
    // Certeza, "No sé" y "No aplica" solo en una puntuable (PF-106).
    asksCertainty: !!dimension && q.asksCertainty === true,
    allowsUnknown: !!dimension && q.allowsUnknown === true,
    allowsNotApplicable: !!dimension && q.allowsNotApplicable === true,
    // El hecho (PF-107), también solo en una puntuable y con su texto: si
    // falta uno de los dos, la API responde con el error del campo.
    factCode: dimension && isFactCode(q.factCode) ? q.factCode : null,
    factPrompt:
      dimension && isFactCode(q.factCode) && typeof q.factPrompt === "string"
        ? q.factPrompt.trim().slice(0, FACT_PROMPT_MAX) || null
        : null,
    options: isFreeText ? [] : options,
  };
}

async function failure(
  error: unknown,
  fallback: string,
): Promise<QuestionnaireActionResult> {
  await redirectIfSessionExpired(error);
  if (error instanceof ApiError) {
    return { ok: false, error: error.message, errors: error.errors };
  }
  return { ok: false, error: fallback };
}

/**
 * Solo Aprobador (lo valida la API). Con `sourceVersionId`, clona esa versión
 * publicada; sin ella, copia la última versión oficial publicada.
 */
export async function createDraftAction(
  family: string,
  sourceVersionId: string | null,
): Promise<QuestionnaireActionResult> {
  try {
    const token = await sessionToken();
    if (!isFamily(family)) throw new ApiError(400, "Esa familia no existe.");
    if (sourceVersionId !== null && !isId(sourceVersionId)) {
      throw new ApiError(400, "Esa versión no es válida.");
    }
    await createDraft(token, family, sourceVersionId ?? undefined);
    revalidatePath(PATH);
    return { ok: true };
  } catch (error) {
    return failure(error, "No pudimos crear el borrador. Intenta de nuevo.");
  }
}

/** Descarta el borrador con sus preguntas. Solo Aprobador (lo valida la API). */
export async function deleteDraftAction(
  versionId: string,
): Promise<QuestionnaireActionResult> {
  try {
    const token = await sessionToken();
    if (!isId(versionId)) throw new ApiError(400, "Ese borrador no es válido.");
    await deleteDraft(token, versionId);
    revalidatePath(PATH);
    return { ok: true };
  } catch (error) {
    return failure(error, "No pudimos eliminar el borrador. Intenta de nuevo.");
  }
}

/** Crea (`questionId` nulo) o reemplaza una pregunta del borrador. */
export async function saveQuestionAction(
  versionId: string,
  questionId: string | null,
  question: unknown,
): Promise<QuestionnaireActionResult> {
  try {
    const token = await sessionToken();
    const input = toQuestionInput(question);
    if (!isId(versionId) || (questionId !== null && !isId(questionId)) || !input) {
      throw new ApiError(400, "Revisa los datos de la pregunta.");
    }
    if (questionId) {
      await updateQuestion(token, versionId, questionId, input);
    } else {
      await addQuestion(token, versionId, input);
    }
    revalidatePath(PATH);
    return { ok: true };
  } catch (error) {
    return failure(error, "No pudimos guardar la pregunta. Intenta de nuevo.");
  }
}

export async function deleteQuestionAction(
  versionId: string,
  questionId: string,
): Promise<QuestionnaireActionResult> {
  try {
    const token = await sessionToken();
    if (!isId(versionId) || !isId(questionId)) {
      throw new ApiError(400, "Esa pregunta no es válida.");
    }
    await deleteQuestion(token, versionId, questionId);
    revalidatePath(PATH);
    return { ok: true };
  } catch (error) {
    return failure(error, "No pudimos quitar la pregunta. Intenta de nuevo.");
  }
}

/** Recibe todas las preguntas de la versión en el orden nuevo. */
export async function reorderQuestionsAction(
  versionId: string,
  questionIds: string[],
): Promise<QuestionnaireActionResult> {
  try {
    const token = await sessionToken();
    if (
      !isId(versionId) ||
      !Array.isArray(questionIds) ||
      questionIds.length === 0 ||
      !questionIds.every(isId)
    ) {
      throw new ApiError(400, "No pudimos leer el orden nuevo.");
    }
    await reorderQuestions(token, versionId, questionIds);
    revalidatePath(PATH);
    return { ok: true };
  } catch (error) {
    return failure(error, "No pudimos reordenar. Intenta de nuevo.");
  }
}

export async function publishVersionAction(
  versionId: string,
): Promise<QuestionnaireActionResult> {
  try {
    const token = await sessionToken();
    if (!isId(versionId)) throw new ApiError(400, "Esa versión no es válida.");
    await publishVersion(token, versionId);
    revalidatePath(PATH);
    revalidatePath("/diagnostics");
    return { ok: true };
  } catch (error) {
    return failure(error, "No pudimos publicar la versión. Intenta de nuevo.");
  }
}
