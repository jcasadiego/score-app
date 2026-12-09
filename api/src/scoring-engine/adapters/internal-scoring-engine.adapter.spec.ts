import { type Mock } from 'vitest';
import { SAMPLE_WEIGHTS, sampleWeights } from '../../../prisma/sample-rule-set';
import type { RulesService } from '../../rules/rules.service';
import {
  ScoringInputError,
  type ScoringInput,
  type ScoringMeasurement,
} from '../scoring-engine.port';
import {
  factsOf,
  InternalScoringEngineAdapter,
  toEngineMeasurement,
} from './internal-scoring-engine.adapter';

function measurement(
  questionCode: string,
  dimension: ScoringMeasurement['dimension'],
  points: number | null,
  evidence: 'E1' | 'E3' | 'E4' | 'E5' = 'E3',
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

  it('"No aplica" sale de la cobertura y "No sé" factual la baja (PF-106)', async () => {
    const withLegal = (kind: ScoringMeasurement['kind']): ScoringInput => ({
      ...PROJECT_INPUT,
      measurements: PROJECT_INPUT.measurements!.map((m) =>
        m.questionCode === 'leg_f01_01' ? { ...m, kind } : m,
      ),
    });
    const coverage = async (kind: ScoringMeasurement['kind']) =>
      (
        (await adapter.evaluate(withLegal(kind))).result.coverage as {
          maturity: { answered: number; applicable: number };
        }
      ).maturity;

    // Omitida (sin respuesta): cuenta como aplicable sin responder.
    expect(await coverage(null)).toMatchObject({ answered: 3, applicable: 4 });
    expect(await coverage('NOT_APPLICABLE')).toMatchObject({
      answered: 3,
      applicable: 3,
    });
    expect(await coverage('UNKNOWN_FACT')).toMatchObject({
      answered: 3,
      applicable: 4,
    });
    // Ausencia confirmada: responde con 1,00.
    const absent = await adapter.evaluate(withLegal('CONFIRMED_ABSENCE'));
    expect(absent.result.coverage).toMatchObject({
      maturity: { answered: 4, applicable: 4 },
    });
    expect(absent.result.dimensions).toMatchObject({
      LEGAL: { maturity: 1 },
    });
  });

  describe('hechos hacia las reglas KO (PF-107)', () => {
    type FactAnswer = NonNullable<ScoringMeasurement['fact']>['value'];
    const alertCodes = async (input: ScoringInput) =>
      ((await adapter.evaluate(input)).result.alerts as { code: string }[]).map(
        ({ code }) => code,
      );

    const projectWith = (legal: number, fact: FactAnswer): ScoringInput => ({
      ...PROJECT_INPUT,
      measurements: [
        ...PROJECT_INPUT.measurements!,
        measurement('leg_f01_02', 'LEGAL', legal),
        {
          ...measurement('ing_f01_03', 'REVENUE', 3),
          fact: { code: 'ACTIVE_INCOME_REPERTOIRE', value: fact },
        },
      ],
    });

    it('KO-LEG-02 se dispara con LEG-F01-02 <= 2 y el hecho en Sí', async () => {
      expect(await alertCodes(projectWith(2, 'YES'))).toContain('KO-LEG-02');
    });

    it.each<FactAnswer>(['NO', 'UNKNOWN', null])(
      'KO-LEG-02 no se dispara con el hecho en %s',
      async (fact) => {
        expect(await alertCodes(projectWith(2, fact))).not.toContain(
          'KO-LEG-02',
        );
      },
    );

    it('KO-LEG-02 no se dispara con LEG-F01-02 > 2 aunque el hecho sea Sí', async () => {
      expect(await alertCodes(projectWith(3, 'YES'))).not.toContain(
        'KO-LEG-02',
      );
    });

    it('KO-F04-LEG-02 no se dispara con el hecho en No aunque LEG-F04-02 <= 2', async () => {
      const eventWith = (fact: FactAnswer): ScoringInput => ({
        family: 'EVENT',
        questionnaireVersion: 1,
        answers: {},
        measurements: [
          measurement('est_f04_01', 'STRATEGY', 3),
          {
            ...measurement('leg_f04_02', 'LEGAL', 1),
            fact: { code: 'CRITICAL_PERMITS_PENDING_NEAR_DATE', value: fact },
          },
        ],
      });
      expect(await alertCodes(eventWith('NO'))).not.toContain('KO-F04-LEG-02');
      expect(await alertCodes(eventWith('YES'))).toContain('KO-F04-LEG-02');
    });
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

  describe('estado y certeza (PF-106)', () => {
    const answered = (
      evidence: 'E2' | 'E4' | 'E5',
      certainty: ScoringMeasurement['certainty'],
    ): ScoringMeasurement => ({
      questionCode: 'a',
      dimension: 'DATA',
      axes: ['MATURITY'],
      kind: 'ANSWERED',
      certainty,
      selections: [{ value: 'x', evidence, points: { MATURITY: 4 } }],
    });

    it('"aproximado" sobre una opción E4 calcula con E2', () => {
      expect(toEngineMeasurement(answered('E4', 'APPROXIMATE'))).toEqual(
        expect.objectContaining({ points: { MATURITY: 4 }, evidence: 'E2' }),
      );
    });

    it('"seguro" topa en E3 y nunca sube una evidencia menor', () => {
      expect(toEngineMeasurement(answered('E5', 'SURE')).evidence).toBe('E3');
      expect(toEngineMeasurement(answered('E2', 'SURE')).evidence).toBe('E2');
    });

    it('sin certeza (la pregunta no la pide) queda la evidencia de la opción', () => {
      expect(toEngineMeasurement(answered('E4', null)).evidence).toBe('E4');
    });

    it('"No sé" factual: sin puntos, E1 y aplicable', () => {
      const result = toEngineMeasurement({
        ...measurement('a', 'DATA', null),
        kind: 'UNKNOWN_FACT',
      });
      expect(result).toMatchObject({ points: {}, evidence: 'E1' });
      expect(result.applicable).not.toBe(false);
    });

    it('ausencia confirmada: 1,00 en cada eje de la pregunta con E3', () => {
      expect(
        toEngineMeasurement({
          questionCode: 'a',
          dimension: 'DATA',
          axes: ['MATURITY', 'POTENTIAL'],
          kind: 'CONFIRMED_ABSENCE',
          selections: [],
        }),
      ).toMatchObject({
        points: { MATURITY: 1, POTENTIAL: 1 },
        evidence: 'E3',
      });
    });

    it('"No aplica": sin puntos ni evidencia y fuera de la cobertura', () => {
      expect(
        toEngineMeasurement({
          ...measurement('a', 'DATA', null),
          kind: 'NOT_APPLICABLE',
        }),
      ).toMatchObject({ points: {}, evidence: null, applicable: false });
    });
  });
});

describe('factsOf (PF-107)', () => {
  it('pasa Sí y No por el campo de la metodología y deja fuera No sé u omitido', () => {
    const withFact = (
      code: string,
      value: NonNullable<ScoringMeasurement['fact']>['value'],
    ): ScoringMeasurement => ({
      ...measurement(code, 'REVENUE', 3),
      fact: { code: 'ASSET_EARNS_CURRENT_ROYALTIES', value },
    });
    expect(
      factsOf([
        withFact('a', 'YES'),
        withFact('b', 'NO'),
        withFact('c', 'UNKNOWN'),
        withFact('d', null),
        measurement('e', 'LEGAL', 2),
      ]),
    ).toEqual({
      a: { activo_genera_regalias_actuales: true },
      b: { activo_genera_regalias_actuales: false },
    });
  });
});
