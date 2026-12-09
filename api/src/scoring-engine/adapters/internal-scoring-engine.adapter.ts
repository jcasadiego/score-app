import { Injectable } from '@nestjs/common';
import {
  AnswerKind,
  type DiagnosticFamily,
  FactValue,
  type EvidenceLevel,
  type ScoringAxis,
  type ScoringDimension,
  type ScoringProfile,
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
  CERTAINTY_EVIDENCE_CAP,
  CONFIRMED_ABSENCE_EVIDENCE,
  CONFIRMED_ABSENCE_POINTS,
  METHODOLOGY_STATUS,
  METHODOLOGY_VERSION,
  UNKNOWN_FACT_EVIDENCE,
} from '../internal/methodology';
import { FACT_FIELDS, RULE_CATALOG } from '../internal/rule-catalog';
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
 * De la respuesta a lo que usa el motor (PF-98, PF-106):
 * - "No aplica": no puntúa ni cuenta en la cobertura.
 * - "No sé" por desconocimiento: sin puntos y evidencia E1; sigue aplicable,
 *   así que baja la cobertura.
 * - "No sé" por ausencia confirmada: 1,00 en cada eje de la pregunta, con E3.
 * - Con opciones: con varias (selección múltiple), el promedio de sus puntos
 *   por eje y la evidencia más débil (la referencia no define el caso y se
 *   elige lo conservador), con el tope de la certeza declarada.
 * - Sin respuesta: omitida (no vale cero).
 */
export function toEngineMeasurement(
  measurement: ScoringMeasurement,
): EngineMeasurement {
  const base = {
    questionCode: measurement.questionCode,
    dimension: measurement.dimension,
    axes: measurement.axes,
  };
  switch (measurement.kind) {
    case AnswerKind.NOT_APPLICABLE:
      return { ...base, points: {}, evidence: null, applicable: false };
    case AnswerKind.UNKNOWN_FACT:
      return { ...base, points: {}, evidence: UNKNOWN_FACT_EVIDENCE };
    case AnswerKind.CONFIRMED_ABSENCE:
      return {
        ...base,
        points: Object.fromEntries(
          measurement.axes.map((axis) => [axis, CONFIRMED_ABSENCE_POINTS]),
        ),
        evidence: CONFIRMED_ABSENCE_EVIDENCE,
      };
    default:
      return { ...base, ...fromSelections(measurement) };
  }
}

/** Puntos y evidencia de las opciones elegidas, con el tope de la certeza. */
function fromSelections(
  measurement: ScoringMeasurement,
): Pick<EngineMeasurement, 'points' | 'evidence'> {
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
  if (levels.length === 0) return { points, evidence: null };
  if (measurement.certainty) {
    levels.push(
      EVIDENCE_LEVELS.indexOf(CERTAINTY_EVIDENCE_CAP[measurement.certainty]),
    );
  }
  return { points, evidence: EVIDENCE_LEVELS[Math.min(...levels)] };
}

/**
 * Hechos para las condiciones `fact` de las reglas (PF-107): por código de la
 * pregunta y campo de la metodología. Solo un Sí o un No llegan; "No sé" u
 * omitido quedan fuera y nunca cumplen una condición. Una pregunta respondida
 * con "No sé" o "No aplica" no tiene hecho (la base lo impide).
 */
export function factsOf(
  measurements: ScoringMeasurement[],
): Record<string, Record<string, boolean>> {
  const facts: Record<string, Record<string, boolean>> = {};
  for (const { questionCode, fact } of measurements) {
    if (fact?.value !== FactValue.YES && fact?.value !== FactValue.NO) continue;
    facts[questionCode] = {
      [FACT_FIELDS[fact.code]]: fact.value === FactValue.YES,
    };
  }
  return facts;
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
      {
        profile,
        weights: weightsFor(active.weights, profile),
        measurements,
        facts: factsOf(input.measurements),
      },
      RULE_CATALOG[profile],
    );
    return {
      result: toResult(result, profile, measurements),
      ruleSetVersionNumber: active.number,
      simulated: false,
    };
  }
}
