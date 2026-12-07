import type {
  EvidenceLevel,
  ScoringAxis,
  ScoringDimension,
  ScoringProfile,
} from '../../../generated/prisma/enums';
import { DIMENSIONS } from '../../rules/rule-set-catalog';
import {
  CRITICAL_DIMENSIONS,
  EVIDENCE_SCALE,
  type LevelInterval,
  MATURITY_LEVELS,
  POTENTIAL_LEVELS,
  type RuleCondition,
  type RuleDefinition,
  type RuleType,
  THRESHOLDS,
} from './methodology';

/**
 * Núcleo del motor interno de SCORE (PF-97): una función pura y determinista,
 * portada de `score-next/experimental/nucleo_comun` (`calculo_ejes`,
 * `confianza` y `reglas_configurables`). Mismas operaciones y en el mismo orden
 * que la referencia, para que el resultado coincida con el de Python también
 * en los decimales. Sin contraste externo, Comité ni IA (fuera de alcance).
 */

/** Una pregunta puntuable, ya con su valor por eje y su evidencia. */
export interface EngineMeasurement {
  questionCode: string;
  dimension: ScoringDimension;
  axes: ScoringAxis[];
  /** Puntos 1–5 por eje; sin el eje = sin dato (omitida o "no sé"). */
  points: Partial<Record<ScoringAxis, number>>;
  /** Evidencia efectiva; `null` si no hay (omitida). */
  evidence: EvidenceLevel | null;
  /** `false` = no aplica (no cuenta en la cobertura). Por defecto, aplica. */
  applicable?: boolean;
}

export interface EngineInput {
  profile: ScoringProfile;
  /** Peso de cada dimensión por eje (versión de reglas activa, PF-96). */
  weights: Record<ScoringAxis, Record<ScoringDimension, number>>;
  measurements: EngineMeasurement[];
  /** Datos factuales por pregunta, para las condiciones `fact` de las reglas. */
  facts?: Record<string, Record<string, unknown>>;
}

export interface AxisResult {
  score: number | null;
  visibleScore: number | null;
  level: string | null;
  nearBoundary: boolean;
  answered: number;
  applicable: number;
  questionCoveragePct: number;
  weightCoveragePct: number;
  sufficientCoverage: boolean;
  dimensionsWithoutData: ScoringDimension[];
  dimensionsNotApplicable: ScoringDimension[];
  criticalDimensionsWithoutData: ScoringDimension[];
  dimensionAverages: Record<ScoringDimension, number | null>;
}

export type ConfidenceBand = 'LOW' | 'MEDIUM' | 'HIGH';

export interface RuleHit {
  code: string;
  type: RuleType;
  description: string;
  questions: string[];
}

export interface EngineResult {
  maturity: AxisResult;
  potential: AxisResult;
  confidence: {
    maturity: number;
    potential: number;
    general: number;
    band: ConfidenceBand;
    weakSupport: boolean;
  };
  rules: RuleHit[];
  axisGap: {
    difference: number;
    direction: 'POTENTIAL_ABOVE_MATURITY' | 'MATURITY_ABOVE_POTENTIAL';
  } | null;
  humanReviewRequired: boolean;
}

/**
 * `round(x, digits)` de Python: el decimal más cercano al valor exacto del
 * double y, solo en un empate exacto, el de último dígito par. `toFixed` ya
 * redondea sobre el valor exacto; difiere solo en los empates (sube siempre).
 */
export function pyRound(x: number, digits: number): number {
  if (!Number.isFinite(x)) return x;
  if (x < 0) return -pyRound(-x, digits);
  const up = x.toFixed(digits);
  if (!isExactTie(x, digits)) return Number(up);
  const lastDigit = Number(up[up.length - 1]);
  if (lastDigit % 2 === 0) return Number(up);
  return Number((Number(up) - 10 ** -digits).toFixed(digits));
}

/** ¿`x · 10^digits` termina exactamente en ,5? Aritmética exacta con BigInt. */
function isExactTie(x: number, digits: number): boolean {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const bits = view.getBigUint64(0);
  const exponentBits = Number((bits >> 52n) & 0x7ffn);
  let mantissa = bits & ((1n << 52n) - 1n);
  let exponent: number;
  if (exponentBits === 0) {
    exponent = -1074;
  } else {
    mantissa |= 1n << 52n;
    exponent = exponentBits - 1075;
  }
  // x = mantissa · 2^exponent. Empate ⇔ 2 · x · 10^digits es entero impar.
  if (exponent >= 0) return false;
  const numerator = mantissa * 2n * 10n ** BigInt(digits);
  const denominator = 1n << BigInt(-exponent);
  if (numerator % denominator !== 0n) return false;
  return (numerator / denominator) % 2n === 1n;
}

