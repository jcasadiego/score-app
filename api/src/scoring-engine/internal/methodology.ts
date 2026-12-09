import type {
  AnswerCertainty,
  EvidenceLevel,
  ScoringAxis,
  ScoringDimension,
  ScoringProfile,
} from '../../../generated/prisma/enums';

/**
 * Parámetros del motor interno (PF-97) que NO edita el cliente: intervalos de
 * nivel, umbrales, escala de evidencia y dimensiones críticas. Portados de los
 * bancos experimentales de la transferencia técnica
 * (`<familia>_metodologia_experimental.json`), marcados allí como
 * `NO_APROBADOS_PENDIENTES_CALIBRACION`. Los pesos NO van aquí: salen de la
 * versión de reglas activa (PF-96). Cambiar algo de este archivo es un PR.
 * Es metodología confidencial: nada de esto sale en el resultado.
 */
export const METHODOLOGY_STATUS = 'EXPERIMENTAL_NOT_APPROVED' as const;

/** Versión de la metodología de referencia de cada perfil. */
export const METHODOLOGY_VERSION: Record<ScoringProfile, string> = {
  PROJECT: 'F01-EXP-0.3',
  B2B_COMPANY: 'F02-EMP-EXP-0.1',
  B2B_PROFESSIONAL: 'F02-PRO-EXP-0.1',
  CATALOG: 'F03-EXP-0.1',
  EVENT: 'F04-EXP-0.1',
};

export interface LevelInterval {
  level: string;
  minInclusive: number;
  maxExclusive: number;
  /** El último tramo incluye su máximo (5.00). */
  closesAtMax: boolean;
}

export const MATURITY_LEVELS: LevelInterval[] = [
  {
    level: 'INFORMAL',
    minInclusive: 1.0,
    maxExclusive: 1.8,
    closesAtMax: false,
  },
  { level: 'BASIC', minInclusive: 1.8, maxExclusive: 2.6, closesAtMax: false },
  {
    level: 'STRUCTURED',
    minInclusive: 2.6,
    maxExclusive: 3.4,
    closesAtMax: false,
  },
  {
    level: 'FORMALIZED',
    minInclusive: 3.4,
    maxExclusive: 4.2,
    closesAtMax: false,
  },
  {
    level: 'FINANCIALIZED',
    minInclusive: 4.2,
    maxExclusive: 5.0,
    closesAtMax: true,
  },
];

export const POTENTIAL_LEVELS: LevelInterval[] = [
  { level: 'LATENT', minInclusive: 1.0, maxExclusive: 2.0, closesAtMax: false },
  {
    level: 'EMERGING',
    minInclusive: 2.0,
    maxExclusive: 3.0,
    closesAtMax: false,
  },
  {
    level: 'ATTRACTIVE',
    minInclusive: 3.0,
    maxExclusive: 4.0,
    closesAtMax: false,
  },
  {
    level: 'SCALABLE',
    minInclusive: 4.0,
    maxExclusive: 5.0,
    closesAtMax: true,
  },
];

/** Iguales en las cinco metodologías de referencia. */
export const THRESHOLDS = {
  minQuestionCoveragePct: 70.0,
  minWeightCoveragePct: 75.0,
  boundaryDelta: 0.05,
  axisGap: 1.5,
  lowConfidence: 0.5,
  highConfidence: 0.75,
} as const;

export const EVIDENCE_SCALE: Record<EvidenceLevel, number> = {
  E1: 0.2,
  E2: 0.45,
  E3: 0.65,
  E4: 0.85,
  E5: 1.0,
};

/**
 * Cómo se respondió (PF-106), según `reglas_evidencia` de la configuración del
 * cliente del 2026-12-09: la certeza pone un tope a la evidencia de la opción
 * (lo declarado nunca pasa de E3); "No sé" por desconocimiento no puntúa y
 * aporta E1; "No sé" por ausencia confirmada vale 1,00 con E3.
 */
export const CERTAINTY_EVIDENCE_CAP: Record<AnswerCertainty, EvidenceLevel> = {
  SURE: 'E3',
  APPROXIMATE: 'E2',
};
export const UNKNOWN_FACT_EVIDENCE: EvidenceLevel = 'E1';
export const CONFIRMED_ABSENCE_POINTS = 1.0;
export const CONFIRMED_ABSENCE_EVIDENCE: EvidenceLevel = 'E3';

/** Dimensiones críticas por perfil y eje (`critica_madurez` / `critica_potencial`). */
export const CRITICAL_DIMENSIONS: Record<
  ScoringProfile,
  Record<ScoringAxis, ScoringDimension[]>
> = {
  PROJECT: {
    MATURITY: ['PRODUCT', 'FINANCE', 'LEGAL', 'AUDIENCE'],
    POTENTIAL: ['PRODUCT', 'MARKET', 'AUDIENCE', 'RELATIONSHIPS', 'REVENUE'],
  },
  B2B_COMPANY: {
    MATURITY: [
      'PRODUCT',
      'OPERATIONS',
      'FINANCE',
      'LEGAL',
      'MARKET',
      'REVENUE',
    ],
    POTENTIAL: ['PRODUCT', 'OPERATIONS', 'MARKET', 'RELATIONSHIPS', 'REVENUE'],
  },
  B2B_PROFESSIONAL: {
    MATURITY: ['PRODUCT', 'FINANCE', 'LEGAL', 'RELATIONSHIPS', 'REVENUE'],
    POTENTIAL: ['PRODUCT', 'MARKET', 'RELATIONSHIPS', 'REVENUE'],
  },
  CATALOG: {
    MATURITY: ['PRODUCT', 'FINANCE', 'LEGAL', 'AUDIENCE', 'DATA', 'REVENUE'],
    POTENTIAL: ['PRODUCT', 'LEGAL', 'MARKET', 'AUDIENCE', 'REVENUE'],
  },
  EVENT: {
    MATURITY: [
      'PRODUCT',
      'OPERATIONS',
      'FINANCE',
      'LEGAL',
      'MARKET',
      'AUDIENCE',
      'REVENUE',
    ],
    POTENTIAL: ['PRODUCT', 'MARKET', 'AUDIENCE', 'RELATIONSHIPS', 'REVENUE'],
  },
};

export type RuleType =
  'COHERENCE' | 'RISK' | 'ECONOMIC_PERFORMANCE' | 'IMPROVEMENT' | 'KO';

export type RuleCondition =
  | {
      kind: 'points';
      question: string;
      axis: ScoringAxis;
      operator: 'LTE' | 'GTE';
      value: number;
    }
  | { kind: 'fact'; question: string; field: string; value: boolean };

export interface RuleDefinition {
  code: string;
  type: RuleType;
  mode: 'ALL' | 'ANY';
  description: string;
  questions: string[];
  conditions: RuleCondition[];
}
