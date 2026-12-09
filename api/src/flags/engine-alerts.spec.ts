import { describe, expect, it } from 'vitest';
import { FlagSeverity } from '../../generated/prisma/enums';
import { engineAlertFlags } from './engine-alerts';

describe('engineAlertFlags', () => {
  it('convierte cada alerta del motor en un flag con su severidad y preguntas', () => {
    const flags = engineAlertFlags({
      alerts: [
        {
          code: 'KO-01',
          type: 'KO',
          description: ' Sin titularidad. ',
          questions: ['a', 'b', 'a'],
        },
        {
          code: 'COH-02',
          type: 'COHERENCE',
          description: 'Contradice la caja.',
          questions: [],
        },
        {
          code: 'MEJ-01',
          type: 'IMPROVEMENT',
          description: 'Puede mejorar.',
          questions: ['c'],
        },
      ],
    });
    expect(flags).toEqual([
      {
        severity: FlagSeverity.HIGH,
        message: 'KO-01 · Sin titularidad.',
        questionCodes: ['a', 'b'],
      },
      {
        severity: FlagSeverity.MEDIUM,
        message: 'COH-02 · Contradice la caja.',
        questionCodes: [],
      },
      {
        severity: FlagSeverity.LOW,
        message: 'MEJ-01 · Puede mejorar.',
        questionCodes: ['c'],
      },
    ]);
  });

  it('ignora una salida sin alertas o con alertas mal formadas', () => {
    expect(engineAlertFlags({})).toEqual([]);
    expect(engineAlertFlags({ alerts: 'no' })).toEqual([]);
    expect(
      engineAlertFlags({ alerts: [null, 3, { code: 1 }, { code: 'X' }] }),
    ).toEqual([]);
  });

  it('usa severidad media con un tipo desconocido y recorta el mensaje', () => {
    const [flag] = engineAlertFlags({
      alerts: [
        {
          code: 'Z',
          type: 'OTRO',
          description: 'x'.repeat(2000),
          questions: 'q',
        },
      ],
    });
    expect(flag.severity).toBe(FlagSeverity.MEDIUM);
    expect(flag.message).toHaveLength(1000);
    expect(flag.questionCodes).toEqual([]);
  });
});
