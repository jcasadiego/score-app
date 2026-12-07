import type {
  ScoringAxis,
  ScoringDimension,
} from '../../../generated/prisma/enums';
import { DIMENSIONS } from '../../rules/rule-set-catalog';
import {
  type EngineInput,
  type EngineMeasurement,
  evaluate,
  pyRound,
} from './internal-engine';
import type { RuleDefinition } from './methodology';

/** Pesos de un eje: 10 por dimensión, salvo los indicados. */
function axisWeights(
  overrides: Partial<Record<ScoringDimension, number>> = {},
): Record<ScoringDimension, number> {
  return Object.fromEntries(
    DIMENSIONS.map((d) => [d, overrides[d] ?? 10]),
  ) as Record<ScoringDimension, number>;
}

function question(
  code: string,
  dimension: ScoringDimension,
  points: Partial<Record<ScoringAxis, number>>,
  extra: Partial<EngineMeasurement> = {},
): EngineMeasurement {
  return {
    questionCode: code,
    dimension,
    axes: Object.keys(points) as ScoringAxis[],
    points,
    evidence: 'E3',
    ...extra,
  };
}

function input(
  measurements: EngineMeasurement[],
  weights?: Partial<EngineInput['weights']>,
): EngineInput {
  return {
    profile: 'PROJECT',
    weights: {
      MATURITY: weights?.MATURITY ?? axisWeights(),
      POTENTIAL: weights?.POTENTIAL ?? axisWeights(),
    },
    measurements,
  };
}

describe('pyRound (round() de Python)', () => {
  it('redondea al par solo en un empate exacto', () => {
    expect(pyRound(0.125, 2)).toBe(0.12);
    expect(pyRound(0.375, 2)).toBe(0.38);
    expect(pyRound(2.5, 0)).toBe(2);
    expect(pyRound(3.5, 0)).toBe(4);
  });

  it('fuera de los empates exactos, el decimal más cercano al valor real', () => {
    // 2.675 es en realidad 2.67499999…
    expect(pyRound(2.675, 2)).toBe(2.67);
    expect(pyRound(72.727272, 2)).toBe(72.73);
    expect(pyRound(1 / 3, 4)).toBe(0.3333);
  });
});

describe('Motor interno: cálculo por eje', () => {
  it('promedia por dimensión y pondera sin redondear antes de tiempo', () => {
    const result = evaluate(
      input([
        question('a', 'STRATEGY', { MATURITY: 2 }),
        question('b', 'STRATEGY', { MATURITY: 3 }),
        question('c', 'FINANCE', { MATURITY: 5 }),
      ]),
      [],
    );
    // STRATEGY 2,5 y FINANCE 5 con el mismo peso.
    expect(result.maturity.score).toBe(3.75);
    expect(result.maturity.dimensionAverages.STRATEGY).toBe(2.5);
    expect(result.maturity.level).toBe('FORMALIZED');
  });

  it('una omitida no vale cero: se excluye, y la cobertura lo refleja', () => {
    const result = evaluate(
      input([
        question('a', 'STRATEGY', { MATURITY: 4 }),
        question('b', 'STRATEGY', {}, { axes: ['MATURITY'], evidence: null }),
      ]),
      [],
    );
    expect(result.maturity.score).toBe(4);
    expect(result.maturity.answered).toBe(1);
    expect(result.maturity.applicable).toBe(2);
    expect(result.maturity.questionCoveragePct).toBe(50);
  });

  it('una dimensión sin datos se marca y el eje se renormaliza con el resto', () => {
    const weights = axisWeights({ STRATEGY: 30, FINANCE: 10 });
    const result = evaluate(
      input(
        [
          question('a', 'STRATEGY', {}, { axes: ['MATURITY'], evidence: null }),
          question('b', 'FINANCE', { MATURITY: 2 }),
          question('c', 'LEGAL', { MATURITY: 4 }),
        ],
        { MATURITY: weights },
      ),
      [],
    );
    // FINANCE y LEGAL pesan 10 cada una: la renormalización da 50/50.
    expect(result.maturity.score).toBe(3);
    expect(result.maturity.dimensionsWithoutData).toEqual(['STRATEGY']);
    // Cobertura por peso: 20 respondidos de 50 aplicables.
    expect(result.maturity.weightCoveragePct).toBe(40);
    expect(result.maturity.sufficientCoverage).toBe(false);
    expect(result.humanReviewRequired).toBe(true);
  });

  it('una dimensión crítica sin datos exige revisión', () => {
    const result = evaluate(
      input([
        question('a', 'FINANCE', {}, { axes: ['MATURITY'], evidence: null }),
        question('b', 'STRATEGY', { MATURITY: 3 }),
      ]),
      [],
    );
    expect(result.maturity.criticalDimensionsWithoutData).toEqual(['FINANCE']);
  });

  it('una dimensión con peso y sin preguntas queda como no aplicable', () => {
    const result = evaluate(
      input([question('a', 'STRATEGY', { MATURITY: 3 })]),
      [],
    );
    expect(result.maturity.dimensionsNotApplicable).toContain('FINANCE');
    expect(result.maturity.weightCoveragePct).toBe(100);
  });

  it('sin ninguna respuesta, el eje queda sin puntaje ni nivel', () => {
    const result = evaluate(
      input([
        question('a', 'STRATEGY', {}, { axes: ['MATURITY'], evidence: null }),
      ]),
      [],
    );
    expect(result.maturity.score).toBeNull();
    expect(result.maturity.level).toBeNull();
    expect(result.confidence.maturity).toBe(0);
  });

  it('avisa la cercanía a una frontera de nivel', () => {
    const result = evaluate(
      input([
        question('a', 'STRATEGY', { POTENTIAL: 3 }),
        question('b', 'STRATEGY', { POTENTIAL: 2.96 }),
      ]),
      [],
    );
    expect(result.potential.score).toBeCloseTo(2.98, 12);
    expect(result.potential.level).toBe('EMERGING');
    expect(result.potential.nearBoundary).toBe(true);
  });

  it('el 5 cierra el último nivel', () => {
    const result = evaluate(
      input([question('a', 'STRATEGY', { MATURITY: 5, POTENTIAL: 5 })]),
      [],
    );
    expect(result.maturity.level).toBe('FINANCIALIZED');
    expect(result.potential.level).toBe('SCALABLE');
  });

  it('cambiar los pesos cambia el resultado', () => {
    const measurements = [
      question('a', 'STRATEGY', { MATURITY: 1 }),
      question('b', 'FINANCE', { MATURITY: 5 }),
    ];
    const even = evaluate(input(measurements), []);
    const finance = evaluate(
      input(measurements, { MATURITY: axisWeights({ FINANCE: 30 }) }),
      [],
    );
    expect(even.maturity.score).toBe(3);
    expect(finance.maturity.score).toBe(4);
  });
});

