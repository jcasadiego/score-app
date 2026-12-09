import {
  DiagnosticFamily,
  EvidenceLevel,
  FactCode,
  QuestionType,
  ScoringAxis,
  ScoringDimension,
} from '../../generated/prisma/enums';
import { ProblemError } from '../common/problem-details';
import {
  AXES,
  DIMENSIONS,
  FAMILY_PROFILES,
  type Weight,
} from '../rules/rule-set-catalog';
import { MIN_CHOICE_OPTIONS } from './dto/limits';

export interface OptionShape {
  value: string;
  evidence?: EvidenceLevel | null;
  scores?: { axis: ScoringAxis; points: number }[];
}

export interface QuestionShape {
  code: string;
  type: QuestionType;
  maxLength?: number | null;
  allowsVoice?: boolean;
  dimension?: ScoringDimension | null;
  axes?: ScoringAxis[];
  asksCertainty?: boolean;
  allowsUnknown?: boolean;
  allowsNotApplicable?: boolean;
  factCode?: FactCode | null;
  factPrompt?: string | null;
  options: OptionShape[];
}

/**
 * Reglas que cruzan campos de una pregunta y que los DTOs no expresan. Se usan
 * al crearla o editarla (400) y otra vez al publicar (409), por si algo entró a
 * la base por otro camino.
 */
export function questionIssues(
  question: QuestionShape,
  field = '',
): ProblemError[] {
  const at = (name: string) => (field ? `${field}.${name}` : name);
  const issues: ProblemError[] = [];
  const isFreeText = question.type === QuestionType.FREE_TEXT;

  if (isFreeText) {
    if (question.options.length > 0) {
      issues.push({
        field: at('options'),
        code: 'FREE_TEXT_WITH_OPTIONS',
        message: `La pregunta ${question.code} es de texto libre y no admite opciones.`,
      });
    }
    if (question.maxLength == null) {
      issues.push({
        field: at('maxLength'),
        code: 'MAX_LENGTH_REQUIRED',
        message: `La pregunta ${question.code} es de texto libre y necesita un largo máximo.`,
      });
    }
  } else {
    if (question.options.length < MIN_CHOICE_OPTIONS) {
      issues.push({
        field: at('options'),
        code: 'NOT_ENOUGH_OPTIONS',
        message: `La pregunta ${question.code} es de selección y necesita al menos ${MIN_CHOICE_OPTIONS} opciones.`,
      });
    }
    if (question.maxLength != null) {
      issues.push({
        field: at('maxLength'),
        code: 'MAX_LENGTH_NOT_ALLOWED',
        message: `La pregunta ${question.code} es de selección: el largo máximo solo aplica a texto libre.`,
      });
    }
    if (question.allowsVoice) {
      issues.push({
        field: at('allowsVoice'),
        code: 'VOICE_NOT_ALLOWED',
        message: `La pregunta ${question.code} es de selección: solo las de texto libre aceptan voz.`,
      });
    }
  }

  issues.push(...scoringShapeIssues(question, at));

  const values = question.options.map((option) => option.value);
  const repeated = values.filter((value, i) => values.indexOf(value) !== i);
  if (repeated.length > 0) {
    issues.push({
      field: at('options'),
      code: 'DUPLICATE_OPTION_VALUE',
      message: `La pregunta ${question.code} repite el valor ${[...new Set(repeated)].join(', ')} en sus opciones.`,
    });
  }

  return issues;
}

/**
 * Coherencia del puntaje de una pregunta (PF-98), que se exige ya al guardar:
 * una pregunta informativa o de texto libre no tiene ejes, puntos, evidencia
 * ni las banderas de certeza, "No sé" y "No aplica" (PF-106),
 * y los puntos de una opción son de los ejes de su pregunta. Que esté completo
 * (todos los puntos y la evidencia) se exige recién al publicar.
 */
