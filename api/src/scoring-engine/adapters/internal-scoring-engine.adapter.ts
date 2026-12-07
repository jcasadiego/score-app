import { Injectable } from '@nestjs/common';
import type {
  DiagnosticFamily,
  EvidenceLevel,
  ScoringAxis,
  ScoringDimension,
  ScoringProfile,
} from '../../../generated/prisma/enums';
import {
  AXES,
  activationIssues,
  DIMENSIONS,
  EVIDENCE_LEVELS,
  FAMILY_PROFILES,
  type Weight,
} from '../../rules/rule-set-catalog';
import { RulesService } from '../../rules/rules.service';
import {
  type EngineMeasurement,
  type EngineResult,
  evaluate,
} from '../internal/internal-engine';
import {
  METHODOLOGY_STATUS,
  METHODOLOGY_VERSION,
} from '../internal/methodology';
import { RULE_CATALOG } from '../internal/rule-catalog';
import {
  ScoringInputError,
  type ScoringEnginePort,
  type ScoringInput,
  type ScoringMeasurement,
  type ScoringOutput,
} from '../scoring-engine.port';

/**
 * Perfil de pesos de la familia. B2B tiene dos y el diagnóstico todavía no
 * dice cuál (PF-26): no se asume ninguno.
 */
function profileOf(family: DiagnosticFamily): ScoringProfile {
  const profiles = FAMILY_PROFILES[family];
  if (profiles.length !== 1) throw new ScoringInputError('b2bProfileUnknown');
  return profiles[0];
}

/**
 * De las opciones elegidas a lo que usa el motor. Con varias opciones
 * (selección múltiple), el promedio de sus puntos por eje y la evidencia más
 * débil: la referencia no define el caso y se elige lo conservador. Sin
 * opciones, la pregunta queda omitida (no vale cero).
 */
export function toEngineMeasurement(
  measurement: ScoringMeasurement,
): EngineMeasurement {
  const points: Partial<Record<ScoringAxis, number>> = {};
  for (const axis of measurement.axes) {
    const values = measurement.selections
      .map((s) => s.points[axis])
      .filter((v): v is number => typeof v === 'number');
    if (values.length > 0) {
      points[axis] = values.reduce((a, b) => a + b, 0) / values.length;
    }
  }
  const levels = measurement.selections
    .map((s) => s.evidence)
    .filter((e): e is EvidenceLevel => e !== null)
    .map((e) => EVIDENCE_LEVELS.indexOf(e));
  return {
    questionCode: measurement.questionCode,
    dimension: measurement.dimension,
    axes: measurement.axes,
    points,
    evidence: levels.length > 0 ? EVIDENCE_LEVELS[Math.min(...levels)] : null,
  };
}

function weightsFor(
  weights: Weight[],
  profile: ScoringProfile,
): Record<ScoringAxis, Record<ScoringDimension, number>> {
  // Pesos incompletos o que no suman 100 no se usan: la versión activa no
  // debería tenerlos (PF-96 lo valida al activar), pero el motor no lo asume.
  if (weights.length === 0 || activationIssues(weights).length > 0) {
    throw new Error('La versión de reglas activa no tiene pesos válidos.');
  }
  const byAxis = Object.fromEntries(AXES.map((axis) => [axis, {}])) as Record<
    ScoringAxis,
    Record<ScoringDimension, number>
  >;
  for (const w of weights) {
    if (w.profile === profile) byAxis[w.axis][w.dimension] = w.value;
  }
  return byAxis;
}

/**
 * Lo que se guarda en `Calculation.output`. Lo leen el panel, los flags y la
 * IA del informe: lleva puntajes, niveles, coberturas y alertas, nunca pesos,
 * umbrales ni contribuciones (metodología confidencial).
 */
export function toResult(
  result: EngineResult,
  profile: ScoringProfile,
  measurements: EngineMeasurement[],
): Record<string, unknown> {
  const asked = new Set(measurements.map((m) => m.dimension));
  const dimensions = Object.fromEntries(
    DIMENSIONS.filter((d) => asked.has(d)).map((d) => [
      d,
      {
        maturity: result.maturity.dimensionAverages[d],
        potential: result.potential.dimensionAverages[d],
      },
    ]),
  );
  const coverage = (axis: EngineResult['maturity']) => ({
    answered: axis.answered,
    applicable: axis.applicable,
    questionsPct: axis.questionCoveragePct,
    weightPct: axis.weightCoveragePct,
    sufficient: axis.sufficientCoverage,
  });
  return {
    experimental: true,
    methodologyStatus: METHODOLOGY_STATUS,
    methodology: METHODOLOGY_VERSION[profile],
    profile,
    maturity: result.maturity.score,
    maturityLevel: result.maturity.level,
    potential: result.potential.score,
    potentialLevel: result.potential.level,
    confidence: result.confidence.general,
    confidenceLevel: result.confidence.band,
    confidenceByAxis: {
      maturity: result.confidence.maturity,
      potential: result.confidence.potential,
    },
    dimensions,
    coverage: {
      maturity: coverage(result.maturity),
      potential: coverage(result.potential),
    },
    dimensionsWithoutData: {
      maturity: result.maturity.dimensionsWithoutData,
      potential: result.potential.dimensionsWithoutData,
    },
    criticalDimensionsWithoutData: {
      maturity: result.maturity.criticalDimensionsWithoutData,
      potential: result.potential.criticalDimensionsWithoutData,
    },
    nearBoundary: {
      maturity: result.maturity.nearBoundary,
      potential: result.potential.nearBoundary,
    },
    axisGap: result.axisGap,
    alerts: result.rules,
    weakSupport: result.confidence.weakSupport,
    humanReviewRequired: result.humanReviewRequired,
  };
}

/**
 * Motor interno de SCORE (PF-97): calcula en la API, con los pesos de la
 * versión de reglas activa (PF-96) y la metodología experimental del código.
 * No se admite con `APP_ENV=production` mientras la metodología no esté
 * aprobada (`validate-env.ts`). A diferencia del simulado, no activa una
 * versión de reglas por su cuenta: sin versión activa, el cálculo falla.
 */
@Injectable()
export class InternalScoringEngineAdapter implements ScoringEnginePort {
  readonly driver = 'internal' as const;
  readonly enabled = true;

  constructor(private readonly rules: RulesService) {}

  async evaluate(input: ScoringInput): Promise<ScoringOutput> {
    const profile = profileOf(input.family);
    if (!input.measurements || input.measurements.length === 0) {
      throw new ScoringInputError('noMeasurements');
    }
    const active = await this.rules.getActiveVersionWithWeights();
    if (!active) throw new Error('No hay una versión de reglas activa.');

    const measurements = input.measurements.map(toEngineMeasurement);
    const result = evaluate(
      { profile, weights: weightsFor(active.weights, profile), measurements },
      RULE_CATALOG[profile],
    );
    return {
      result: toResult(result, profile, measurements),
      ruleSetVersionNumber: active.number,
      simulated: false,
    };
  }
}