describe('Motor interno: Confianza, brecha y reglas', () => {
  it('la Confianza sale de la evidencia, con su banda', () => {
    const low = evaluate(
      input([
        question(
          'a',
          'STRATEGY',
          { MATURITY: 3, POTENTIAL: 3 },
          { evidence: 'E1' },
        ),
      ]),
      [],
    );
    expect(low.confidence).toMatchObject({
      maturity: 0.2,
      potential: 0.2,
      general: 0.2,
      band: 'LOW',
      weakSupport: true,
    });
    const high = evaluate(
      input([
        question(
          'a',
          'STRATEGY',
          { MATURITY: 3, POTENTIAL: 3 },
          { evidence: 'E5' },
        ),
      ]),
      [],
    );
    expect(high.confidence.band).toBe('HIGH');
  });

  it('una brecha amplia entre ejes queda como alerta, sin tocar los puntajes', () => {
    const result = evaluate(
      input([question('a', 'STRATEGY', { MATURITY: 1.5, POTENTIAL: 4.5 })]),
      [],
    );
    expect(result.axisGap).toEqual({
      difference: 3,
      direction: 'POTENTIAL_ABOVE_MATURITY',
    });
    expect(result.maturity.score).toBe(1.5);
  });

  it('las reglas son alertas: se cumplen por puntaje y no aplican topes', () => {
    const rules: RuleDefinition[] = [
      {
        code: 'COH-X',
        type: 'COHERENCE',
        mode: 'ALL',
        description: 'Contradicción de prueba.',
        questions: ['a', 'b'],
        conditions: [
          {
            kind: 'points',
            question: 'a',
            axis: 'MATURITY',
            operator: 'GTE',
            value: 4,
          },
          {
            kind: 'points',
            question: 'b',
            axis: 'MATURITY',
            operator: 'LTE',
            value: 2,
          },
        ],
      },
      {
        code: 'KO-X',
        type: 'KO',
        mode: 'ANY',
        description: 'KO de prueba.',
        questions: ['c'],
        conditions: [
          {
            kind: 'points',
            question: 'c',
            axis: 'MATURITY',
            operator: 'LTE',
            value: 1,
          },
          { kind: 'fact', question: 'c', field: 'dato', value: true },
        ],
      },
    ];
    const result = evaluate(
      input([
        question('a', 'STRATEGY', { MATURITY: 5 }),
        question('b', 'FINANCE', { MATURITY: 1 }),
        question('c', 'LEGAL', {}, { axes: ['MATURITY'], evidence: null }),
      ]),
      rules,
    );
    // `c` omitida: ninguna condición sobre ella se cumple.
    expect(result.rules.map((r) => r.code)).toEqual(['COH-X']);
    expect(result.maturity.score).toBe(3);
    expect(result.humanReviewRequired).toBe(true);
  });

  it('es determinista: la misma entrada da el mismo resultado', () => {
    const data = input([
      question('a', 'STRATEGY', { MATURITY: 2, POTENTIAL: 4 }),
      question('b', 'MARKET', { POTENTIAL: 3 }, { evidence: 'E2' }),
    ]);
    expect(evaluate(data, [])).toEqual(evaluate(structuredClone(data), []));
  });
});
