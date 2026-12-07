import type {
  DiagnosticFamily,
  EvidenceLevel,
  ScoringAxis,
  ScoringDimension,
} from '../../generated/prisma/enums';

export const SCORING_ENGINE_PORT = Symbol('SCORING_ENGINE_PORT');

/** Motores disponibles (`SCORING_ENGINE_DRIVER`). PF-26 agregará el real. */
export type ScoringEngineDriver = 'disabled' | 'stub';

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
 * la cuenta como omitida, no como cero. Las preguntas informativas no van.
 */
export interface ScoringMeasurement {
  questionCode: string;
  dimension: ScoringDimension;
  axes: ScoringAxis[];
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
