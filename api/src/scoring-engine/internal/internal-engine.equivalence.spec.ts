import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  ScoringAxis,
  ScoringDimension,
  ScoringProfile,
} from '../../../generated/prisma/enums';
import { type EngineMeasurement, evaluate } from './internal-engine';
import { RULE_CATALOG } from './rule-catalog';

/**
 * Equivalencia con la referencia en Python (PF-97). Los fixtures los genera a
 * mano `test/scoring-reference/generate_fixtures.py` desde los casos
 * ficticios de la transferencia técnica: entrada normalizada y lo que calculó
 * `nucleo_comun`. Aquí no corre Python.
 */

interface AxisExpected {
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

interface Fixture {
  case: string;
  profile: ScoringProfile;
  weights: { dimension: ScoringDimension; axis: ScoringAxis; value: number }[];
  measurements: EngineMeasurement[];
  facts: Record<string, Record<string, unknown>>;
  expected: {
    maturity: AxisExpected;
    potential: AxisExpected;
    confidence: {
      maturity: number;
      potential: number;
      general: number;
      band: string;
      weakSupport: boolean;
    };
    rules: { code: string; type: string }[];
    axisGap: { difference: number; direction: string } | null;
    humanReviewRequired: boolean;
  };
}

const LEVELS: Record<string, string> = {
  Informal: 'INFORMAL',
  Básico: 'BASIC',
  Estructurado: 'STRUCTURED',
  Formalizado: 'FORMALIZED',
  Financiarizado: 'FINANCIALIZED',
  Latente: 'LATENT',
  Emergente: 'EMERGING',
  Atractivo: 'ATTRACTIVE',
  Escalable: 'SCALABLE',
};
const BANDS: Record<string, string> = {
  Bajo: 'LOW',
  Medio: 'MEDIUM',
  Alto: 'HIGH',
};
const DIRECTIONS: Record<string, string> = {
  potencial_mayor_que_madurez: 'POTENTIAL_ABOVE_MATURITY',
  madurez_mayor_que_potencial: 'MATURITY_ABOVE_POTENTIAL',
};

const DIR = join(__dirname, '../../../test/scoring-reference/fixtures');
const fixtures: Fixture[] = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Fixture);

function weightsOf(fixture: Fixture) {
  const weights = { MATURITY: {}, POTENTIAL: {} } as Record<
    ScoringAxis,
    Record<ScoringDimension, number>
  >;
  for (const w of fixture.weights) weights[w.axis][w.dimension] = w.value;
  return weights;
}

function expectAxis(
  actual: ReturnType<typeof evaluate>['maturity'],
  expected: AxisExpected,
) {
  if (expected.score === null) expect(actual.score).toBeNull();
  else expect(actual.score).toBeCloseTo(expected.score, 12);
  expect(actual.visibleScore).toBe(expected.visibleScore);
  expect(actual.level).toBe(
    expected.level === null ? null : LEVELS[expected.level],
  );
  expect(actual.nearBoundary).toBe(expected.nearBoundary);
  expect(actual.answered).toBe(expected.answered);
  expect(actual.applicable).toBe(expected.applicable);
  expect(actual.questionCoveragePct).toBe(expected.questionCoveragePct);
  expect(actual.weightCoveragePct).toBe(expected.weightCoveragePct);
  expect(actual.sufficientCoverage).toBe(expected.sufficientCoverage);
  expect(actual.dimensionsWithoutData).toEqual(expected.dimensionsWithoutData);
  expect(actual.dimensionsNotApplicable).toEqual(
    expected.dimensionsNotApplicable,
  );
  expect(actual.criticalDimensionsWithoutData).toEqual(
    expected.criticalDimensionsWithoutData,
  );
  for (const [dimension, average] of Object.entries(
    expected.dimensionAverages,
  )) {
    const value = actual.dimensionAverages[dimension as ScoringDimension];
    if (average === null) expect(value).toBeNull();
    else expect(value).toBeCloseTo(average, 12);
  }
}

describe('Motor interno: equivalencia con la referencia en Python', () => {
  it('hay un fixture por caso ficticio de la referencia', () => {
    expect(fixtures).toHaveLength(14);
  });

  it.each(fixtures.map((f) => [f.case, f] as const))(
    '%s da el mismo resultado',
    (_name, fixture) => {
      const result = evaluate(
        {
          profile: fixture.profile,
          weights: weightsOf(fixture),
          measurements: fixture.measurements,
          facts: fixture.facts,
        },
        RULE_CATALOG[fixture.profile],
      );
      const { expected } = fixture;
      expectAxis(result.maturity, expected.maturity);
      expectAxis(result.potential, expected.potential);
      expect(result.confidence).toEqual({
        ...expected.confidence,
        band: BANDS[expected.confidence.band],
      });
      expect(result.rules.map(({ code, type }) => ({ code, type }))).toEqual(
        expected.rules,
      );
      expect(result.axisGap).toEqual(
        expected.axisGap && {
          difference: expected.axisGap.difference,
          direction: DIRECTIONS[expected.axisGap.direction],
        },
      );
      expect(result.humanReviewRequired).toBe(expected.humanReviewRequired);
    },
  );
});
