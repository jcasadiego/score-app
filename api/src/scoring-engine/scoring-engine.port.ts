import type {
  AnswerCertainty,
  AnswerKind,
  DiagnosticFamily,
  EvidenceLevel,
  FactCode,
  FactValue,
  ScoringAxis,
  ScoringDimension,
} from '../../generated/prisma/enums';

export const SCORING_ENGINE_PORT = Symbol('SCORING_ENGINE_PORT');

/**
 * Motores disponibles (`SCORING_ENGINE_DRIVER`). `internal` es el motor propio
 * con la metodología experimental (PF-97); PF-26 lo cierra con la definitiva.
 */
export type ScoringEngineDriver = 'disabled' | 'stub' | 'internal';

/**
 * Por qué el motor no puede calcular esta entrada. El cálculo queda `FAILED`
 * con un mensaje fijo para el panel, sin detalles internos.
 */
export type ScoringInputIssue =
  /** El cuestionario del diagnóstico no tiene preguntas puntuables (PF-98). */
  | 'noMeasurements'
  /** B2B sin distinguir empresa o profesional (PF-26). */
  | 'b2bProfileUnknown';

export class ScoringInputError extends Error {
  override readonly name = 'ScoringInputError';

  constructor(readonly issue: ScoringInputIssue) {
    super(issue);
  }
}

/**
 * Respuesta a una pregunta: el `value` de la opción elegida, la lista de
 * `value` en selección múltiple, o el texto libre.
 */
export type ScoringAnswer = string | string[];

/** Una opción elegida, con lo que vale en el cálculo (PF-98). */
export interface ScoringSelection {
  value: string;
  evidence: EvidenceLevel | null;
  /** Puntos (1–5) por cada eje de la pregunta. */
  points: Partial<Record<ScoringAxis, number>>;
}

/**
 * Entrada normalizada de una pregunta con dimensión (PF-98): a qué dimensión y
 * ejes suma, y lo que valen las opciones elegidas. Va una por cada pregunta
 * puntuable de la versión, también sin responder (`selections` vacío): el motor
 * la cuenta como omitida, no como cero. Con "No sé" o "No aplica" tampoco hay
 * `selections`: lo que vale lo decide el motor por `kind`. Las preguntas
 * informativas no van.
 */
export interface ScoringMeasurement {
  questionCode: string;
  dimension: ScoringDimension;
  axes: ScoringAxis[];
  /**
   * Cómo se respondió (PF-106); `null` si no hay respuesta (omitida). Ausente
   * en los cálculos anteriores a PF-106, que eran todos con opciones.
   */
  kind?: AnswerKind | null;
  /** Certeza declarada, solo con opciones y si la pregunta la pide (PF-106). */
  certainty?: AnswerCertainty | null;
  /**
   * Hecho que recoge la pregunta y lo que respondió el cliente (PF-107), o
   * `null` si no lo recoge. `value` es `null` si lo omitió. Lo que cumple una
   * regla lo decide el motor: "No sé" u omitido nunca.
   */
  fact?: { code: FactCode; value: FactValue | null } | null;
  selections: ScoringSelection[];
}

/** Lo que recibe el motor. Las preguntas se identifican por su `code`. */
export interface ScoringInput {
  family: DiagnosticFamily;
  questionnaireVersion: number;
  answers: Record<string, ScoringAnswer>;
  /**
   * Puntaje de cada pregunta puntuable (PF-98). Ausente en los cálculos
   * anteriores a PF-98.
   */
  measurements?: ScoringMeasurement[];
}

export interface ScoringOutput {
  /** Resultado tal cual lo devuelve el motor. */
  result: Record<string, unknown>;
  /** Número de la `RuleSetVersion` que aplicó. */
  ruleSetVersionNumber: number;
  /** `true` si el resultado no viene de un motor real. */
  simulated: boolean;
}

/**
 * Límite entre la API y el motor de cálculo de SCORE. Ningún módulo llama al
 * motor directo: todo pasa por aquí. Qué hay detrás depende del escenario real
 * del motor (PF-26); mientras tanto, `disabled` o el adapter simulado.
 */
export interface ScoringEnginePort {
  readonly driver: ScoringEngineDriver;
  /** Con `false`, los cálculos quedan pendientes y no se llama a `evaluate`. */
  readonly enabled: boolean;
  evaluate(input: ScoringInput): Promise<ScoringOutput>;
}
