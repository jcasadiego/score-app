import { Prisma } from '../../generated/prisma/client';
import { type FactValue, QuestionType } from '../../generated/prisma/enums';
import type {
  ScoringAnswer,
  ScoringInput,
  ScoringMeasurement,
  ScoringSelection,
} from '../scoring-engine/scoring-engine.port';

/**
 * Arma lo que recibe el motor a partir de las respuestas efectivas: la última
 * corrección del revisor (PF-39) o, si no hay, la original, con su estado y
 * certeza (PF-106), y el hecho que recoge (PF-107). Cada pregunta va
 * por su `code` y cada opción por su `value`, que se mantienen entre versiones.
 */
const OPTION_VALUES = {
  select: { option: { select: { value: true, position: true } } },
} as const;

/** Preguntas puntuables de la versión con lo que vale cada opción (PF-98). */
const SCORED_QUESTIONS = {
  where: { dimension: { not: null }, axes: { some: {} } },
  select: {
    code: true,
    dimension: true,
    factCode: true,
    position: true,
    axes: { select: { axis: true }, orderBy: { axis: 'asc' } },
    options: {
      select: {
        value: true,
        evidence: true,
        scores: { select: { axis: true, points: true } },
      },
    },
  },
  orderBy: [{ position: 'asc' }, { id: 'asc' }],
} satisfies Prisma.QuestionnaireVersion$questionsArgs;

export async function buildScoringInput(
  tx: Prisma.TransactionClient,
  diagnosticId: string,
): Promise<ScoringInput> {
  const diagnostic = await tx.diagnostic.findUniqueOrThrow({
    where: { id: diagnosticId },
    select: {
      questionnaireVersion: {
        select: {
          family: true,
          versionNumber: true,
          questions: SCORED_QUESTIONS,
        },
      },
      answers: {
        select: {
          textValue: true,
          kind: true,
          certainty: true,
          fact: true,
          question: { select: { code: true, type: true, position: true } },
          selections: OPTION_VALUES,
          corrections: {
            select: {
              textValue: true,
              kind: true,
              certainty: true,
              fact: true,
              selections: OPTION_VALUES,
            },
            orderBy: { sequence: 'desc' },
            take: 1,
          },
        },
      },
    },
  });

  const answers: Record<string, ScoringAnswer> = {};
  /** Estado, certeza (PF-106) y hecho (PF-107) efectivos por pregunta. */
  const states = new Map<
    string,
    Pick<ScoringMeasurement, 'kind' | 'certainty'> & {
      fact: FactValue | null;
    }
  >();
  const ordered = [...diagnostic.answers].sort(
    (a, b) => a.question.position - b.question.position,
  );
  for (const answer of ordered) {
    const { code, type } = answer.question;
    const effective = answer.corrections[0] ?? answer;
    states.set(code, {
      kind: effective.kind,
      certainty: effective.certainty,
      fact: effective.fact,
    });
    if (type === QuestionType.FREE_TEXT) {
      answers[code] = effective.textValue ?? '';
      continue;
    }
    const values = effective.selections
      .map(({ option }) => option)
      .sort((a, b) => a.position - b.position)
      .map(({ value }) => value);
    answers[code] =
      type === QuestionType.SINGLE_CHOICE ? (values[0] ?? '') : values;
  }

  const measurements: ScoringMeasurement[] =
    diagnostic.questionnaireVersion.questions.map((question) => {
      const chosen = answers[question.code] ?? [];
      const values = new Set(Array.isArray(chosen) ? chosen : [chosen]);
      const selections: ScoringSelection[] = question.options
        .filter(({ value }) => values.has(value))
        .map(({ value, evidence, scores }) => ({
          value,
          evidence,
          points: Object.fromEntries(
            scores.map(({ axis, points }) => [axis, points]),
          ),
        }));
      return {
        questionCode: question.code,
        // El filtro de la consulta garantiza la dimensión.
        dimension: question.dimension!,
        axes: question.axes.map(({ axis }) => axis),
        kind: states.get(question.code)?.kind ?? null,
        certainty: states.get(question.code)?.certainty ?? null,
        fact: question.factCode
          ? {
              code: question.factCode,
              value: states.get(question.code)?.fact ?? null,
            }
          : null,
        selections,
      };
    });

  return {
    family: diagnostic.questionnaireVersion.family,
    questionnaireVersion: diagnostic.questionnaireVersion.versionNumber,
    answers,
    measurements,
  };
}
