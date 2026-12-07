import { type Mock } from 'vitest';
import { SAMPLE_WEIGHTS, sampleWeights } from '../../../prisma/sample-rule-set';
import type { RulesService } from '../../rules/rules.service';
import {
  ScoringInputError,
  type ScoringInput,
  type ScoringMeasurement,
} from '../scoring-engine.port';
import {
  InternalScoringEngineAdapter,
  toEngineMeasurement,
} from './internal-scoring-engine.adapter';

function measurement(
  questionCode: string,
  dimension: ScoringMeasurement['dimension'],
  points: number | null,
  evidence: 'E1' | 'E3' | 'E5' = 'E3',
): ScoringMeasurement {
  return {
    questionCode,
    dimension,
    axes: ['MATURITY'],
    selections:
      points === null
        ? []
        : [{ value: `v${points}`, evidence, points: { MATURITY: points } }],
  };
}

const PROJECT_INPUT: ScoringInput = {
  family: 'PROJECT',
  questionnaireVersion: 2,
  answers: { fin_f01_01: 'v1', fin_f01_02: 'v5', est_f01_01: 'v3' },
  measurements: [
    measurement('est_f01_01', 'STRATEGY', 3),
    measurement('fin_f01_01', 'FINANCE', 1),
    measurement('fin_f01_02', 'FINANCE', 5),
    measurement('leg_f01_01', 'LEGAL', null),
  ],
};

describe('InternalScoringEngineAdapter', () => {
  let getActive: Mock;
  let adapter: InternalScoringEngineAdapter;

  beforeEach(() => {
    getActive = vi
      .fn()
      .mockResolvedValue({ number: 7, weights: sampleWeights() });
    adapter = new InternalScoringEngineAdapter({
      getActiveVersionWithWeights: getActive,
    } as unknown as RulesService);
  });

  it('calcula con los pesos de la versión activa y registra su número', async () => {
    const output = await adapter.evaluate(PROJECT_INPUT);
    expect(output.ruleSetVersionNumber).toBe(7);
    expect(output.simulated).toBe(false);
    expect(output.result).toMatchObject({
      experimental: true,
      methodology: 'F01-EXP-0.3',
      profile: 'PROJECT',
      maturityLevel: expect.any(String),
      confidence: expect.any(Number),
      dimensions: {
        STRATEGY: { maturity: 3, potential: null },
        FINANCE: { maturity: 3, potential: null },
        LEGAL: { maturity: null, potential: null },
      },
    });
    // Regla de coherencia portada de la referencia, por código del cuestionario.
    expect(output.result.alerts).toEqual([
      expect.objectContaining({ code: 'COH-01', type: 'COHERENCE' }),
    ]);
  });

  it('nunca expone pesos ni umbrales en el resultado', async () => {
    const output = await adapter.evaluate(PROJECT_INPUT);
    const text = JSON.stringify(output.result);
    expect(text).not.toMatch(/weight(?!Pct)|peso|threshold|umbral|contribu/i);
  });

  it('otra versión activa con otros pesos cambia el resultado', async () => {
    const before = await adapter.evaluate(PROJECT_INPUT);
    const heavierFinance = sampleWeights().map((w) =>
      w.profile === 'PROJECT' && w.axis === 'MATURITY'
        ? {
            ...w,
            value:
              w.dimension === 'FINANCE'
                ? SAMPLE_WEIGHTS.PROJECT.maturity[3] + 10
                : w.dimension === 'STRATEGY'
                  ? SAMPLE_WEIGHTS.PROJECT.maturity[0] - 10
                  : w.value,
          }
        : w,
    );
    getActive.mockResolvedValue({ number: 8, weights: heavierFinance });
    const after = await adapter.evaluate(PROJECT_INPUT);
    expect(after.ruleSetVersionNumber).toBe(8);
    expect(after.result.maturity).not.toBe(before.result.maturity);
  });

  it('B2B sin perfil falla con un motivo propio, sin asumir empresa', async () => {
    await expect(
      adapter.evaluate({ ...PROJECT_INPUT, family: 'B2B' }),
    ).rejects.toEqual(new ScoringInputError('b2bProfileUnknown'));
  });

  it('sin preguntas puntuables falla con un motivo propio', async () => {
    await expect(
      adapter.evaluate({ ...PROJECT_INPUT, measurements: undefined }),
    ).rejects.toEqual(new ScoringInputError('noMeasurements'));
  });

  it('sin versión activa o con pesos inválidos, falla', async () => {
    getActive.mockResolvedValue(null);
    await expect(adapter.evaluate(PROJECT_INPUT)).rejects.toThrow(Error);
    getActive.mockResolvedValue({ number: 9, weights: [] });
    await expect(adapter.evaluate(PROJECT_INPUT)).rejects.toThrow(Error);
  });
});

describe('toEngineMeasurement', () => {
  it('sin opciones elegidas, la pregunta queda omitida', () => {
    expect(toEngineMeasurement(measurement('a', 'DATA', null))).toMatchObject({
      points: {},
      evidence: null,
    });
  });

  it('con varias opciones, promedia los puntos y toma la evidencia más débil', () => {
    expect(
      toEngineMeasurement({
        questionCode: 'a',
        dimension: 'DATA',
        axes: ['MATURITY', 'POTENTIAL'],
        selections: [
          { value: 'x', evidence: 'E5', points: { MATURITY: 2, POTENTIAL: 5 } },
          { value: 'y', evidence: 'E2', points: { MATURITY: 4 } },
        ],
      }),
    ).toMatchObject({ points: { MATURITY: 3, POTENTIAL: 5 }, evidence: 'E2' });
  });
});