function classify(
  score: number | null,
  intervals: LevelInterval[],
): { level: string | null; nearBoundary: boolean } {
  if (score === null) return { level: null, nearBoundary: false };
  for (const [index, interval] of intervals.entries()) {
    const inInterval = interval.closesAtMax
      ? interval.minInclusive <= score && score <= interval.maxExclusive
      : interval.minInclusive <= score && score < interval.maxExclusive;
    if (!inInterval) continue;
    const toMin =
      index > 0 ? Math.abs(score - interval.minInclusive) : Infinity;
    const toMax = !interval.closesAtMax
      ? Math.abs(interval.maxExclusive - score)
      : Infinity;
    return {
      level: interval.level,
      nearBoundary: Math.min(toMin, toMax) <= THRESHOLDS.boundaryDelta,
    };
  }
  return { level: null, nearBoundary: false };
}

const isApplicable = (m: EngineMeasurement) => m.applicable !== false;

function evaluateAxis(
  axis: ScoringAxis,
  input: EngineInput,
): { result: AxisResult; effective: Map<string, number> } {
  const weights = input.weights[axis];
  const critical = new Set(CRITICAL_DIMENSIONS[input.profile][axis]);
  const effective = new Map<string, number>();
  const averages = {} as Record<ScoringDimension, number | null>;

  let applicableCount = 0;
  let answeredCount = 0;
  let applicableWeight = 0;
  let answeredWeight = 0;
  const withoutData: ScoringDimension[] = [];
  const criticalWithoutData: ScoringDimension[] = [];
  const notApplicable: ScoringDimension[] = [];

  for (const dimension of DIMENSIONS) {
    const weight = weights[dimension];
    const questions = input.measurements.filter(
      (m) => m.dimension === dimension && m.axes.includes(axis),
    );
    const values: number[] = [];
    let applicableInDimension = 0;
    for (const question of questions) {
      if (!isApplicable(question)) continue;
      applicableInDimension += 1;
      applicableCount += 1;
      const value = question.points[axis];
      if (value !== undefined) {
        values.push(value);
        effective.set(question.questionCode, value);
        answeredCount += 1;
      }
    }

    averages[dimension] = null;
    if (applicableInDimension === 0) {
      if (questions.length > 0 || weight > 0) notApplicable.push(dimension);
      continue;
    }
    applicableWeight += weight;
    answeredWeight += (weight / applicableInDimension) * values.length;
    if (values.length > 0) {
      averages[dimension] = values.reduce((a, b) => a + b, 0) / values.length;
    } else if (weight > 0) {
      withoutData.push(dimension);
      if (critical.has(dimension)) criticalWithoutData.push(dimension);
    }
  }

  let activeWeight = 0;
  for (const dimension of DIMENSIONS) {
    if (averages[dimension] !== null) activeWeight += weights[dimension];
  }
  let score: number | null = null;
  if (activeWeight > 0) {
    // Renormaliza los pesos de las dimensiones con datos (sin redondear).
    let total = 0;
    for (const dimension of DIMENSIONS) {
      const average = averages[dimension];
      if (average === null) continue;
      const normalized = (weights[dimension] / activeWeight) * 100.0;
      total += average * (normalized / 100.0);
    }
    score = total;
  }

  const { level, nearBoundary } = classify(
    score,
    axis === 'MATURITY' ? MATURITY_LEVELS : POTENTIAL_LEVELS,
  );
  const questionCoveragePct =
    applicableCount > 0
      ? pyRound((answeredCount / applicableCount) * 100.0, 2)
      : 0.0;
  const weightCoveragePct =
    applicableWeight > 0
      ? pyRound((answeredWeight / applicableWeight) * 100.0, 2)
      : 0.0;

  return {
    effective,
    result: {
      score,
      visibleScore: score === null ? null : pyRound(score, 2),
      level,
      nearBoundary,
      answered: answeredCount,
      applicable: applicableCount,
      questionCoveragePct,
      weightCoveragePct,
      sufficientCoverage:
        questionCoveragePct >= THRESHOLDS.minQuestionCoveragePct &&
        weightCoveragePct >= THRESHOLDS.minWeightCoveragePct,
      dimensionsWithoutData: withoutData,
      dimensionsNotApplicable: notApplicable,
      criticalDimensionsWithoutData: criticalWithoutData,
      dimensionAverages: averages,
    },
  };
}

