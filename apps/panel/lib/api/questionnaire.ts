import "server-only";
import { callApi, type ResourceMessages } from "./client";
import type { DiagnosticFamily } from "@/lib/leads/labels";
import type { QuestionType } from "@/lib/diagnostics/labels";
import type { QuestionnaireVersionStatus } from "@/lib/questionnaire/labels";
import type {
  EvidenceLevel,
  FactCode,
  ScoringAxis,
  ScoringDimension,
} from "@/lib/rules/labels";

/** Puntos (1–5) que vale una opción en un eje (PF-98). */
export interface OptionScore {
  axis: ScoringAxis;
  points: number;
}

export interface QuestionnaireOption {
  id: string;
  text: string;
  value: string;
  position: number;
  /** Nivel de evidencia; solo en preguntas con dimensión (PF-98). */
  evidence: EvidenceLevel | null;
  scores: OptionScore[];
}

export interface QuestionnaireQuestion {
  id: string;
  code: string;
  text: string;
  type: QuestionType;
  helpText: string | null;
  required: boolean;
  maxLength: number | null;
  /** Solo texto libre: el cliente puede responder por voz (PF-86). */
  allowsVoice: boolean;
  position: number;
  /** Dimensión a la que suma; `null` = informativa (PF-98). */
  dimension: ScoringDimension | null;
  axes: ScoringAxis[];
  /** Solo puntuables (PF-106): pide certeza y admite "No sé" / "No aplica". */
  asksCertainty: boolean;
  allowsUnknown: boolean;
  allowsNotApplicable: boolean;
  /** Hecho que recoge (PF-107), con el texto de su subpregunta; o `null`. */
  factCode: FactCode | null;
  factPrompt: string | null;
  options: QuestionnaireOption[];
}

export interface QuestionnaireVersionSummary {
  id: string;
  family: DiagnosticFamily;
  versionNumber: number;
  status: QuestionnaireVersionStatus;
  isSample: boolean;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  questionCount: number;
}

export interface QuestionnaireVersionDetail
  extends Omit<QuestionnaireVersionSummary, "questionCount"> {
  questions: QuestionnaireQuestion[];
}

/** Lo que se envía al crear o editar una pregunta (la pregunta completa). */
export interface QuestionInput {
  code: string;
  text: string;
  type: QuestionType;
  helpText?: string;
  required: boolean;
  maxLength?: number;
  /** Se envía siempre: la API toma la pregunta completa y lo apaga si falta. */
  allowsVoice: boolean;
  dimension: ScoringDimension | null;
  axes: ScoringAxis[];
  /** Se envían siempre (PF-106); solo valen con dimensión. */
  asksCertainty: boolean;
  allowsUnknown: boolean;
  allowsNotApplicable: boolean;
  /** Se envían siempre (PF-107); solo valen con dimensión y van juntos. */
  factCode: FactCode | null;
  factPrompt: string | null;
  options: {
    text: string;
    value: string;
    evidence: EvidenceLevel | null;
    scores: OptionScore[];
  }[];
}

const MESSAGES: ResourceMessages = {
  notFound: "No encontramos esa versión del cuestionario. Recarga la página.",
};

const base = (versionId: string) =>
  `/questionnaire-versions/${encodeURIComponent(versionId)}`;

/** La versión más reciente de una familia con ese estado, o `null`. */
export async function latestVersion(
  token: string,
  family: DiagnosticFamily,
  status: QuestionnaireVersionStatus,
): Promise<QuestionnaireVersionSummary | null> {
  const params = new URLSearchParams({
    page: "1",
    pageSize: "1",
    family,
    status,
  });
  const { data } = await callApi<{ data: QuestionnaireVersionSummary[] }>(
    token,
    `/questionnaire-versions?${params}`,
    MESSAGES,
  );
  return data[0] ?? null;
}

export function getVersion(
  token: string,
  versionId: string,
): Promise<QuestionnaireVersionDetail> {
  return callApi(token, base(versionId), MESSAGES);
}

/** Con `sourceVersionId`, clona esa versión publicada (PF-121). */
export function createDraft(
  token: string,
  family: DiagnosticFamily,
  sourceVersionId?: string,
): Promise<QuestionnaireVersionDetail> {
  return callApi(token, "/questionnaire-versions", MESSAGES, {
    method: "POST",
    body: JSON.stringify({ family, sourceVersionId }),
  });
}

/** Descarta un borrador con sus preguntas (PF-121). */
export function deleteDraft(token: string, versionId: string): Promise<void> {
  return callApi(
    token,
    base(versionId),
    { notFound: "Ese borrador ya no existe. Recarga la página." },
    { method: "DELETE" },
  );
}

export function addQuestion(
  token: string,
  versionId: string,
  question: QuestionInput,
): Promise<QuestionnaireQuestion> {
  return callApi(token, `${base(versionId)}/questions`, MESSAGES, {
    method: "POST",
    body: JSON.stringify(question),
  });
}

export function updateQuestion(
  token: string,
  versionId: string,
  questionId: string,
  question: QuestionInput,
): Promise<QuestionnaireQuestion> {
  return callApi(
    token,
    `${base(versionId)}/questions/${encodeURIComponent(questionId)}`,
    { notFound: "No encontramos esa pregunta. Recarga la página." },
    { method: "PUT", body: JSON.stringify(question) },
  );
}

export function deleteQuestion(
  token: string,
  versionId: string,
  questionId: string,
): Promise<void> {
  return callApi(
    token,
    `${base(versionId)}/questions/${encodeURIComponent(questionId)}`,
    { notFound: "Esa pregunta ya no existe. Recarga la página." },
    { method: "DELETE" },
  );
}

export function reorderQuestions(
  token: string,
  versionId: string,
  questionIds: string[],
): Promise<QuestionnaireVersionDetail> {
  return callApi(token, `${base(versionId)}/question-order`, MESSAGES, {
    method: "PUT",
    body: JSON.stringify({ questionIds }),
  });
}

export function publishVersion(
  token: string,
  versionId: string,
): Promise<QuestionnaireVersionDetail> {
  return callApi(token, `${base(versionId)}/publication`, MESSAGES, {
    method: "POST",
  });
}
