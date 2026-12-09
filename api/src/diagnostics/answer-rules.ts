import {
  AnswerCertainty,
  AnswerKind,
  FactValue,
  QuestionType,
} from '../../generated/prisma/enums';
import {
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  type ProblemError,
  VALIDATION_FAILED_CODE,
} from '../common/problem-details';

/** Código del 422 de una respuesta que la pregunta no admite (PF-106). */
export const ANSWER_STATE_INVALID = 'ANSWER_STATE_INVALID';

export interface AnswerInput {
  text?: string;
  optionIds?: string[];
  /** Cómo se respondió (PF-106). Sin valor, `ANSWERED`. */
  kind?: AnswerKind;
  certainty?: AnswerCertainty;
  /** Respuesta al hecho de la pregunta (PF-107). Sin valor, omitido. */
  fact?: FactValue;
}

export interface AnsweredQuestion {
  type: QuestionType;
  maxLength: number | null;
  asksCertainty: boolean;
  allowsUnknown: boolean;
  allowsNotApplicable: boolean;
  /** Si recoge un hecho (PF-107). */
  factCode: string | null;
  options: { id: string }[];
}

/** Lo que se guarda de una respuesta válida. */
export interface ValidAnswer {
  /** Texto libre, u `null` en una de selección o con "No sé"/"No aplica". */
  textValue: string | null;
  optionIds: string[];
  kind: AnswerKind;
  certainty: AnswerCertainty | null;
  fact: FactValue | null;
}

/**
 * Resultado de validar. `status` separa la forma inválida (400) de una
 * respuesta bien formada que la pregunta no admite (422, PF-106).
 */
export type AnswerValidation =
  { answer: ValidAnswer } | { errors: ProblemError[]; status: 400 | 422 };

const invalid = (errors: ProblemError[]): AnswerValidation => ({
  errors,
  status: 400,
});

const notAdmitted = (error: ProblemError): AnswerValidation => ({
  errors: [error],
  status: 422,
});

/**
 * Valida una respuesta contra su pregunta. La base garantiza además que cada
 * opción sea de esa pregunta (FK compuesta) y que el estado y la certeza
 * respeten la pregunta (triggers, PF-106); aquí se da el mensaje claro.
 */
export function validateAnswer(
  question: AnsweredQuestion,
  input: AnswerInput,
): AnswerValidation {
  const kind = input.kind ?? AnswerKind.ANSWERED;
  if (kind !== AnswerKind.ANSWERED) return validateState(question, input, kind);

  const result = validateContent(question, input);
  if ('errors' in result) return result;
  if (question.asksCertainty && input.certainty === undefined) {
    return notAdmitted({
      field: 'certainty',
      code: 'CERTAINTY_REQUIRED',
      message: 'Indica si tu respuesta es segura o aproximada.',
    });
  }
  if (!question.asksCertainty && input.certainty !== undefined) {
    return notAdmitted({
      field: 'certainty',
      code: 'CERTAINTY_NOT_ALLOWED',
      message: 'Esta pregunta no pide certeza.',
    });
  }
  if (question.factCode === null && input.fact !== undefined) {
    return notAdmitted({
      field: 'fact',
      code: 'FACT_NOT_ALLOWED',
      message: 'Esta pregunta no tiene una pregunta adicional de sí o no.',
    });
  }
  return {
    answer: {
      ...result.answer,
      certainty: input.certainty ?? null,
      fact: input.fact ?? null,
    },
  };
}