function scoringShapeIssues(
  question: QuestionShape,
  at: (name: string) => string,
): ProblemError[] {
  const issues: ProblemError[] = [];
  const axes = question.axes ?? [];
  const hasOptionScoring = question.options.some(
    (option) => option.evidence != null || (option.scores?.length ?? 0) > 0,
  );
  // PF-106: certeza, "No sé" y "No aplica" son parte del puntaje.
  // PF-107: el hecho también, porque solo se pregunta tras elegir una opción.
  const hasAnswerStates =
    question.asksCertainty === true ||
    question.allowsUnknown === true ||
    question.allowsNotApplicable === true ||
    question.factCode != null;
  const hasFactPrompt = (question.factPrompt ?? '').trim() !== '';
  if ((question.factCode != null) !== hasFactPrompt) {
    issues.push({
      field: at(question.factCode == null ? 'factCode' : 'factPrompt'),
      code: 'FACT_INCOMPLETE',
      message: `El hecho de ${question.code} necesita su código y el texto de su subpregunta.`,
    });
  }

  if (question.type === QuestionType.FREE_TEXT) {
    if (question.dimension != null || axes.length > 0 || hasAnswerStates) {
      issues.push({
        field: at('dimension'),
        code: 'SCORING_NOT_ALLOWED',
        message: `La pregunta ${question.code} es de texto libre: siempre es informativa y no suma a ninguna dimensión.`,
      });
    }
    return issues;
  }

  if (question.dimension == null) {
    if (axes.length > 0 || hasOptionScoring || hasAnswerStates) {
      issues.push({
        field: at('dimension'),
        code: 'SCORING_WITHOUT_DIMENSION',
        message: `La pregunta ${question.code} es informativa: no lleva ejes, puntos, evidencia, certeza, "No sé", "No aplica" ni hecho.`,
      });
    }
    return issues;
  }

  if (new Set(axes).size !== axes.length) {
    issues.push({
      field: at('axes'),
      code: 'DUPLICATE_AXIS',
      message: `La pregunta ${question.code} repite un eje.`,
    });
  }
  question.options.forEach((option, i) => {
    const scored = (option.scores ?? []).map(({ axis }) => axis);
    if (new Set(scored).size !== scored.length) {
      issues.push({
        field: at(`options[${i}].scores`),
        code: 'DUPLICATE_AXIS',
        message: `La opción ${option.value} de ${question.code} repite un eje en sus puntos.`,
      });
    }
    if (scored.some((axis) => !axes.includes(axis))) {
      issues.push({
        field: at(`options[${i}].scores`),
        code: 'SCORE_AXIS_NOT_IN_QUESTION',
        message: `La opción ${option.value} de ${question.code} tiene puntos en un eje al que la pregunta no suma.`,
      });
    }
  });
  return issues;
}

/**
 * Lo que le falta al puntaje de un borrador para publicarse (PF-98): cada
 * pregunta con dimensión tiene al menos un eje, y todas sus opciones tienen
 * puntos en cada eje y nivel de evidencia. Con los pesos de la versión activa,
 * toda dimensión con peso mayor que 0 en un eje tiene al menos una pregunta en
 * ese eje, en cada perfil de la familia. Vacío si está completo.
 */
export function scoringIssues(
  family: DiagnosticFamily,
  questions: QuestionShape[],
  activeWeights: Weight[],
): ProblemError[] {
  const issues: ProblemError[] = [];
  const covered = new Set<string>();

  questions.forEach((question, q) => {
    if (question.dimension == null) return;
    const field = `questions[${q}]`;
    const axes = question.axes ?? [];
    if (axes.length === 0) {
      issues.push({
        field: `${field}.axes`,
        code: 'AXIS_REQUIRED',
        message: `La pregunta ${question.code} tiene dimensión pero no suma a ningún eje.`,
      });
    }
    for (const axis of axes) covered.add(`${axis}.${question.dimension}`);

    question.options.forEach((option, o) => {
      const scored = new Set((option.scores ?? []).map(({ axis }) => axis));
      const missing = axes.filter((axis) => !scored.has(axis));
      if (missing.length > 0) {
        issues.push({
          field: `${field}.options[${o}].scores`,
          code: 'POINTS_REQUIRED',
          message: `La opción ${option.value} de ${question.code} no tiene puntos en todos los ejes de la pregunta.`,
        });
      }
      if (option.evidence == null) {
        issues.push({
          field: `${field}.options[${o}].evidence`,
          code: 'EVIDENCE_REQUIRED',
          message: `La opción ${option.value} de ${question.code} no tiene nivel de evidencia.`,
        });
      }
    });
  });

  const profiles = FAMILY_PROFILES[family];
  for (const profile of profiles) {
    for (const axis of AXES) {
      for (const dimension of DIMENSIONS) {
        const weight = activeWeights.find(
          (w) =>
            w.profile === profile &&
            w.axis === axis &&
            w.dimension === dimension,
        );
        if (
          weight &&
          weight.value > 0 &&
          !covered.has(`${axis}.${dimension}`)
        ) {
          issues.push({
            field: `${profile}.${axis}.${dimension}`,
            code: 'DIMENSION_NOT_COVERED',
            message: `La dimensión ${dimension} pesa ${weight.value} en el eje ${axis} del perfil ${profile} y no tiene ninguna pregunta en ese eje.`,
          });
        }
      }
    }
  }
  return issues;
}

/** Lo que le falta a un borrador para poder publicarse. Vacío si está listo. */
export function publicationIssues(questions: QuestionShape[]): ProblemError[] {
  if (questions.length === 0) {
    return [
      {
        code: 'NO_QUESTIONS',
        message: 'La versión necesita al menos una pregunta.',
      },
    ];
  }
  return questions.flatMap((question, i) =>
    questionIssues(question, `questions[${i}]`),
  );
}
