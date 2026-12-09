import type {
  AnswerCertainty,
  AnswerKind,
  FactValue,
  Question,
} from "@/lib/api/types";

/**
 * Cómo va respondiendo el cliente (PF-106). `UNKNOWN` es solo de la pantalla:
 * eligió "No sé" y falta que aclare por qué; hasta entonces no se guarda.
 */
export type DraftKind = AnswerKind | "UNKNOWN";

export interface Draft {
  text: string;
  optionIds: string[];
  kind: DraftKind;
  /** Solo con opciones elegidas y si la pregunta la pide. */
  certainty: AnswerCertainty | null;
  /** Sí / No / No sé de la pregunta adicional (PF-107), solo con opciones. */
  fact: FactValue | null;
}

export const toDraft = (question: Question): Draft => ({
  text: question.answer?.text ?? "",
  optionIds: question.answer?.optionIds ?? [],
  kind: question.answer?.kind ?? "ANSWERED",
  certainty: question.answer?.certainty ?? null,
  fact: question.answer?.fact ?? null,
});

export const draftPrint = (draft: Draft) =>
  JSON.stringify([
    draft.text.trim(),
    [...draft.optionIds].sort(),
    draft.kind,
    draft.certainty,
    draft.fact,
  ]);

/** Sin nada elegido ni escrito, ni "No sé" ni "No aplica". */
export const isEmptyDraft = (draft: Draft | undefined) =>
  !draft ||
  (draft.kind === "ANSWERED" &&
    draft.text.trim() === "" &&
    draft.optionIds.length === 0);

/** Falta la certeza de las opciones elegidas. */
export const needsCertainty = (question: Question, draft: Draft | undefined) =>
  !!draft &&
  question.asksCertainty &&
  draft.kind === "ANSWERED" &&
  draft.optionIds.length > 0 &&
  draft.certainty === null;

/** Lista para guardarse: la API la aceptaría tal cual. */
export const isComplete = (question: Question, draft: Draft | undefined) =>
  !!draft &&
  draft.kind !== "UNKNOWN" &&
  !isEmptyDraft(draft) &&
  !needsCertainty(question, draft);

/** Lo que se envía a la API. Solo para un borrador completo. */
export function toPayload(question: Question, draft: Draft): AnswerPayload {
  if (draft.kind !== "ANSWERED") {
    return { kind: draft.kind as Exclude<DraftKind, "ANSWERED" | "UNKNOWN"> };
  }
  if (question.type === "FREE_TEXT") return { text: draft.text.trim() };
  return {
    optionIds: draft.optionIds,
    ...(question.asksCertainty && draft.certainty && { certainty: draft.certainty }),
    ...(question.factPrompt && draft.fact && { fact: draft.fact }),
  };
}

export type AnswerPayload =
  | { text: string }
  | { optionIds: string[]; certainty?: AnswerCertainty; fact?: FactValue }
  | { kind: Exclude<AnswerKind, "ANSWERED"> };

export const FACT_LABELS: Record<FactValue, string> = {
  YES: "Sí",
  NO: "No",
  UNKNOWN: "No sé",
};

export const CERTAINTY_LABELS: Record<AnswerCertainty, string> = {
  SURE: "Es segura",
  APPROXIMATE: "Es aproximada",
};

/** Cómo se muestra cada respuesta sin opciones en la revisión. */
export const STATE_SUMMARY: Record<Exclude<AnswerKind, "ANSWERED">, string> = {
  UNKNOWN_FACT: "No sé: no tengo el dato",
  CONFIRMED_ABSENCE: "No sé: confirmo que no existe en nuestro caso",
  NOT_APPLICABLE: "No aplica a mi caso",
};