/** "No sé" o "No aplica": sin opciones, texto ni certeza (PF-106). */
function validateState(
  question: AnsweredQuestion,
  input: AnswerInput,
  kind: AnswerKind,
): AnswerValidation {
  if (input.text !== undefined || input.optionIds !== undefined) {
    return invalid([
      {
        field: input.text !== undefined ? 'text' : 'optionIds',
        message: 'Con "No sé" o "No aplica" no se envían opciones ni texto.',
      },
    ]);
  }
  if (input.certainty !== undefined) {
    return notAdmitted({
      field: 'certainty',
      code: 'CERTAINTY_NOT_ALLOWED',
      message: 'La certeza solo acompaña a una opción elegida.',
    });
  }
  if (input.fact !== undefined) {
    return notAdmitted({
      field: 'fact',
      code: 'FACT_NOT_ALLOWED',
      message:
        'La pregunta adicional de sí o no solo acompaña a una opción elegida.',
    });
  }
  const unknown =
    kind === AnswerKind.UNKNOWN_FACT || kind === AnswerKind.CONFIRMED_ABSENCE;
  if (unknown && !question.allowsUnknown) {
    return notAdmitted({
      field: 'kind',
      code: 'UNKNOWN_NOT_ALLOWED',
      message: 'Esta pregunta no admite "No sé".',
    });
  }
  if (kind === AnswerKind.NOT_APPLICABLE && !question.allowsNotApplicable) {
    return notAdmitted({
      field: 'kind',
      code: 'NOT_APPLICABLE_NOT_ALLOWED',
      message: 'Esta pregunta no admite "No aplica".',
    });
  }
  return {
    answer: {
      textValue: null,
      optionIds: [],
      kind,
      certainty: null,
      fact: null,
    },
  };
}

/** Opciones o texto de una respuesta `ANSWERED`. */
function validateContent(
  question: AnsweredQuestion,
  input: AnswerInput,
):
  | { answer: Omit<ValidAnswer, 'certainty' | 'fact'> }
  | { errors: ProblemError[]; status: 400 } {
  const kind = AnswerKind.ANSWERED;
  if (question.type === QuestionType.FREE_TEXT) {
    if (input.optionIds !== undefined) {
      return {
        status: 400,
        errors: [
          {
            field: 'optionIds',
            message: 'Esta pregunta es de texto libre: no admite opciones.',
          },
        ],
      };
    }
    const text = input.text?.trim() ?? '';
    if (!text) {
      return {
        status: 400,
        errors: [
          { field: 'text', message: 'La respuesta no puede estar vacía.' },
        ],
      };
    }
    if (question.maxLength !== null && text.length > question.maxLength) {
      return {
        status: 400,
        errors: [
          {
            field: 'text',
            message: `La respuesta no puede superar ${question.maxLength} caracteres.`,
          },
        ],
      };
    }
    return { answer: { textValue: text, optionIds: [], kind } };
  }

  if (input.text !== undefined) {
    return {
      status: 400,
      errors: [
        {
          field: 'text',
          message: 'Esta pregunta es de selección: no admite texto.',
        },
      ],
    };
  }
  const optionIds = [...new Set(input.optionIds ?? [])];
  if (optionIds.length === 0) {
    return {
      status: 400,
      errors: [{ field: 'optionIds', message: 'Elige al menos una opción.' }],
    };
  }
  if (question.type === QuestionType.SINGLE_CHOICE && optionIds.length > 1) {
    return {
      status: 400,
      errors: [{ field: 'optionIds', message: 'Elige una sola opción.' }],
    };
  }
  const known = new Set(question.options.map(({ id }) => id));
  if (optionIds.some((id) => !known.has(id))) {
    return {
      status: 400,
      errors: [
        {
          field: 'optionIds',
          message: 'Alguna de las opciones no es de esta pregunta.',
        },
      ],
    };
  }
  return { answer: { textValue: null, optionIds, kind } };
}

/** La excepción de una respuesta inválida: 400 por la forma, 422 por la pregunta. */
export function answerValidationError(
  result: Extract<AnswerValidation, { errors: ProblemError[] }>,
): BadRequestException | UnprocessableEntityException {
  const body = {
    message: result.errors.map(({ message }) => message),
    errors: result.errors,
  };
  return result.status === 422
    ? new UnprocessableEntityException({ ...body, code: ANSWER_STATE_INVALID })
    : new BadRequestException({ ...body, code: VALIDATION_FAILED_CODE });
}