function band(value: number): ConfidenceBand {
  if (value < THRESHOLDS.lowConfidence) return 'LOW';
  if (value >= THRESHOLDS.highConfidence) return 'HIGH';
  return 'MEDIUM';
}

/**
 * Confianza de un eje (0–1): promedio de la escala E1–E5 por dimensión,
 * ponderado por los pesos originales de las dimensiones con evidencia.
 */
function axisConfidence(axis: ScoringAxis, input: EngineInput): number {
  const weights = input.weights[axis];
  let weightSum = 0;
  let total = 0;
  for (const dimension of DIMENSIONS) {
    const values = input.measurements
      .filter(
        (m) =>
          m.dimension === dimension &&
          m.axes.includes(axis) &&
          isApplicable(m) &&
          m.evidence !== null,
      )
      .map((m) => EVIDENCE_SCALE[m.evidence!]);
    if (values.length === 0) continue;
    const average = values.reduce((a, b) => a + b, 0) / values.length;
    weightSum += weights[dimension];
    total += average * weights[dimension];
  }
  return weightSum > 0 ? pyRound(total / weightSum, 4) : 0.0;
}

function conditionHolds(
  condition: RuleCondition,
  effective: Record<ScoringAxis, Map<string, number>>,
  facts: EngineInput['facts'],
): boolean {
  if (condition.kind === 'fact') {
    return facts?.[condition.question]?.[condition.field] === condition.value;
  }
  const value = effective[condition.axis].get(condition.question);
  if (value === undefined) return false;
  return condition.operator === 'LTE'
    ? value <= condition.value
    : value >= condition.value;
}

export function evaluateRules(
  rules: RuleDefinition[],
  effective: Record<ScoringAxis, Map<string, number>>,
  facts: EngineInput['facts'],
): RuleHit[] {
  const order: RuleType[] = [
    'COHERENCE',
    'RISK',
    'ECONOMIC_PERFORMANCE',
    'IMPROVEMENT',
    'KO',
  ];
  return order.flatMap((type) =>
    rules
      .filter((rule) => rule.type === type && rule.conditions.length > 0)
      .filter((rule) => {
        const results = rule.conditions.map((c) =>
          conditionHolds(c, effective, facts),
        );
        return rule.mode === 'ALL'
          ? results.every(Boolean)
          : results.some(Boolean);
      })
      .map(({ code, description, questions }) => ({
        code,
        type,
        description,
        questions,
      })),
  );
}

export function evaluate(
  input: EngineInput,
  rules: RuleDefinition[],
): EngineResult {
  const maturity = evaluateAxis('MATURITY', input);
  const potential = evaluateAxis('POTENTIAL', input);

  const confidenceMaturity = axisConfidence('MATURITY', input);
  const confidencePotential = axisConfidence('POTENTIAL', input);
  const general = pyRound((confidenceMaturity + confidencePotential) / 2.0, 4);
  const weakSupport =
    confidenceMaturity < THRESHOLDS.lowConfidence ||
    confidencePotential < THRESHOLDS.lowConfidence;

  const hits = evaluateRules(
    rules,
    { MATURITY: maturity.effective, POTENTIAL: potential.effective },
    input.facts,
  );

  const m = maturity.result.score;
  const p = potential.result.score;
  const axisGap =
    m !== null && p !== null && Math.abs(p - m) >= THRESHOLDS.axisGap
      ? {
          difference: pyRound(Math.abs(p - m), 4),
          direction:
            p > m
              ? ('POTENTIAL_ABOVE_MATURITY' as const)
              : ('MATURITY_ABOVE_POTENTIAL' as const),
        }
      : null;

  const humanReviewRequired =
    hits.length > 0 ||
    weakSupport ||
    maturity.result.nearBoundary ||
    potential.result.nearBoundary ||
    !(
      maturity.result.sufficientCoverage && potential.result.sufficientCoverage
    ) ||
    maturity.result.criticalDimensionsWithoutData.length > 0 ||
    potential.result.criticalDimensionsWithoutData.length > 0;

  return {
    maturity: maturity.result,
    potential: potential.result,
    confidence: {
      maturity: confidenceMaturity,
      potential: confidencePotential,
      general,
      band: band(general),
      weakSupport,
    },
    rules: hits,
    axisGap,
    humanReviewRequired,
  };
}
